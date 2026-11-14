import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { decideNext, type DecideInput } from '../src/author/decide';
import { parseSnapshot } from '../src/author/snapshot';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 12, promptTokens: 300 };
  }
}

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data' } });
const entries = parseSnapshot(
  [
    '- heading "Pages" [level=1]',
    '- button "Last 30 Days" [ref=e1] [cursor=pointer]',
    '- textbox "Search Pages..." [ref=e2]',
    '- button "Apply" [ref=e3] [cursor=pointer]',
  ].join('\n'),
);

function input(over: Partial<DecideInput> = {}): DecideInput {
  return {
    goal: 'filter the pages by tool',
    url: 'http://app.test/',
    title: 'App',
    product: 'Product: GSC\nAbout: Explore search data',
    history: [],
    entries,
    maxElements: 80,
    system: config.ai.prompt.authorSystem,
    user: config.ai.prompt.author,
    previous: null,
    ...over,
  };
}

const act = (action: string, ref: string, value = '', reason = 'because') => ({ action, ref, value, reason });

describe('decideNext', () => {
  it('builds the prompts from the settings and returns a valid decision', async () => {
    const client = new ScriptedClient([act('click', 'e2')]);
    const result = await decideNext(client, input());
    expect(result.decision).toEqual({ action: 'click', ref: 'e2', value: '', reason: 'because' });
    expect(result.attempts).toBe(1);
    expect(result.shown).toBe(3);
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('You operate a web page step by step');
    const text = String(user.content);
    expect(text).toContain('Product: GSC');
    expect(text).toContain('Goal: filter the pages by tool');
    expect(text).toContain('Page: App (http://app.test/)');
    expect(text).toContain('e1 button "Last 30 Days"');
    expect(text).toContain('(heading "Pages")');
    expect(text).not.toContain('Steps so far');
  });

  it('shows the last steps when there is a history', async () => {
    const client = new ScriptedClient([act('done', '')]);
    await decideNext(client, input({ history: ['1. click button "Last 30 Days" -> the page changed'] }));
    expect(String(client.requests[0].messages[1].content)).toContain('Steps so far:\n1. click button "Last 30 Days" -> the page changed');
  });

  it('sends back a reference that is not in the list, with valid ones', async () => {
    const client = new ScriptedClient([act('click', 'e99'), act('click', 'e1')]);
    const result = await decideNext(client, input());
    expect(result.attempts).toBe(2);
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('ref "e99" is not in the list; use one of: e1, e2, e3');
  });

  it('refuses an action that does not fit the element, and an empty value', async () => {
    const client = new ScriptedClient([act('fill', 'e1', 'x'), act('fill', 'e2', ''), act('fill', 'e2', 'tool')]);
    const result = await decideNext(client, input());
    expect(result.decision).toMatchObject({ action: 'fill', ref: 'e2', value: 'tool' });
    const second = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(second.content)).toContain('fill cannot be used on a button; fill works on: textbox, searchbox, spinbutton, combobox');
    const third = client.requests[2].messages[client.requests[2].messages.length - 1];
    expect(String(third.content)).toContain('fill needs a non-empty value');
  });

  it('accepts done without a reference, and refuses to repeat an action that changed nothing', async () => {
    expect((await decideNext(new ScriptedClient([act('done', '')]), input())).decision.action).toBe('done');
    const previous = { choice: { action: 'click' as const, ref: 'e1', value: '' }, changed: false };
    const client = new ScriptedClient([act('click', 'e1'), act('click', 'e3')]);
    const result = await decideNext(client, input({ previous }));
    expect(result.decision.ref).toBe('e3');
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('the page did not change');
  });

  it('does not offer references beyond the element limit', async () => {
    const client = new ScriptedClient([act('click', 'e3'), act('click', 'e1')]);
    const result = await decideNext(client, input({ maxElements: 2 }));
    expect(result.decision.ref).toBe('e1');
    expect(result.shown).toBe(1);
  });
});
