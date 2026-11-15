import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { Mark, ProbePage } from '../src/author/page';
import { parseSnapshot } from '../src/author/snapshot';
import type { ActionChoice } from '../src/author/statement';
import { resolveConfig } from '../src/schemas/index';
import { authorProbe, blockedReason, formatProbe } from '../src/stages/author-probe';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 10, promptTokens: 100 };
  }
}

class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
  shots: Mark[][] = [];
  closed = false;
  private index = 0;
  private attempts = 0;
  constructor(
    private snapshots: string[],
    private opts: { urls?: string[]; failActs?: number[] } = {},
  ) {}
  url(): string {
    const urls = this.opts.urls ?? ['http://app.test/'];
    return urls[Math.min(this.index, urls.length - 1)];
  }
  async title(): Promise<string> {
    return 'App';
  }
  viewport(): { width: number; height: number } {
    return { width: 1280, height: 800 };
  }
  async snapshot(): Promise<string> {
    return this.snapshots[Math.min(this.index, this.snapshots.length - 1)];
  }
  async screenshot(marks: Mark[]): Promise<string> {
    this.shots.push(marks);
    return 'data:image/jpeg;base64,AAAA';
  }
  async act(choice: ActionChoice): Promise<void> {
    this.attempts++;
    if (this.opts.failActs?.includes(this.attempts)) throw new Error('locator.click: Timeout 5000ms exceeded.\nCall log: ...');
    this.acts.push(choice);
    this.index++;
  }
  async settle(): Promise<void> {}
  async close(): Promise<void> {
    this.closed = true;
  }
}

const S0 = [
  '- heading "Pages" [level=1]',
  '- button "Last 30 Days" [ref=e1] [cursor=pointer]',
  '- textbox "Search Pages..." [ref=e2]',
  '- button "Delete report" [ref=e3] [cursor=pointer]',
].join('\n');
const S1 = `${S0}\n- button "Apply" [ref=e4] [cursor=pointer]`;
const S2 = `${S1}\n- text: Result table`;
const S3 = `${S2}\n- text: More`;

const B0 = [
  '- button "Last 30 Days" [ref=e1] [cursor=pointer] [box=100,50,120,32]',
  '- textbox "Search Pages..." [ref=e2] [box=300,50,200,32]',
  '- button "Far below" [ref=e3] [box=100,2000,80,30]',
].join('\n');

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data', author: { settleMs: 0 } } });
const act = (action: string, element: number, value = '') => ({ action, element, value, reason: 'r' });
const opts = (page: FakePage, client: LlmClient, extra: Record<string, unknown> = {}) => ({
  url: 'http://app.test/',
  goal: 'filter the pages by tool',
  config,
  client,
  openPage: async () => page,
  out: null,
  plan: false,
  ...extra,
});

describe('authorProbe', () => {
  it('without --execute it makes one decision, does not touch the page and prints the statement', async () => {
    const page = new FakePage([S0]);
    const result = await authorProbe(opts(page, new ScriptedClient([act('click', 1)])));
    expect(page.acts).toEqual([]);
    expect(page.closed).toBe(true);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toMatchObject({
      outcome: 'not executed',
      statement: "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      elements: '3/3/3',
    });
    expect(result.stopped).toContain('decision only');
    expect(result.statements).toEqual([]);
    expect(result.firstElements).toContain('1 button "Last 30 Days"');
  });

  it('with --execute it runs the steps until the model says done and collects the statements', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([act('click', 1), act('fill', 2, 'tool'), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(page.acts.map((a) => a.action)).toEqual(['click', 'fill']);
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'changed', 'done']);
    expect(result.statements).toEqual([
      "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
    ]);
    expect(result.stopped).toBe('done');
  });

  it('does not run a destructive action the goal does not ask for, and tells the model', async () => {
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([act('click', 3), act('click', 1), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['blocked', 'changed', 'done']);
    expect(page.acts.map((a) => a.ref)).toEqual(['e1']);
    expect(result.steps[0].note).toContain('"delete"');
    const entry = parseSnapshot(S0).find((e) => e.ref === 'e3')!;
    expect(blockedReason(entry, 'delete the report', ['delete'])).toBeNull();
    expect(blockedReason(entry, 'filter pages', ['delete'])).toContain('looks destructive');
  });

  it('a failed action is reported to the model and the loop goes on', async () => {
    const page = new FakePage([S0, S1], { failActs: [1] });
    const client = new ScriptedClient([act('click', 1), act('click', 2), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['failed', 'changed', 'done']);
    expect(result.steps[0].note).toBe('locator.click: Timeout 5000ms exceeded.');
    expect(result.statements).toHaveLength(1);
  });

  it('an action that changes nothing is reported, and a third identical action is refused', async () => {
    const page = new FakePage([S0, S0, S0]);
    const client = new ScriptedClient([act('click', 1), act('click', 1), act('click', 1), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['unchanged', 'unchanged', 'done']);
    expect(result.steps[2].attempts).toBe(2);
  });

  it('stops when the page leaves the site, and at the step limit', async () => {
    const left = new FakePage([S0, S1], { urls: ['http://app.test/', 'http://other.test/'] });
    const first = await authorProbe(opts(left, new ScriptedClient([act('click', 1)]), { execute: true }));
    expect(first.stopped).toBe('the page left the site');

    const page = new FakePage([S0, S1, S2, S3]);
    const client = new ScriptedClient([act('click', 1), act('click', 2), act('click', 4)]);
    const limited = await authorProbe(opts(page, client, { execute: true, steps: 2 }));
    expect(limited.steps).toHaveLength(2);
    expect(limited.stopped).toBe('step limit');
  });

  it('stops with the reason when the model gives no valid answer', async () => {
    const bad = act('click', 99);
    const result = await authorProbe(opts(new FakePage([S0]), new ScriptedClient([bad, bad, bad]), { execute: true }));
    expect(result.stopped).toBe('the model gave no valid answer');
    expect(result.steps[0].outcome).toBe('failed');
    expect(result.steps[0].note).toContain('not in the list');
  });

  it('writes the details file and words the result', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([act('click', 1), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true, out }));
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).steps).toHaveLength(2);
    const text = formatProbe(result);
    expect(text).toContain('step 1  click button "Last 30 Days"  [element 1]  changed');
    expect(text).toContain("await page.getByRole('button', { name: 'Last 30 Days' }).click();");
    expect(text).toContain('stopped: done after 2 steps');
    expect(text).toContain('statements that worked:');
  });

  it('makes a plan first and shows it to the model at every step', async () => {
    const client = new ScriptedClient([{ steps: ['Click Last 30 Days', 'Type tool'] }, act('click', 1)]);
    const result = await authorProbe(opts(new FakePage([S0]), client, { plan: true }));
    expect(result.plan).toEqual(['Click Last 30 Days', 'Type tool']);
    expect(String(client.requests[1].messages[1].content)).toContain('Plan:\n1. Click Last 30 Days\n2. Type tool');
    expect(formatProbe(result)).toContain('plan:\n  1. Click Last 30 Days\n  2. Type tool');
  });

  it('a plan that fails is reported and the probe goes on without it', async () => {
    const bad = { steps: [] };
    const client = new ScriptedClient([bad, bad, bad, act('click', 1)]);
    const result = await authorProbe(opts(new FakePage([S0]), client, { plan: true }));
    expect(result.plan).toEqual([]);
    expect(result.planNote).toContain('no plan');
    expect(result.steps[0].outcome).toBe('not executed');
  });

  it('vision marks: only elements in the viewport are listed and marked, the screenshot goes to the model and to a file', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([B0]);
    const client = new ScriptedClient([act('click', 1)]);
    const result = await authorProbe(opts(page, client, { vision: 'marks', out }));
    expect(page.shots[0]).toEqual([
      { n: 1, x: 100, y: 50, width: 120, height: 32 },
      { n: 2, x: 300, y: 50, width: 200, height: 32 },
    ]);
    expect(result.firstElements).not.toContain('Far below');
    expect(result.steps[0].elements).toBe('2/2/3');
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0].type).toBe('image_url');
    expect(String(content[1].text)).toContain('The red numbers on it are the numbers of the elements in the list.');
    const file = path.join(path.dirname(out), 'author-probe', 'step-01.jpg');
    expect(fs.existsSync(file)).toBe(true);
    expect(result.steps[0].image).toBe(file);
  });

  it('vision screenshot: the picture has no marks', async () => {
    const page = new FakePage([B0]);
    const client = new ScriptedClient([act('click', 1)]);
    await authorProbe(opts(page, client, { vision: 'screenshot' }));
    expect(page.shots[0]).toEqual([]);
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(String(content[1].text)).toContain('A screenshot of the page is attached.');
    expect(String(content[1].text)).not.toContain('red numbers');
  });
});
