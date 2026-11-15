import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildCandidates } from '../src/author/candidates';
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
    '- button "Last 30 Days" [ref=e11] [cursor=pointer]',
    '- textbox "Search Pages..." [ref=e12]',
    '- button "Apply" [ref=e13] [cursor=pointer]',
  ].join('\n'),
);
const view = buildCandidates(entries, { width: 1280, height: 800 }, 'filter the pages by tool', 40);

function input(over: Partial<DecideInput> = {}): DecideInput {
  return {
    goal: 'filter the pages by the word tool',
    url: 'http://app.test/',
    title: 'App',
    product: 'Product: GSC\nAbout: Explore search data',
    plan: [],
    history: [],
    view,
    image: null,
    imageNote: 'A screenshot of the page is attached.',
    recent: [],
    system: config.ai.prompt.authorSystem,
    user: config.ai.prompt.author,
    ...over,
  };
}

const act = (action: string, element: number, value = '', reason = 'because') => ({ action, element, value, reason });
const lastOf = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('decideNext', () => {
  it('builds the prompts from the settings and maps the element number to the reference', async () => {
    const client = new ScriptedClient([act('fill', 2, 'tool')]);
    const result = await decideNext(
      client,
      input({ plan: ['Type tool into the Search Pages box', 'Press Enter'], history: ['1. click button "Last 30 Days" -> the page changed'] }),
    );
    expect(result.decision).toEqual({ action: 'fill', element: 2, ref: 'e12', value: 'tool', reason: 'because' });
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('numbered in a list');
    const text = String(user.content);
    expect(text).toContain('Product: GSC');
    expect(text).toContain('Goal: filter the pages by the word tool');
    expect(text).toContain('Plan:\n1. Type tool into the Search Pages box\n2. Press Enter');
    expect(text).toContain('Steps so far:\n1. click button "Last 30 Days" -> the page changed');
    expect(text).toContain('Elements you can use (the number comes first):');
    expect(text).toContain('2 textbox "Search Pages..."');
    expect(text).not.toContain('screenshot');
  });

  it('sends the screenshot as an image part before the text when there is one', async () => {
    const client = new ScriptedClient([act('done', 0)]);
    const image = 'data:image/jpeg;base64,AAAA';
    await decideNext(client, input({ image, imageNote: 'A screenshot of the page is attached. The red numbers are the numbers in the list.' }));
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0]).toEqual({ type: 'image_url', image_url: { url: image } });
    expect(content[1].type).toBe('text');
    expect(String(content[1].text)).toContain('The red numbers are the numbers in the list.');
  });

  it('sends back an element number that is not in the list', async () => {
    const client = new ScriptedClient([act('click', 99), act('click', 1)]);
    const result = await decideNext(client, input());
    expect(result.attempts).toBe(2);
    expect(lastOf(client.requests[1])).toContain('element 99 is not in the list; use a number from 1 to 3');
  });

  it('refuses an action that does not fit the element, and an empty value', async () => {
    const client = new ScriptedClient([act('fill', 1, 'x'), act('fill', 2, ''), act('fill', 2, 'tool')]);
    const result = await decideNext(client, input());
    expect(result.decision).toMatchObject({ action: 'fill', element: 2, value: 'tool' });
    expect(lastOf(client.requests[1])).toContain('fill cannot be used on a button (element 1); fill works on: textbox, searchbox, spinbutton, combobox');
    expect(lastOf(client.requests[2])).toContain('fill needs a non-empty value');
  });

  it('accepts done with element 0', async () => {
    const result = await decideNext(new ScriptedClient([act('done', 0)]), input());
    expect(result.decision).toMatchObject({ action: 'done', element: 0, ref: '' });
  });

  it('refuses an action that was already done twice, but allows it once', async () => {
    const choice = { action: 'click' as const, ref: 'e11', value: '' };
    const once = await decideNext(new ScriptedClient([act('click', 1)]), input({ recent: [choice] }));
    expect(once.attempts).toBe(1);
    const client = new ScriptedClient([act('click', 1), act('click', 3)]);
    const twice = await decideNext(client, input({ recent: [choice, choice] }));
    expect(twice.decision.ref).toBe('e13');
    expect(lastOf(client.requests[1])).toContain('this exact action was already done 2 times');
  });
});
