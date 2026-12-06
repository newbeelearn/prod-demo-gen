# prd-demo-gen — P2-3 (phase 2, step 3: the chat loop on the server)

**Scope:** `POST /api/chat`: the model talks with you about one demo and changes it through the eleven chat tools of P2-1, using the scene-level commands of P2-2. Reads and scene edits run at once; recording a scene, adding a scene and rendering the video wait for your approval. No chat panel yet: that is P2-4, which also stores the history in IndexedDB. Needs P2-2.

**What changes:**

1. `src/ai/chat.ts`: the loop. The client sends the whole conversation each time (the server keeps none); the server asks the model, runs the tool calls, gives the results back, and repeats until the model answers in text (at most 8 rounds). New messages and tool output stream back as server-sent events. Calls of `reauthor_scene`, `add_scene` and `run_demo` end the turn with `needs-approval`; the client sends the history again with `decisions`.
2. `src/ui/chat-runner.ts`: what each tool does. Reads in the server, `set_*` and `remove_scene` through `pdg scene`, `rewrite_narration` and `write_caption` through `pdg narrate --instruction` / `--caption`, `reauthor_scene` and `add_scene` through `pdg author --replace` / `--after` / `--append`, `run_demo` through `pdg run`. The slow ones run as jobs, so they show in the Run tab, stream their output and can be cancelled. Arguments are checked and errors go back to the model as text. The system prompt lists the current scenes before every model call.
3. `POST /api/chat` and `POST /api/chat/cancel`. Thinking is off unless the request says `on` (or `config`); `headed` shows the browser for recording and rendering; `role` picks `ai.narration` (default) or `ai.implementer`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. The test counts assume the end-to-end tests run, as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with P2-2 applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: the chat loop

**Context:** The request body schema, the wire messages, the events, the loop `runChat` with approval, cancel and the round limit, and the helpers `pendingCalls` and `modelMessages` (which leaves out `reasoning` and answers tool calls that were never decided). The tools are reached through the `ChatToolRunner` interface, so the test runs the loop with a scripted model and fake tools.
**Target Files:** `src/ai/chat.ts` (new), `tests/chat.test.ts` (new)

**Change 1:** `src/ai/chat.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Change 2:** `tests/chat.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import {
  CANCELLED,
  ChatBodySchema,
  DECLINED,
  NOT_DECIDED,
  modelMessages,
  pendingCalls,
  runChat,
  type ChatEvent,
  type ChatToolRunner,
  type ChatWireMessage,
  type PendingCall,
} from '../src/ai/chat';
import type { ChatRequest, ChatResponse, LlmClient, ToolCall } from '../src/ai/llm';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  constructor(private answers: (ChatResponse | Promise<ChatResponse>)[]) {}
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    const next = this.answers.shift();
    if (next === undefined) throw new Error('no more answers');
    return next;
  }
}

class FakeTools implements ChatToolRunner {
  ran: PendingCall[] = [];
  cancelled = false;
  constructor(private results: Record<string, string | ((log: (l: string) => void) => Promise<string>)> = {}) {}
  needsApproval(name: string): boolean {
    return name === 'run_demo';
  }
  async run(call: PendingCall, log: (line: string) => void): Promise<string> {
    this.ran.push(call);
    const r = this.results[call.name];
    if (r === undefined) throw new Error(`no ${call.name} here`);
    return typeof r === 'string' ? r : r(log);
  }
  cancel(): void {
    this.cancelled = true;
  }
}

const call = (id: string, name: string, args: unknown = {}): ToolCall => ({ id, name, arguments: JSON.stringify(args) });
const say = (content: string, toolCalls?: ToolCall[]): ChatResponse => ({ content, ...(toolCalls ? { toolCalls } : {}) });
const user = (content: string): ChatWireMessage => ({ role: 'user', content });

async function chat(
  messages: ChatWireMessage[],
  client: LlmClient,
  tools: ChatToolRunner,
  extra: { decisions?: Record<string, boolean>; signal?: AbortSignal } = {},
): Promise<{ added: ChatWireMessage[]; events: ChatEvent[] }> {
  const events: ChatEvent[] = [];
  const added = await runChat({
    messages,
    client,
    tools,
    system: () => 'SYSTEM',
    emit: (e) => events.push(e),
    signal: extra.signal ?? new AbortController().signal,
    decisions: extra.decisions,
  });
  return { added, events };
}

const endOf = (events: ChatEvent[]): Extract<ChatEvent, { event: 'end' }> => {
  const last = events[events.length - 1];
  if (last.event !== 'end') throw new Error(`the last event is ${last.event}, not end`);
  return last;
};

describe('runChat', () => {
  it('runs the free tools, gives the results back to the model and ends with its answer', async () => {
    const client = new ScriptedClient([
      say('', [call('c1', 'set_caption', { scene: 'intro', caption: 'Hi' })]),
      say('The caption of intro is now "Hi".'),
    ]);
    const tools = new FakeTools({ set_caption: 'Done.' });
    const { added, events } = await chat([user('caption intro: Hi')], client, tools);
    expect(added.map((m) => m.role)).toEqual(['assistant', 'tool', 'assistant']);
    expect(added[1]).toEqual({ role: 'tool', content: 'Done.', tool_call_id: 'c1' });
    expect(events.map((e) => e.event)).toEqual(['message', 'tool', 'message', 'message', 'end']);
    expect(endOf(events).data).toEqual({ state: 'done', pending: [], error: null });
    expect(client.requests[0].messages[0]).toEqual({ role: 'system', content: 'SYSTEM' });
    expect(client.requests[0].tools?.map((t) => t.name)).toContain('reauthor_scene');
    expect(client.requests[1].messages.slice(-2)).toEqual([
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'set_caption', arguments: '{"scene":"intro","caption":"Hi"}' } }] },
      { role: 'tool', content: 'Done.', tool_call_id: 'c1' },
    ]);
  });

  it('a tool error goes back to the model as text, and logs are passed on', async () => {
    const client = new ScriptedClient([say('', [call('c1', 'show_scene', { scene: 'x' }), call('c2', 'list_scenes')]), say('ok')]);
    const tools = new FakeTools({
      list_scenes: async (log) => {
        log('reading');
        return 'intro';
      },
    });
    const { added, events } = await chat([user('show x')], client, tools);
    expect(added[1]).toEqual({ role: 'tool', content: 'Error: no show_scene here', tool_call_id: 'c1' });
    expect(events).toContainEqual({ event: 'log', data: { id: 'c2', line: 'reading' } });
  });

  it('stops for approval, then runs an approved action and declines a refused one', async () => {
    const client = new ScriptedClient([say('I will render a draft.', [call('c1', 'run_demo', { draft: true })])]);
    const tools = new FakeTools({ run_demo: 'Done. video written' });
    const first = await chat([user('make a draft')], client, tools);
    expect(endOf(first.events).data).toEqual({ state: 'needs-approval', pending: [{ id: 'c1', name: 'run_demo', arguments: '{"draft":true}' }], error: null });
    expect(tools.ran).toEqual([]);

    const history = [user('make a draft'), ...first.added];
    await expect(chat(history, new ScriptedClient([]), tools)).rejects.toThrow('decide on the waiting actions first: run_demo (c1)');

    const yes = await chat(history, new ScriptedClient([say('The draft is ready.')]), tools, { decisions: { c1: true } });
    expect(yes.added.map((m) => m.content)).toEqual(['Done. video written', 'The draft is ready.']);

    const no = await chat(history, new ScriptedClient([say('Fine, no draft.')]), new FakeTools(), { decisions: { c1: false } });
    expect(no.added[0]).toEqual({ role: 'tool', content: DECLINED, tool_call_id: 'c1' });
  });

  it('cancel stops a running tool and the model is not asked again', async () => {
    const controller = new AbortController();
    const client = new ScriptedClient([say('', [call('c1', 'rewrite_narration', { scene: 'a', instruction: 'x' })])]);
    const tools = new FakeTools({
      rewrite_narration: () => {
        setTimeout(() => controller.abort(), 10);
        return new Promise(() => undefined);
      },
    });
    const { added, events } = await chat([user('rewrite a')], client, tools, { signal: controller.signal });
    expect(added[1]).toEqual({ role: 'tool', content: CANCELLED, tool_call_id: 'c1' });
    expect(tools.cancelled).toBe(true);
    expect(endOf(events).data.state).toBe('cancelled');
    expect(client.requests).toHaveLength(1);
  });

  it('a failing model ends the turn as failed, and endless tool calls stop after the round limit', async () => {
    const failed = await chat([user('hi')], new ScriptedClient([Promise.reject(new Error('ECONNREFUSED'))]), new FakeTools());
    expect(endOf(failed.events).data).toEqual({ state: 'failed', pending: [], error: 'ECONNREFUSED' });

    const loop = Array.from({ length: 8 }, (_, i) => say('', [call(`c${i}`, 'list_scenes')]));
    const looped = await chat([user('hi')], new ScriptedClient(loop), new FakeTools({ list_scenes: 'intro' }));
    expect(endOf(looped.events).data.error).toBe('stopped after 8 rounds of tool calls without an answer; say what to do next');
  });
});

describe('chat messages', () => {
  it('finds the waiting calls and answers calls that were never decided', () => {
    const asked: ChatWireMessage = {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'run_demo', arguments: '{}' } }],
      reasoning: 'hmm',
    };
    expect(pendingCalls([user('a'), asked])).toEqual([{ id: 'c1', name: 'run_demo', arguments: '{}' }]);
    expect(pendingCalls([user('a'), asked, user('never mind')])).toEqual([]);
    const sent = modelMessages('S', [user('a'), asked, user('never mind')]);
    expect(sent.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'user']);
    expect(sent[3]).toEqual({ role: 'tool', content: NOT_DECIDED, tool_call_id: 'c1' });
    expect(JSON.stringify(sent)).not.toContain('hmm');
  });

  it('checks the request body', () => {
    expect(ChatBodySchema.safeParse({ demo: 'd', messages: [user('hi')], thinking: 'on' }).success).toBe(true);
    expect(ChatBodySchema.safeParse({ demo: 'd', messages: [{ role: 'system', content: 'x' }] }).success).toBe(false);
    expect(ChatBodySchema.safeParse({ demo: 'd', messages: [] }).success).toBe(false);
    expect(ChatBodySchema.safeParse({ demo: 'D', messages: [user('hi')] }).success).toBe(false);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/chat.test.ts` ends with `Tests  7 passed (7)`.

---

## Prompt 2: the chat tools on the server

**Context:** `createChatTools` maps every chat tool to a read, a `pdg scene` call or a job; `APPROVAL_TOOLS` names the three that wait for approval; `chatSystemPrompt` names the product and lists the scenes; `parseToolArguments` checks the arguments (a pause given as a string of digits is accepted).
**Target Files:** `src/ui/chat-runner.ts` (new)

**Change 1:** `src/ui/chat-runner.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { z } from 'zod';
import type { ChatToolRunner, PendingCall } from '../ai/chat';
import { outlineSource } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { specFile } from '../project';
import type { Config } from '../schemas/index';
import { jobRequest, sceneArgv } from './commands';
import { BusyError, runCli, type CliOptions, type JobInfo, type JobRunner } from './jobs';

// The chat tools on the server: reads in process, scene edits through `pdg scene`,
// and the slow tools (narrate, author, run) as jobs, so they show in the Run tab and can be cancelled.

export const APPROVAL_TOOLS = new Set(['reauthor_scene', 'add_scene', 'run_demo']);

export interface ChatRunnerOptions {
  root: string;
  cli: CliOptions;
  runner: JobRunner;
  demo: string;
  headed: boolean;
}

const Scene = z.string().min(1);
const Text = z.string().trim().min(1);
const ARGS: Record<string, z.ZodType> = {
  list_scenes: z.object({}),
  show_scene: z.object({ scene: Scene }),
  set_narration: z.object({ scene: Scene, narration: Text }),
  rewrite_narration: z.object({ scene: Scene, instruction: Text }),
  set_caption: z.object({ scene: Scene, caption: Text }),
  write_caption: z.object({ scene: Scene, instruction: Text }),
  set_pause: z.object({ scene: Scene, padMs: z.coerce.number().int().min(0) }),
  reauthor_scene: z.object({ scene: Scene, goal: Text }),
  add_scene: z.object({ goal: Text, after: Scene.optional() }),
  remove_scene: z.object({ scene: Scene }),
  run_demo: z.object({ draft: z.boolean() }),
};

const TAIL_LINES = 20;

export function parseToolArguments(call: PendingCall): Record<string, any> {
  const schema = ARGS[call.name];
  if (schema === undefined) throw new Error(`unknown tool "${call.name}"; use one of: ${Object.keys(ARGS).join(', ')}`);
  let raw: unknown;
  try {
    raw = call.arguments.trim() === '' ? {} : JSON.parse(call.arguments);
  } catch {
    throw new Error(`the arguments of ${call.name} are not JSON: ${call.arguments.slice(0, 200)}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${call.name}: ${parsed.error.issues.map((i) => `${i.path.map(String).join('.') || '(arguments)'}: ${i.message}`).join('; ')}`);
  }
  return parsed.data as Record<string, any>;
}

export function describeScene(s: SceneEntry): string {
  if (s.fields === null) return `- ${s.id}: (written as code, change it in the spec: ${s.reason ?? 'not a plain marker'})`;
  const f = s.fields;
  const parts = [f.narration === null ? '(silent)' : JSON.stringify(f.narration)];
  if (f.caption !== undefined) parts.push(`caption ${JSON.stringify(f.caption)}`);
  if (f.tts !== undefined) parts.push(`spoken as ${JSON.stringify(f.tts)}`);
  if (f.padMs !== undefined) parts.push(`pause ${f.padMs} ms`);
  if (f.offsetMs !== undefined) parts.push(`starts ${f.offsetMs} ms late`);
  if (f.ai !== undefined) parts.push(`ai hint ${JSON.stringify(f.ai)}`);
  return `- ${s.id}: ${parts.join(', ')}`;
}

function readScenes(root: string, demo: string): { source: string; file: string; scenes: SceneEntry[] } {
  const file = specFile(demo, root);
  const source = fs.readFileSync(file, 'utf8');
  return { source, file, scenes: sceneListOf(source, file) };
}

export function chatSystemPrompt(root: string, demo: string, config: Config): string {
  const lines = [`You help the user improve the narrated product demo video "${demo}", scene by scene.`];
  if (config.ai.title) lines.push(`Product: ${config.ai.title}`);
  if (config.ai.description) lines.push(`About: ${config.ai.description}`);
  lines.push(
    'Use the tools to look at the demo and to change it. Use the scene ids exactly as listed.',
    'reauthor_scene, add_scene and run_demo take minutes; the user approves them before they run.',
    'After a change, tell the user in one or two sentences what changed. When a request is unclear, ask instead of guessing.',
  );
  let scenes: string[];
  try {
    const list = readScenes(root, demo).scenes;
    scenes = list.length === 0 ? ['(no scenes yet)'] : list.map(describeScene);
  } catch (e) {
    scenes = [`(the spec cannot be read: ${(e as Error).message})`];
  }
  lines.push('The demo has these scenes, in order:', ...scenes);
  return lines.join('\n');
}

export function createChatTools(opts: ChatRunnerOptions): ChatToolRunner {
  let current: string | null = null;

  const sceneOf = (id: string): SceneEntry => {
    const { scenes } = readScenes(opts.root, opts.demo);
    const scene = scenes.find((s) => s.id === id);
    if (scene === undefined) throw new Error(`scene "${id}" not found (scenes: ${scenes.map((s) => s.id).join(', ') || 'none'})`);
    return scene;
  };

  const edit = async (scene: string, change: Record<string, unknown>): Promise<string> => {
    sceneOf(scene);
    const outcome = await runCli(opts.cli, sceneArgv(opts.demo, scene, change));
    if (!outcome.ok) throw new Error(outcome.error ?? outcome.lines.join('\n'));
    const after = change.remove === true ? null : sceneOf(scene);
    return after === null ? `Done. The marker of scene "${scene}" was removed.` : `Done. The scene now:\n${describeScene(after)}`;
  };

  const job = (command: string, options: Record<string, unknown>, log: (line: string) => void): Promise<string> => {
    const request = jobRequest(command, { demo: opts.demo, ...options });
    let info: JobInfo;
    try {
      info = opts.runner.start(request.command, request.demo, request.argv);
    } catch (e) {
      if (e instanceof BusyError) throw new Error(`${e.message}; wait for it or cancel it in the Run tab`);
      throw e;
    }
    current = info.id;
    return new Promise((resolve, reject) => {
      const onLine = (id: string, line: string): void => {
        if (id === info.id) log(line);
      };
      const onEnd = (ended: JobInfo): void => {
        if (ended.id !== info.id) return;
        opts.runner.off('line', onLine);
        opts.runner.off('end', onEnd);
        current = null;
        const tail = opts.runner.lines(info.id).slice(-TAIL_LINES).join('\n');
        if (ended.state === 'done') resolve(`Done (pdg ${request.argv.join(' ')}). Last output:\n${tail}`);
        else reject(new Error(`pdg ${command} ${ended.state}${ended.error !== null ? `: ${ended.error}` : ''}\nLast output:\n${tail}`));
      };
      opts.runner.on('line', onLine);
      opts.runner.on('end', onEnd);
    });
  };

  return {
    needsApproval: (name: string): boolean => APPROVAL_TOOLS.has(name),
    cancel: (): void => {
      if (current !== null) opts.runner.cancel(current);
    },
    run: async (call: PendingCall, log: (line: string) => void): Promise<string> => {
      const a = parseToolArguments(call);
      switch (call.name) {
        case 'list_scenes': {
          const { scenes } = readScenes(opts.root, opts.demo);
          return scenes.length === 0 ? 'The demo has no scenes yet.' : scenes.map(describeScene).join('\n');
        }
        case 'show_scene': {
          const scene = sceneOf(a.scene);
          const { source, file } = readScenes(opts.root, opts.demo);
          const items = outlineSource(source, file).items;
          const start = items.findIndex((item) => item.markerId === a.scene);
          const steps: string[] = [];
          for (let i = start + 1; i < items.length && items[i].kind !== 'marker'; i++) steps.push(`  ${steps.length + 1}. ${items[i].summary}`);
          return [describeScene(scene), 'Recorded steps:', ...(steps.length === 0 ? ['  (none)'] : steps)].join('\n');
        }
        case 'set_narration':
          return edit(a.scene, { narration: a.narration });
        case 'set_caption':
          return edit(a.scene, { caption: a.caption });
        case 'set_pause':
          return edit(a.scene, { padMs: a.padMs });
        case 'remove_scene':
          return edit(a.scene, { remove: true });
        case 'rewrite_narration':
          sceneOf(a.scene);
          return job('narrate', { regenerate: [a.scene], instruction: a.instruction }, log);
        case 'write_caption':
          sceneOf(a.scene);
          return job('narrate', { regenerate: [a.scene], instruction: a.instruction, caption: true }, log);
        case 'reauthor_scene':
          sceneOf(a.scene);
          return job('author', { goals: [a.goal], placement: { kind: 'replace', scene: a.scene }, headed: opts.headed }, log);
        case 'add_scene':
          if (a.after !== undefined) sceneOf(a.after);
          return job(
            'author',
            { goals: [a.goal], placement: a.after === undefined ? { kind: 'append' } : { kind: 'after', scene: a.after }, headed: opts.headed },
            log,
          );
        case 'run_demo':
          return job('run', { draft: a.draft, headed: opts.headed }, log);
        default:
          throw new Error(`unknown tool "${call.name}"`);
      }
    },
  };
}
```

**Verify:** `npx tsc --noEmit` prints nothing. `grep -c "^        case '" src/ui/chat-runner.ts` prints `11`.

---

## Prompt 3: POST /api/chat

**Context:** The two routes. The event stream opens with the first event, so a request that is refused before anything happened (bad body, undecided actions, broken settings) gets a plain 400 answer. One chat answer runs at a time; closing the connection cancels it, and so does closing the server. The test runs the server against a fake llama.cpp server: a tool call that edits the spec through `pdg scene`, an action that waits for approval and is declined, and refused requests.
**Target Files:** `src/ui/server.ts`, `tests/ui-chat.test.ts` (new)

**Change 1:** `src/ui/server.ts`
Identifier: the block that starts near line 3 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { renderConfigSchema } from '../config-docs';
import { buildDir } from '../io';
import { jobRequest, sceneArgv } from './commands';
import { configData, demoDetail, listDemos, previewOf, saveConfig, saveSpec, assertDemo } from './data';
```
Replace with:
```ts
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { ChatBodySchema, runChat, type ChatEvent } from '../ai/chat';
import { OpenAiChatClient } from '../ai/llm';
import { renderConfigSchema } from '../config-docs';
import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import { settingsWithThinking } from '../stages/tool-check';
import { chatSystemPrompt, createChatTools } from './chat-runner';
import { jobRequest, sceneArgv } from './commands';
import { configData, demoDetail, listDemos, previewOf, saveConfig, saveSpec, assertDemo } from './data';
```

**Change 2:** `src/ui/server.ts`
Identifier: the block that starts near line 70 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  const openStreams = new Set<http.ServerResponse>();
  let stopWatching: (() => void) | null = null;

  const busyFor = (demo: string): void => {
```
Replace with:
```ts
  const openStreams = new Set<http.ServerResponse>();
  let stopWatching: (() => void) | null = null;
  let activeChat: AbortController | null = null;

  const busyFor = (demo: string): void => {
```

**Change 3:** `src/ui/server.ts`
Identifier: the block that starts near line 209 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    ],
    [
      'GET',
      /^\/api\/watch$/,
```
Replace with:
```ts
    ],
    [
      'POST',
      /^\/api\/chat$/,
      async (req, res) => {
        const parsed = ChatBodySchema.safeParse(await readJsonBody(req));
        if (!parsed.success) {
          throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.map(String).join('.') || '(body)'}: ${i.message}`).join('; '));
        }
        const body = parsed.data;
        assertDemo(opts.root, body.demo);
        if (activeChat !== null) throw new HttpError(409, 'the chat is answering already; wait for it or cancel it');
        let config;
        try {
          config = loadConfig(opts.root, body.demo);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        const settings = settingsWithThinking(config.ai[body.role ?? 'narration'], body.thinking ?? 'off');
        const controller = new AbortController();
        activeChat = controller;
        let send: ((event: string, data: unknown) => void) | null = null;
        let finished = false;
        const emit = (e: ChatEvent): void => {
          if (send === null) {
            send = openEvents(res);
            openStreams.add(res);
          }
          send(e.event, e.data);
        };
        res.on('close', () => {
          if (!finished) controller.abort();
        });
        try {
          await runChat({
            messages: body.messages,
            decisions: body.decisions,
            client: new OpenAiChatClient(settings),
            tools: createChatTools({ root: opts.root, cli, runner, demo: body.demo, headed: body.headed === true }),
            system: () => chatSystemPrompt(opts.root, body.demo, config),
            emit,
            signal: controller.signal,
          });
        } catch (e) {
          if (send === null) throw new HttpError(400, (e as Error).message);
          emit({ event: 'end', data: { state: 'failed', pending: [], error: (e as Error).message } });
        } finally {
          finished = true;
          activeChat = null;
          openStreams.delete(res);
          if (send !== null) res.end();
        }
      },
    ],
    [
      'POST',
      /^\/api\/chat\/cancel$/,
      async (req, res) => {
        await readJsonBody(req);
        const chat = activeChat;
        if (chat !== null) chat.abort();
        sendJson(res, 200, { cancelled: chat !== null });
      },
    ],
    [
      'GET',
      /^\/api\/watch$/,
```

**Change 4:** `src/ui/server.ts`
Identifier: the block that starts near line 291 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    close(): Promise<void> {
      stopWatching?.();
      const job = runner.current();
      if (job !== null) runner.cancel(job.id);
```
Replace with:
```ts
    close(): Promise<void> {
      stopWatching?.();
      activeChat?.abort();
      const job = runner.current();
      if (job !== null) runner.cancel(job.id);
```

**Change 5:** `tests/ui-chat.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveConfig } from '../src/schemas/index';
import { chatSystemPrompt, createChatTools, parseToolArguments } from '../src/ui/chat-runner';
import { JobRunner } from '../src/ui/jobs';
import { createUiServer, type UiServer } from '../src/ui/server';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.', { padMs: 400 });",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await page.getByRole('link', { name: 'Pages' }).click();",
  "  await demo.scene('details', null, { ai: 'show the details' });",
  '  await demo.end();',
  '});',
  '',
].join('\n');

type Answer = { content?: string; calls?: { id: string; name: string; args: unknown }[] };

let root: string;
let ui: UiServer;
let port: number;
let llama: http.Server;
const answers: Answer[] = [];
const bodies: any[] = [];

function post(url: string, body: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port, path: url, method: 'POST', headers: { 'content-type': 'application/json' } },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

function eventsOf(text: string): { event: string; data: any }[] {
  return text
    .split('\n\n')
    .filter((block) => block.startsWith('event: '))
    .map((block) => {
      const [first, second] = block.split('\n');
      return { event: first.slice('event: '.length), data: JSON.parse(second.slice('data: '.length)) };
    });
}

beforeAll(async () => {
  llama = http.createServer((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      bodies.push(JSON.parse(text));
      const a = answers.shift() ?? { content: 'no more answers' };
      const tool_calls = (a.calls ?? []).map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: a.content ?? null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((resolve) => llama.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(llama.address() as AddressInfo).port}/v1`;

  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-chat-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
  fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { title: 'Shop', narration: { baseURL: url } } }));
  ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: path.join(root, 'no-ui'), watch: false });
  port = await ui.listen(0);
});

afterAll(async () => {
  await ui.close();
  await new Promise<void>((resolve) => llama.close(() => resolve()));
});

describe('chat tools on the server', () => {
  const tools = () =>
    createChatTools({ root, cli: { root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js') }, runner: new JobRunner({ root, cliPath: 'unused' }), demo: 'demo-a', headed: false });

  it('lists the scenes in the system prompt and shows the steps of a scene', async () => {
    const system = chatSystemPrompt(root, 'demo-a', resolveConfig({ ai: { title: 'Shop' } }));
    expect(system).toContain('Product: Shop');
    expect(system).toContain('- intro: "Open the app.", pause 400 ms');
    expect(system).toContain('- details: (silent), ai hint "show the details"');
    const shown = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"intro"}' }, () => undefined);
    expect(shown.split('\n').slice(1)).toEqual(['Recorded steps:', '  1. click button "Go"', '  2. click link "Pages"']);
    await expect(tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"nope"}' }, () => undefined)).rejects.toThrow(
      'scene "nope" not found (scenes: intro, details)',
    );
  });

  it('checks the arguments of a call', () => {
    expect(parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro","padMs":"800"}' })).toEqual({ scene: 'intro', padMs: 800 });
    expect(() => parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro"}' })).toThrow('set_pause: padMs:');
    expect(() => parseToolArguments({ id: 'c', name: 'fly', arguments: '{}' })).toThrow('unknown tool "fly"');
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{draft' })).toThrow('are not JSON');
  });
});

describe('POST /api/chat', () => {
  it('edits a scene through a tool call and streams the new messages', async () => {
    answers.push({ calls: [{ id: 'c1', name: 'set_caption', args: { scene: 'intro', caption: 'Welcome' } }] }, { content: 'The caption of intro is now "Welcome".' });
    const res = await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'user', content: 'caption for intro: Welcome' }] });
    expect(res.status).toBe(200);
    const events = eventsOf(res.text);
    expect(events.map((e) => e.event)).toEqual(['message', 'tool', 'message', 'message', 'end']);
    expect(events[2].data.message.content).toContain('caption "Welcome"');
    expect(events[4].data).toEqual({ state: 'done', pending: [], error: null });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("{ caption: 'Welcome', padMs: 400 }");
    expect(bodies[bodies.length - 1].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(bodies[0].messages[0].content).toContain('You help the user improve the narrated product demo video "demo-a"');
  });

  it('asks before a long action and declines it when the user says no', async () => {
    answers.push({ content: 'Rendering a draft.', calls: [{ id: 'r1', name: 'run_demo', args: { draft: true } }] });
    const first = eventsOf((await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'user', content: 'draft please' }] })).text);
    const end = first[first.length - 1];
    expect(end.data).toEqual({ state: 'needs-approval', pending: [{ id: 'r1', name: 'run_demo', arguments: '{"draft":true}' }], error: null });
    const history = [{ role: 'user', content: 'draft please' }, first[0].data.message];

    const undecided = await post('/api/chat', { demo: 'demo-a', messages: history });
    expect(undecided.status).toBe(400);
    expect(JSON.parse(undecided.text).error).toContain('decide on the waiting actions first: run_demo (r1)');

    answers.push({ content: 'OK, no draft.' });
    const declined = eventsOf((await post('/api/chat', { demo: 'demo-a', messages: history, decisions: { r1: false } })).text);
    expect(declined.map((e) => e.event)).toEqual(['message', 'message', 'end']);
    expect(declined[0].data.message.content).toBe('Not run: the user declined this action.');
    expect(ui.runner.list()).toEqual([]);
  });

  it('refuses a bad body and says when there is nothing to cancel', async () => {
    const bad = await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'system', content: 'x' }] });
    expect(bad.status).toBe(400);
    expect((await post('/api/chat', { demo: 'nope', messages: [{ role: 'user', content: 'x' }] })).status).toBe(404);
    expect(JSON.parse((await post('/api/chat/cancel', {})).text)).toEqual({ cancelled: false });
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-chat.test.ts` ends with `Tests  5 passed (5)`.

---

## Prompt 4: documentation

**Context:** The two routes in the API table and a Chat section: the body, the events, how a turn runs and what each tool runs.
**Target Files:** `docs/ui.md`

**Change 1:** `docs/ui.md`
Identifier: the block that starts near line 56 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| `POST /api/jobs/<id>/cancel` | `{}` | `{ cancelled }`; the command and every program it started are stopped |
| `GET /api/watch` | | server-sent events: `change` `{ kind: "spec" \| "config", demo }` when a file changes on disk, `job` when a job starts or ends |

A job is `{ id, command, demo, argv, state, startedAt, endedAt, exitCode, result, error }`; `state` is `running`, `done`, `failed` or `cancelled`; `result` is what the command wrote to `PDG_RESULT` (see `docs/runbook.md`).
```
Replace with:
```markdown
| `POST /api/jobs/<id>/cancel` | `{}` | `{ cancelled }`; the command and every program it started are stopped |
| `GET /api/watch` | | server-sent events: `change` `{ kind: "spec" \| "config", demo }` when a file changes on disk, `job` when a job starts or ends |
| `POST /api/chat` | `{ demo, messages, decisions?, thinking?, headed?, role? }` | server-sent events in the answer (see "Chat" below); 400 for a bad body, 409 while another chat answer runs |
| `POST /api/chat/cancel` | `{}` | `{ cancelled }`; stops the running chat answer and the job it started |

A job is `{ id, command, demo, argv, state, startedAt, endedAt, exitCode, result, error }`; `state` is `running`, `done`, `failed` or `cancelled`; `result` is what the command wrote to `PDG_RESULT` (see `docs/runbook.md`).
```

**Change 2:** `docs/ui.md`
Identifier: the block that starts near line 85 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
curl -sN http://127.0.0.1:4321/api/jobs/<id>/events
```
````
Replace with:
````markdown
curl -sN http://127.0.0.1:4321/api/jobs/<id>/events
```

## Chat

The chat (phase 2) lets the model change one demo through the tools in `src/ai/chat-tools.ts`. The server keeps no conversation: the client sends the whole history with every request and stores the new messages it gets back.

Body of `POST /api/chat`:

- `demo`: the demo the chat works on.
- `messages`: the conversation, oldest first. A message is `{ role: "user", content }`, `{ role: "assistant", content, tool_calls?, reasoning? }` or `{ role: "tool", content, tool_call_id }`, as the events delivered them. The last message is a user message, or the assistant message whose actions wait for a decision.
- `decisions`: `{ "<tool call id>": true | false }` for the actions that wait for approval.
- `thinking`: `off` (default), `on` or `config` (as set in `chat_template_kwargs` of the settings).
- `headed`: `true` shows the browser window when a tool records steps or renders the video.
- `role`: `narration` (default) or `implementer`: which model settings (`ai.narration` or `ai.implementer`) the chat uses.

The answer is a stream of server-sent events:

| event | data |
|---|---|
| `message` | `{ message }`: a new assistant or tool message; append it to the history |
| `tool` | `{ id, name }`: a tool call starts |
| `log` | `{ id, line }`: an output line of the job a tool call started |
| `end` | `{ state, pending, error }`: `state` is `done`, `needs-approval`, `cancelled` or `failed`; `pending` lists the calls `[{ id, name, arguments }]` that wait for approval |

How a turn runs: the server sends the history to the model, with a system prompt that names the product and lists the current scenes. When the model calls tools, the server runs them and sends the results back to the model, until the model answers in text (at most 8 rounds). Reads (`list_scenes`, `show_scene`) run in the server; `set_narration`, `set_caption`, `set_pause` and `remove_scene` run `pdg scene`; `rewrite_narration` and `write_caption` run `pdg narrate --regenerate <scene> --instruction ...` (with `--caption` for the caption) as a job.

`reauthor_scene` (`pdg author --replace <scene>`), `add_scene` (`pdg author --after <scene>` or `--append`) and `run_demo` (`pdg run`, with `--draft` when asked) take minutes and open a browser, so the turn ends with `needs-approval` instead. The client shows the pending calls and sends the same history again with `decisions`. Approved calls run as jobs, refused ones get the answer "Not run: the user declined this action.", and the model continues. A user message sent instead of a decision counts as a refusal. Jobs started by the chat show in `GET /api/jobs` like any other job; while another job runs, a tool that needs a job answers with an error that the model reads.

A tool that fails (unknown scene, bad arguments, a failed job) does not end the turn: the model gets the error as the tool result and can try again or ask. One chat answer runs at a time. `POST /api/chat/cancel`, or closing the connection, stops it; a tool call that was running gets the answer "Stopped: the user cancelled the chat.".
````

**Verify:** `grep -c "^## Chat$" docs/ui.md` prints `1`. `npm run check` shows no failed test and ends with `Tests  660 passed (660)`.

---

## Review gate (human)

The chat panel comes in P2-4, so try the API with `curl` against your llama.cpp server (started with `--jinja`). Start `pdg ui`, then in another terminal:

```
curl -sN -X POST -H 'content-type: application/json' \
  -d '{"demo":"<demo>","messages":[{"role":"user","content":"What does the first scene say?"}]}' \
  http://127.0.0.1:4321/api/chat
curl -sN -X POST -H 'content-type: application/json' \
  -d '{"demo":"<demo>","messages":[{"role":"user","content":"Make the caption of <scene> shorter, keep the audio."}]}' \
  http://127.0.0.1:4321/api/chat
curl -sN -X POST -H 'content-type: application/json' \
  -d '{"demo":"<demo>","messages":[{"role":"user","content":"Render a quick draft."}]}' \
  http://127.0.0.1:4321/api/chat
```

Check and report back:

1. The first answers in text after a `show_scene` or `list_scenes` call (or straight from the scene list in the prompt).
2. The second runs `write_caption`: you see `tool`, `log` lines of the narrate job, and `git diff` shows only the caption of that scene changed.
3. The third ends with `"state":"needs-approval"` and a `run_demo` call in `pending`, and nothing is rendered.
4. How long each answer took. Thinking is off by default; with `"thinking":"on"` in the body expect about twice the time, as in the tool check.

After this, P2-4 adds the chat panel: the conversation per demo in IndexedDB, import and export, the approval buttons, and the thinking and show-browser switches.
