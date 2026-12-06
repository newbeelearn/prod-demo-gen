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
