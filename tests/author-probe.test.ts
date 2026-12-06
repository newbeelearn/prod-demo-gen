import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { ProbePage } from '../src/author/page';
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
  ran: string[] = [];
  closed = false;
  private index = 0;
  private attempts = 0;
  constructor(
    private snapshots: string[],
    private opts: { urls?: string[]; failActs?: number[]; options?: Record<string, string[]>; infos?: Record<string, string> } = {},
  ) {}
  async options(ref: string): Promise<{ labels: string[] | null; info: string }> {
    const labels = this.opts.options?.[ref] ?? null;
    return { labels, info: this.opts.infos?.[ref] ?? (labels === null ? 'unknown' : `SELECT, ${labels.length} options`) };
  }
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
  async screenshot(): Promise<string> {
    return 'data:image/jpeg;base64,AAAA';
  }
  async act(choice: ActionChoice): Promise<void> {
    this.attempts++;
    if (this.opts.failActs?.includes(this.attempts)) throw new Error('locator.click: Timeout 5000ms exceeded.\nCall log: ...');
    this.acts.push(choice);
    this.index++;
  }
  async settle(): Promise<void> {}
  async run(code: string): Promise<void> {
    this.ran.push(code);
  }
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

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data', author: { settleMs: 0 } } });
const step = (action: string, target: string, value = '') => ({ action, target, value });
const answer = (steps: unknown[], done = false) => ({ done, steps });
const opts = (page: FakePage, client: LlmClient, extra: Record<string, unknown> = {}) => ({
  url: 'http://app.test/',
  goal: 'filter the pages by tool',
  config,
  client,
  openPage: async () => page,
  out: null,
  ...extra,
});

describe('authorProbe', () => {
  it('without --execute it makes one decision, does not touch the page and prints the statements', async () => {
    const page = new FakePage([S0]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('fill', 'Search Pages', 'tool')])]);
    const result = await authorProbe(opts(page, client));
    expect(page.acts).toEqual([]);
    expect(page.closed).toBe(true);
    expect(result.steps.map((s) => s.outcome)).toEqual(['planned', 'planned']);
    expect(result.steps.map((s) => s.statement)).toEqual([
      "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
    ]);
    expect(result.stopped).toContain('decision only');
    expect(result.statements).toEqual([]);
    expect(result.asks[0].elements).toBe('3/3/3');
    expect(result.firstElements).toContain('button "Last 30 Days"');
    expect(result.firstSnapshot[0]).toBe('- heading "Pages" [level=1]');
  });

  it('with --execute it runs all steps of an answer that resolve, asks again, and stops at done', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days'), step('fill', 'Search Pages', 'tool')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(page.acts.map((a) => a.action)).toEqual(['click', 'fill']);
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'changed']);
    expect(result.statements).toEqual([
      "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
    ]);
    expect(result.asks).toHaveLength(2);
    expect(result.stopped).toBe('done');
  });

  it('a later step whose element does not appear ends the round, and the model is asked again with that in the history', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days'), step('click', 'Missing thing')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'unresolved']);
    const second = String(client.requests[1].messages[1].content);
    expect(second).toContain('2. click "Missing thing" -> no such element on the page');
    expect(result.stopped).toBe('done');
  });

  it('does not run a destructive action the goal does not ask for, and tells the model', async () => {
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([
      answer([step('click', 'Delete report')]),
      answer([step('click', 'Last 30 Days')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['blocked', 'changed']);
    expect(page.acts.map((a) => a.ref)).toEqual(['e1']);
    expect(result.steps[0].note).toContain('"delete"');
    expect(String(client.requests[1].messages[1].content)).toContain('not done: "Delete report" looks destructive');
    const entry = parseSnapshot(S0).find((e) => e.ref === 'e3')!;
    expect(blockedReason(entry, 'delete the report', ['delete'])).toBeNull();
    expect(blockedReason(entry, 'filter pages', ['delete'])).toContain('looks destructive');
  });

  it('a failed action is reported to the model and the loop goes on', async () => {
    const page = new FakePage([S0, S1], { failActs: [1] });
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days')]),
      answer([step('fill', 'Search Pages', 'tool')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['failed', 'changed']);
    expect(result.steps[0].note).toBe('locator.click: Timeout 5000ms exceeded.');
    expect(result.statements).toHaveLength(1);
  });

  it('a third identical action is refused', async () => {
    const page = new FakePage([S0, S0, S0, S0]);
    const same = answer([step('click', 'Last 30 Days')]);
    const client = new ScriptedClient([same, same, same, answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, steps: 6 }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['unchanged', 'unchanged', 'repeat']);
    expect(result.stopped).toBe('done');
  });

  it('stops when the page leaves the site, and at the step limit', async () => {
    const left = new FakePage([S0, S1], { urls: ['http://app.test/', 'http://other.test/'] });
    const first = await authorProbe(opts(left, new ScriptedClient([answer([step('click', 'Last 30 Days')])]), { execute: true }));
    expect(first.stopped).toBe('the page left the site');

    const page = new FakePage([S0, S1, S2, S3]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Search Pages')])]);
    const limited = await authorProbe(opts(page, client, { execute: true, steps: 1 }));
    expect(limited.steps).toHaveLength(1);
    expect(limited.stopped).toBe('step limit');
  });

  it('stops with the reason when the model gives no valid answer', async () => {
    const bad = answer([step('click', 'Nothing here')]);
    const result = await authorProbe(opts(new FakePage([S0]), new ScriptedClient([bad, bad, bad]), { execute: true }));
    expect(result.stopped).toBe('the model gave no valid answer');
    expect(result.asks[0].note).toContain('no element for click is called "Nothing here"');
  });

  it('writes the details file and words the result', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, out }));
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).steps).toHaveLength(1);
    const text = formatProbe(result);
    expect(text).toContain('ask 1  1 step  attempts 1');
    expect(text).toContain('step 1  click button "Last 30 Days"  changed');
    expect(text).toContain("await page.getByRole('button', { name: 'Last 30 Days' }).click();");
    expect(text).toContain('ask 2  done');
    expect(text).toContain('stopped: done after 2 asks and 1 step');
    expect(text).toContain('statements that worked:');
  });

  it('vision screenshot: the picture goes to the model and to a file', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')])]);
    const result = await authorProbe(opts(new FakePage([S0]), client, { vision: 'screenshot', out }));
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0].type).toBe('image_url');
    expect(String(content[1].text)).toContain('A screenshot of the page is attached.');
    const file = path.join(path.dirname(out), 'author-probe', 'ask-01.jpg');
    expect(fs.existsSync(file)).toBe(true);
    expect(result.asks[0].image).toBe(file);
    expect(formatProbe(result)).toContain('screenshot: ');
  });

  it('tells the model which new elements a step made appear', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps[0].appeared).toEqual(['button "Apply"']);
    expect(String(client.requests[1].messages[1].content)).toContain(
      '1. click button "Last 30 Days" -> the page changed; new elements: button "Apply"',
    );
    expect(formatProbe(result)).toContain('new: button "Apply"');
  });

  it('a field without a name is offered by its placeholder and written with getByPlaceholder', async () => {
    const snap = ['- button "Page Filters" [ref=e1] [cursor=pointer]', '- textbox [ref=e2]:', '  - /placeholder: Search Pages...'].join('\n');
    const client = new ScriptedClient([answer([step('fill', 'textbox "Search Pages..."', 'tool'), step('press', 'Search Pages', 'Enter')])]);
    const result = await authorProbe(opts(new FakePage([snap]), client));
    expect(result.firstElements).toContain('textbox "Search Pages..."');
    expect(result.steps.map((s) => s.statement)).toEqual([
      "await page.getByPlaceholder('Search Pages...').fill('tool');",
      "await page.getByPlaceholder('Search Pages...').press('Enter');",
    ]);
  });

  it('writes the statements that worked as a codegen file for pdg stitch', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'codegen.ts');
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('fill', 'Search Pages', 'tool')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, codegen: file }));
    expect(fs.readFileSync(file, 'utf8')).toBe(
      [
        "import { test, expect } from '@playwright/test';",
        '',
        "test('test', async ({ page }) => {",
        '  await page.goto("http://app.test/");',
        "  await page.getByRole('button', { name: 'Last 30 Days' }).click();",
        "  await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
        '});',
        '',
      ].join('\n'),
    );
    expect(result.codegenFile).toBe(file);
    expect(formatProbe(result)).toContain('codegen file: ');
  });

  it('reads the options of a select, shows them to the model and writes the exact option into the statement', async () => {
    const snap = ['- button "Last 30 Days" [ref=e1]', '- combobox [ref=e2]: August'].join('\n');
    const page = new FakePage([snap], { options: { e2: ['August', 'September', 'October'] } });
    const client = new ScriptedClient([answer([step('select', 'combobox 1', 'Sep')])]);
    const result = await authorProbe(opts(page, client));
    expect(result.firstElements).toContain('combobox "combobox 1" = "August" [options: August | September | October]');
    expect(String(client.requests[0].messages[1].content)).toContain('[options: August | September | October]');
    expect(result.steps[0].statement).toBe("await page.getByRole('combobox').selectOption('September');");
    expect(result.asks[0].lists).toEqual(['combobox "combobox 1" = "August" [options: August | September | October]']);
    expect(result.asks[0].elementsText).toBe(result.firstElements);
    expect(formatProbe(result)).toContain('  list: combobox "combobox 1" = "August" [options: August | September | October]');
  });

  it('a later step that clicks a text field is not done and the model is told', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days'), step('click', 'Search Pages')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'blocked']);
    expect(result.steps[1].note).toContain('is a text field: do not click it, use fill');
    expect(String(client.requests[1].messages[1].content)).toContain('not done: "Search Pages..." is a text field');
  });

  it('says why the options of a list could not be read, and keeps the raw lines around it', async () => {
    const snap = ['- button "Last 30 Days" [ref=e1]', '- combobox [ref=e2]', '  - generic: x'].join('\n');
    const page = new FakePage([snap], { infos: { e2: 'DIV, 0 options' } });
    const result = await authorProbe(opts(page, new ScriptedClient([answer([step('click', 'Last 30 Days')])])));
    expect(result.asks[0].lists).toEqual(['combobox "combobox 1"   [options not read: DIV, 0 options]']);
    expect(result.asks[0].listSnapshot).toEqual(['- combobox [ref=e2]', '  - generic: x']);
    expect(formatProbe(result)).toContain('  list: combobox "combobox 1"   [options not read: DIV, 0 options]');
  });

  it('uses the options that the snapshot itself lists under a select', async () => {
    const snap = ['- button "Last 30 Days" [ref=e1]', '- combobox [ref=e2]: Jan', '  - option "Jan" [selected]', '  - option "Feb"'].join('\n');
    const client = new ScriptedClient([answer([step('select', 'combobox 1', 'Feb')])]);
    const result = await authorProbe(opts(new FakePage([snap]), client));
    expect(result.firstElements).toContain('combobox "combobox 1" = "Jan" [options: Jan | Feb]');
    expect(result.steps[0].statement).toBe("await page.getByRole('combobox').selectOption('Feb');");
  });

  it('keeps statements without a visible effect out of the codegen file and shows them as comments and in the output', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'codegen.ts');
    const page = new FakePage([S0, S1, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Apply')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, codegen: file }));
    expect(result.statements).toEqual(["await page.getByRole('button', { name: 'Last 30 Days' }).click();"]);
    expect(result.noEffect).toEqual(["await page.getByRole('button', { name: 'Apply' }).click();"]);
    expect(fs.readFileSync(file, 'utf8')).toContain("  // no visible effect, left out: await page.getByRole('button', { name: 'Apply' }).click();");
    expect(formatProbe(result)).toContain('statements without a visible effect (left out of the codegen file):');
  });
});
