import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { parseSnapshot } from '../src/author/snapshot';
import { decideSteps, type StepsInput } from '../src/author/steps';
import { buildVocabulary } from '../src/author/vocabulary';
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
  ['- button "Last 30 Days" [ref=e1]', '- textbox "Search Pages..." [ref=e2]', '- button "Apply" [ref=e3]'].join('\n'),
);
const viewport = { width: 1280, height: 800 };

function input(over: Partial<StepsInput> = {}): StepsInput {
  return {
    goal: 'filter the pages by the word tool',
    url: 'http://app.test/',
    title: 'App',
    product: 'Product: GSC\nAbout: Explore search data',
    history: [],
    entries,
    view: buildVocabulary(entries, viewport, 'filter the pages by the word tool', 40),
    viewport,
    image: null,
    system: config.ai.prompt.authorSystem,
    user: config.ai.prompt.author,
    ...over,
  };
}

const step = (action: string, target: string, value = '') => ({ action, target, value });
const answer = (steps: unknown[], done = false) => ({ done, steps });
const lastOf = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('decideSteps', () => {
  it('builds the prompts from the settings and returns the steps', async () => {
    const client = new ScriptedClient([answer([step('fill', 'Search Pages', 'tool'), step('press', 'Search Pages', 'Enter')])]);
    const result = await decideSteps(client, input({ history: ['1. click button "Last 30 Days" -> the page changed'] }));
    expect(result).toMatchObject({ done: false, attempts: 1 });
    expect(result.steps).toEqual([step('fill', 'Search Pages', 'tool'), step('press', 'Search Pages', 'Enter')]);
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('You operate a web page to reach a goal');
    const text = String(user.content);
    expect(text).toContain('Product: GSC');
    expect(text).toContain('Goal: filter the pages by the word tool');
    expect(text).toContain('Page: App (http://app.test/)');
    expect(text).toContain('Steps so far:\n1. click button "Last 30 Days" -> the page changed');
    expect(text).toContain('Elements you can use (copy the name exactly):');
    expect(text).toContain('textbox "Search Pages..."');
    expect(text).not.toContain('screenshot');
  });

  it('sends the screenshot as an image part before the text', async () => {
    const client = new ScriptedClient([answer([], true)]);
    const image = 'data:image/jpeg;base64,AAAA';
    const result = await decideSteps(client, input({ image }));
    expect(result.done).toBe(true);
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0]).toEqual({ type: 'image_url', image_url: { url: image } });
    expect(String(content[1].text)).toContain('A screenshot of the page is attached.');
  });

  it('sends back a first step whose element is not on the page, with real names', async () => {
    const client = new ScriptedClient([answer([step('click', 'Foo')]), answer([step('click', 'Apply')])]);
    const result = await decideSteps(client, input());
    expect(result.attempts).toBe(2);
    expect(lastOf(client.requests[1])).toContain('step 1: no element for click is called "Foo"; use one of these names: ');
    expect(lastOf(client.requests[1])).toContain('Apply');
  });

  it('only checks the first step against the page: later steps may use elements that appear afterwards', async () => {
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Custom Range')])]);
    const result = await decideSteps(client, input());
    expect(result.attempts).toBe(1);
    expect(result.steps).toHaveLength(2);
  });

  it('refuses a step that does not fit the element, a missing value, and an answer without steps', async () => {
    const client = new ScriptedClient([
      answer([step('fill', 'Apply', 'x')]),
      answer([step('fill', 'Search Pages', '')]),
      answer([]),
      answer([step('click', 'Apply')]),
    ]);
    const result = await decideSteps(client, input(), { retries: 3 });
    expect(result.steps).toEqual([step('click', 'Apply')]);
    expect(lastOf(client.requests[1])).toContain('no element for fill is called "Apply"; use one of these names: Search Pages...');
    expect(lastOf(client.requests[2])).toContain('step 1: fill needs a non-empty value');
    expect(lastOf(client.requests[3])).toContain('give at least one step, or answer done true');
  });

  it('done true ends without steps, even when the model also lists steps', async () => {
    const result = await decideSteps(new ScriptedClient([answer([step('click', 'Apply')], true)]), input());
    expect(result).toMatchObject({ done: true, steps: [] });
  });

  it('refuses a target that is only a role word, with a real name as example', async () => {
    const client = new ScriptedClient([answer([step('click', 'textbox ')]), answer([step('click', 'Apply')])]);
    await decideSteps(client, input());
    expect(lastOf(client.requests[1])).toContain('target "textbox " is only a kind of element; write the name from the list');
  });

  it('refuses a click on a text field and asks for fill', async () => {
    const client = new ScriptedClient([answer([step('click', 'Search Pages')]), answer([step('fill', 'Search Pages', 'tool')])]);
    const result = await decideSteps(client, input());
    expect(result.steps).toEqual([step('fill', 'Search Pages', 'tool')]);
    expect(lastOf(client.requests[1])).toContain('"Search Pages..." is a text field: do not click it, use fill');
  });

  it('knows the options of a list: fill is refused, select needs one of them', async () => {
    const withList = parseSnapshot(['- combobox [ref=e1]: "8"', '- button "Apply" [ref=e2]'].join('\n'));
    withList[0].options = ['August', 'September', 'October'];
    const custom = input({ entries: withList, view: buildVocabulary(withList, viewport, '', 40) });
    const client = new ScriptedClient([
      answer([step('fill', 'combobox 1', 'September')]),
      answer([step('select', 'combobox 1', 'Smarch')]),
      answer([step('select', 'combobox 1', 'Sep')]),
    ]);
    const result = await decideSteps(client, custom, { retries: 3 });
    expect(result.steps).toEqual([step('select', 'combobox 1', 'Sep')]);
    expect(lastOf(client.requests[1])).toContain('"combobox 1" is a list, not a text field; use select with one of its options: August, September, October');
    expect(lastOf(client.requests[2])).toContain('"Smarch" is not an option of "combobox 1"; the options are: August, September, October');
  });
});
