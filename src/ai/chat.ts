import { z } from 'zod';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { CHAT_TOOLS } from './chat-tools';
import type { ChatMessage, LlmClient, ToolCall } from './llm';

// The chat of phase 2: the model answers the user and changes the demo through the chat tools.
// The server keeps no history: the client sends the whole conversation with every request
// and receives the new messages as events.

export type ThinkingMode = 'on' | 'off' | 'config';

const WireToolCall = z
  .object({
    id: z.string().min(1).max(200),
    type: z.literal('function'),
    function: z.object({ name: z.string().max(100), arguments: z.string().max(20_000) }).strict(),
  })
  .strict();

const WireMessage = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().min(1).max(20_000) }).strict(),
  z
    .object({
      role: z.literal('assistant'),
      content: z.string().max(50_000),
      tool_calls: z.array(WireToolCall).max(20).optional(),
      reasoning: z.string().max(200_000).optional(),
    })
    .strict(),
  z.object({ role: z.literal('tool'), content: z.string().max(50_000), tool_call_id: z.string().min(1).max(200) }).strict(),
]);

export type ChatWireMessage = z.infer<typeof WireMessage>;

export const ChatBodySchema = z
  .object({
    demo: z.string().regex(SCENE_ID_PATTERN, 'must be kebab-case'),
    messages: z.array(WireMessage).min(1).max(400),
    decisions: z.record(z.string(), z.boolean()).optional(),
    thinking: z.enum(['on', 'off', 'config']).optional(),
    headed: z.boolean().optional(),
    role: z.enum(['narration', 'implementer']).optional(),
  })
  .strict();

export type ChatBody = z.infer<typeof ChatBodySchema>;

export interface PendingCall {
  id: string;
  name: string;
  arguments: string;
}

export type ChatEndState = 'done' | 'needs-approval' | 'cancelled' | 'failed';

export type ChatEvent =
  | { event: 'message'; data: { message: ChatWireMessage } }
  | { event: 'tool'; data: { id: string; name: string } }
  | { event: 'log'; data: { id: string; line: string } }
  | { event: 'end'; data: { state: ChatEndState; pending: PendingCall[]; error: string | null } };

export interface ChatToolRunner {
  // true for the tools that take minutes or open a browser: the user approves them first
  needsApproval(name: string): boolean;
  // runs one tool call and returns the text the model gets back; throws when it cannot run
  run(call: PendingCall, log: (line: string) => void): Promise<string>;
  // stops the running tool, if any
  cancel(): void;
}

export interface ChatOptions {
  messages: ChatWireMessage[];
  decisions?: Record<string, boolean>;
  client: LlmClient;
  tools: ChatToolRunner;
  // the system prompt; called before every model call, so it shows the scenes as they are now
  system: () => string;
  emit: (e: ChatEvent) => void;
  signal: AbortSignal;
  maxRounds?: number;
}

export const MAX_ROUNDS = 8;
export const DECLINED = 'Not run: the user declined this action.';
export const NOT_DECIDED = 'Not run: the user went on without approving this action.';
export const CANCELLED = 'Stopped: the user cancelled the chat.';

const callsOf = (m: ChatWireMessage): PendingCall[] =>
  m.role === 'assistant' ? (m.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })) : [];

// The tool calls of the last assistant message that have no tool answer yet, when nothing else came after them.
export function pendingCalls(messages: ChatWireMessage[]): PendingCall[] {
  let i = messages.length - 1;
  const answered = new Set<string>();
  while (i >= 0 && messages[i].role === 'tool') {
    answered.add((messages[i] as { tool_call_id: string }).tool_call_id);
    i--;
  }
  if (i < 0 || messages[i].role !== 'assistant') return [];
  return callsOf(messages[i]).filter((c) => !answered.has(c.id));
}

// The messages for the model: no reasoning, and every tool call that was never answered gets an answer,
// because the chat API needs one answer per call.
export function modelMessages(system: string, messages: ChatWireMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [{ role: 'system', content: system }];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'assistant') {
      out.push({ role: 'assistant', content: m.content, ...(m.tool_calls !== undefined && m.tool_calls.length > 0 ? { tool_calls: m.tool_calls } : {}) });
      const answered = new Set<string>();
      for (let k = i + 1; k < messages.length && messages[k].role === 'tool'; k++) {
        answered.add((messages[k] as { tool_call_id: string }).tool_call_id);
      }
      let k = i + 1;
      while (k < messages.length && messages[k].role === 'tool') {
        const t = messages[k] as { content: string; tool_call_id: string };
        out.push({ role: 'tool', content: t.content, tool_call_id: t.tool_call_id });
        k++;
      }
      for (const c of callsOf(m)) if (!answered.has(c.id)) out.push({ role: 'tool', content: NOT_DECIDED, tool_call_id: c.id });
      i = k - 1;
    } else if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    }
    // a tool message without its assistant message before it is left out
  }
  return out;
}

function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(new Error('cancelled'));
    signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
  });
}

export async function runChat(opts: ChatOptions): Promise<ChatWireMessage[]> {
  const history = [...opts.messages];
  const added: ChatWireMessage[] = [];
  const push = (message: ChatWireMessage): void => {
    history.push(message);
    added.push(message);
    opts.emit({ event: 'message', data: { message } });
  };
  const end = (state: ChatEndState, pending: PendingCall[] = [], error: string | null = null): ChatWireMessage[] => {
    opts.emit({ event: 'end', data: { state, pending, error } });
    return added;
  };

  const runCalls = async (calls: PendingCall[]): Promise<boolean> => {
    for (const call of calls) {
      if (opts.signal.aborted) {
        push({ role: 'tool', content: CANCELLED, tool_call_id: call.id });
        continue;
      }
      if (opts.tools.needsApproval(call.name) && opts.decisions?.[call.id] !== true) {
        push({ role: 'tool', content: DECLINED, tool_call_id: call.id });
        continue;
      }
      opts.emit({ event: 'tool', data: { id: call.id, name: call.name } });
      let content: string;
      try {
        content = await Promise.race([
          opts.tools.run(call, (line) => opts.emit({ event: 'log', data: { id: call.id, line } })),
          aborted(opts.signal),
        ]);
      } catch (e) {
        if (opts.signal.aborted) {
          opts.tools.cancel();
          content = CANCELLED;
        } else {
          content = `Error: ${(e as Error).message}`;
        }
      }
      push({ role: 'tool', content, tool_call_id: call.id });
    }
    return !opts.signal.aborted;
  };

  const pending = pendingCalls(history);
  if (pending.length > 0) {
    const undecided = pending.filter((c) => opts.tools.needsApproval(c.name) && opts.decisions?.[c.id] === undefined);
    if (undecided.length > 0) {
      throw new Error(`decide on the waiting actions first: ${undecided.map((c) => `${c.name} (${c.id})`).join(', ')}`);
    }
    if (!(await runCalls(pending))) return end('cancelled');
  } else if (history[history.length - 1].role !== 'user') {
    throw new Error('the last message must be a user message, or an assistant message with actions to decide on');
  }

  const rounds = opts.maxRounds ?? MAX_ROUNDS;
  for (let round = 0; round < rounds; round++) {
    let answer;
    try {
      answer = await Promise.race([
        opts.client.chat({ messages: modelMessages(opts.system(), history), tools: CHAT_TOOLS, toolChoice: 'auto' }),
        aborted(opts.signal),
      ]);
    } catch (e) {
      if (opts.signal.aborted) return end('cancelled');
      return end('failed', [], (e as Error).message);
    }
    const calls: ToolCall[] = answer.toolCalls ?? [];
    push({
      role: 'assistant',
      content: answer.content,
      ...(calls.length > 0
        ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })) }
        : {}),
      ...(answer.reasoning !== undefined && answer.reasoning !== '' ? { reasoning: answer.reasoning } : {}),
    });
    if (calls.length === 0) return end('done');
    const waiting = calls.filter((c) => opts.tools.needsApproval(c.name)).map((c) => ({ id: c.id, name: c.name, arguments: c.arguments }));
    if (waiting.length > 0) return end('needs-approval', waiting);
    if (!(await runCalls(calls.map((c) => ({ id: c.id, name: c.name, arguments: c.arguments }))))) return end('cancelled');
  }
  return end('failed', [], `stopped after ${rounds} rounds of tool calls without an answer; say what to do next`);
}
