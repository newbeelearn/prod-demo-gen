# prd-demo-gen — AI-11-fixes-1 (see what the model saw: the lists with their options)

**Why:** In your date-range run the 35B model's `select "September 2026" in combobox "combobox 1"` timed out again (`locator.selectOption: Timeout 5000ms exceeded`). That is the symptom `AI-11-plan.md` fixes: Playwright's `selectOption` waits for an option that matches, and a native `<select>` does not list its options in the snapshot, so the model guessed. From your output I cannot tell whether AI-11 was already applied when you ran it, and the details file does not show the elements of the later questions (it keeps only `firstElements`, the first question), so I cannot see whether the options were read.

**Check first:** `grep -c attachOptions src/stages/author-probe.ts` prints `0` when AI-11 is **not** applied: then apply `AI-11-plan.md` first, and then this plan. If it prints a number, apply this plan directly.

**What this plan changes (diagnostics only):**
- Every question (`asks[]` in `.build/author-probe.json`) now stores `elementsText`, the exact list the model was shown, and `lists`, the lines of the lists with their options.
- The printed output shows them: `  list: combobox "combobox 1" = "August" [options: August | September | October]`. If a select has no `[options: ...]`, the options could not be read (a custom dropdown, not a native select), and the run says so by showing the list without them.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

---

## Prompt 1: src/stages/author-probe.ts

**Context:** `ProbeAsk` gets `lists` and `elementsText` (also for a question the model could not answer); `formatProbe` prints a `list:` line for every list of a question. This replaces the whole file.
**Target File:** `src/stages/author-probe.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { matchOption, resolveTarget } from '../author/resolve';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { decideSteps, stepProblem, type PlannedStep } from '../author/steps';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { buildVocabulary, describeElement, isUsable, renderVocabularyText } from '../author/vocabulary';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export type VisionMode = 'off' | 'screenshot';

export interface AuthorProbeOptions {
  url: string;
  goal: string;
  root?: string;
  demo?: string;
  config?: Config;
  execute?: boolean;
  steps?: number;
  headed?: boolean;
  loadStorage?: string;
  vision?: VisionMode;
  codegen?: string;
  out?: string | null;
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export type StepOutcome = 'planned' | 'changed' | 'unchanged' | 'failed' | 'blocked' | 'unresolved' | 'repeat';

export interface ProbeStep {
  n: number;
  ask: number;
  action: string;
  target: string;
  value: string;
  description: string;
  statement: string | null;
  approximate: boolean;
  outcome: StepOutcome;
  note: string | null;
  appeared: string[];
}

export interface ProbeAsk {
  n: number;
  ms: number;
  attempts: number;
  promptTokens: number;
  elements: string;
  image: string | null;
  done: boolean;
  planned: PlannedStep[];
  note: string | null;
  lists: string[];
  elementsText: string;
}

export interface ProbeResult {
  url: string;
  goal: string;
  execute: boolean;
  role: string;
  model: string;
  vision: VisionMode;
  asks: ProbeAsk[];
  steps: ProbeStep[];
  stopped: string;
  totalMs: number;
  statements: string[];
  firstElements: string;
  firstSnapshot: string[];
  file: string | null;
  codegenFile: string | null;
}

export function blockedReason(entry: SnapshotEntry, goal: string, words: string[]): string | null {
  const name = entry.name.toLowerCase();
  const wanted = goal.toLowerCase();
  for (const word of words) {
    const w = word.toLowerCase();
    if (name.includes(w) && !wanted.includes(w)) return `"${entry.name}" looks destructive ("${word}") and the goal does not mention it`;
  }
  return null;
}

export function newElements(before: SnapshotEntry[], after: SnapshotEntry[], limit: number = 8): string[] {
  const key = (e: SnapshotEntry): string => `${e.role} "${e.label}"`;
  const known = new Set(before.filter(isUsable).map(key));
  const result: string[] = [];
  for (const entry of after.filter(isUsable)) {
    const k = key(entry);
    if (known.has(k) || result.includes(k)) continue;
    result.push(k);
    if (result.length >= limit) break;
  }
  return result;
}

const isList = (entry: SnapshotEntry): boolean => entry.role === 'combobox' || entry.role === 'listbox';

// A native select hides its options from the snapshot; read them from the page.
async function attachOptions(page: ProbePage, entries: SnapshotEntry[], limit: number): Promise<boolean> {
  let changed = false;
  for (const entry of entries.filter((e) => isList(e) && e.options === null).slice(0, limit)) {
    entry.options = await page.options(entry.ref as string);
    if (entry.options !== null) changed = true;
  }
  return changed;
}

const hashOf = (text: string): string => createHash('sha1').update(text).digest('hex').slice(0, 12);
const shortMessage = (e: unknown): string => String((e as Error).message ?? e).split('\n')[0].slice(0, 200);
const sameChoice = (a: ActionChoice, b: ActionChoice): boolean => a.action === b.action && a.ref === b.ref && a.value === b.value;

export async function authorProbe(opts: AuthorProbeOptions): Promise<ProbeResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, opts.demo);
  const author = config.ai.author;
  const role = author.role as 'narration' | 'implementer';
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);
  const execute = opts.execute === true;
  const vision: VisionMode = opts.vision ?? author.vision;
  const maxSteps = execute ? (opts.steps ?? author.maxSteps) : 1;
  const startOrigin = new URL(opts.url).origin;
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const out = opts.out === undefined ? path.join(root, '.build', 'author-probe.json') : opts.out;
  const screensDir = out === null ? null : path.join(path.dirname(out), 'author-probe');

  const open =
    opts.openPage ??
    (require('../author/browser') as typeof import('../author/browser')).openPlaywrightPage;
  const page = await open(opts.url, {
    width: config.video.width,
    height: config.video.height,
    headed: opts.headed === true,
    loadStorage: opts.loadStorage,
    settleMs: author.settleMs,
    imageQuality: author.imageQuality,
  });

  const asks: ProbeAsk[] = [];
  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const history: string[] = [];
  const recent: ActionChoice[] = [];
  let failures = 0;
  let executed = 0;
  let stopped = 'step limit';
  let firstElements = '';
  let firstSnapshot: string[] = [];
  const started = Date.now();

  try {
    let text = await page.snapshot();
    firstSnapshot = text.split('\n').slice(0, 60);
    const viewport = page.viewport();

    for (let ask = 1; ask <= maxSteps && executed < maxSteps; ask++) {
      let entries = parseSnapshot(text);
      const view = buildVocabulary(entries, viewport, `${opts.goal} ${history.slice(-3).join(' ')}`, author.maxElements);
      if (await attachOptions(page, view.entries, 8)) view.text = renderVocabularyText(view.entries, view.hidden);
      const lists = view.entries.filter(isList).map(describeElement);
      if (ask === 1) firstElements = view.text;
      let image: string | null = null;
      let imageFile: string | null = null;
      if (vision === 'screenshot') {
        image = await page.screenshot();
        if (screensDir !== null) {
          fs.mkdirSync(screensDir, { recursive: true });
          imageFile = path.join(screensDir, `ask-${String(ask).padStart(2, '0')}.jpg`);
          fs.writeFileSync(imageFile, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
        }
      }
      const t0 = Date.now();
      let decided;
      try {
        decided = await decideSteps(
          client,
          {
            goal: opts.goal,
            url: page.url(),
            title: await page.title(),
            product: product.join('\n'),
            history,
            entries,
            view,
            viewport,
            image,
            system: config.ai.prompt.authorSystem,
            user: config.ai.prompt.author,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
      } catch (e) {
        asks.push({
          n: ask, ms: Date.now() - t0, attempts: 0, promptTokens: 0, elements: '', image: imageFile,
          done: false, planned: [], note: shortMessage(e), lists, elementsText: view.text,
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      asks.push({
        n: ask, ms: Date.now() - t0, attempts: decided.attempts, promptTokens: decided.promptTokens,
        elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
        done: decided.done, planned: decided.steps, note: null, lists, elementsText: view.text,
      });
      if (decided.done) {
        stopped = 'done';
        break;
      }

      let stopRound = false;
      for (const step of decided.steps) {
        if (executed >= maxSteps) break;
        const base = { n: steps.length + 1, ask, action: step.action, target: step.target, value: step.value };
        const resolved = resolveTarget(entries, step.action, step.target, viewport);
        if (resolved === null) {
          steps.push({ ...base, description: `${step.action} "${step.target}"`, statement: null, approximate: false, outcome: 'unresolved', note: 'no element with that name on the page now', appeared: [] });
          history.push(`${steps.length}. ${step.action} "${step.target}" -> no such element on the page`);
          failures++;
          break;
        }
        if (isList(resolved.entry)) await attachOptions(page, [resolved.entry], 1);
        const problem = stepProblem(step.action, step.value, resolved.entry);
        const value =
          step.action === 'select' && resolved.entry.options !== null
            ? (matchOption(resolved.entry.options, step.value) ?? step.value)
            : step.value;
        const choice: ActionChoice = { action: step.action, ref: resolved.entry.ref as string, value };
        const description = describeChoice(choice, resolved.entry);
        const statement = statementFor(choice, entries);
        const stmt = { statement: statement?.text ?? null, approximate: statement?.approximate ?? false };
        const note = resolved.ambiguous ? 'several elements fit this name; the best one was used' : null;

        if (problem !== null) {
          steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: problem, appeared: [] });
          history.push(`${steps.length}. ${description} -> not done: ${problem}`);
          failures++;
          break;
        }
        const blocked = blockedReason(resolved.entry, opts.goal, author.blockWords);
        if (blocked !== null) {
          steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: blocked, appeared: [] });
          history.push(`${steps.length}. ${description} -> not done: ${blocked}`);
          failures++;
          break;
        }
        if (recent.slice(-4).filter((r) => sameChoice(r, choice)).length >= 2) {
          steps.push({ ...base, description, ...stmt, outcome: 'repeat', note: 'the same action was already done twice', appeared: [] });
          history.push(`${steps.length}. ${description} -> not done: it was already done twice, do something else`);
          failures++;
          break;
        }
        if (!execute) {
          steps.push({ ...base, description, ...stmt, outcome: 'planned', note, appeared: [] });
          continue;
        }
        recent.push(choice);
        executed++;
        try {
          await page.act(choice);
          await page.settle(author.settleMs);
        } catch (e) {
          steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e), appeared: [] });
          history.push(`${steps.length}. ${description} -> failed: ${shortMessage(e)}`);
          failures++;
          text = await page.snapshot();
          break;
        }
        const after = await page.snapshot();
        const changed = hashOf(after) !== hashOf(text);
        const afterEntries = parseSnapshot(after);
        const appeared = changed ? newElements(entries, afterEntries) : [];
        steps.push({ ...base, description, ...stmt, outcome: changed ? 'changed' : 'unchanged', note, appeared });
        if (statement !== null) statements.push(statement.text);
        history.push(
          `${steps.length}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}${appeared.length > 0 ? `; new elements: ${appeared.join(', ')}` : ''}`,
        );
        failures = 0;
        text = after;
        entries = afterEntries;
        if (new URL(page.url()).origin !== startOrigin) {
          stopped = 'the page left the site';
          stopRound = true;
          break;
        }
      }
      if (stopRound) break;
      if (!execute) {
        stopped = 'decision only (add --execute to run the steps and continue)';
        break;
      }
      if (failures >= 3) {
        stopped = 'too many blocked, failed or unresolved steps';
        break;
      }
    }
  } finally {
    await page.close();
  }

  const result: ProbeResult = {
    url: opts.url, goal: opts.goal, execute, role, model: settings.model, vision,
    asks, steps, stopped, totalMs: Date.now() - started, statements, firstElements, firstSnapshot, file: null, codegenFile: null,
  };
  if (opts.codegen !== undefined && statements.length > 0) {
    fs.mkdirSync(path.dirname(opts.codegen), { recursive: true });
    fs.writeFileSync(opts.codegen, codegenText(opts.url, statements));
    result.codegenFile = opts.codegen;
  }
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function codegenText(url: string, statements: string[]): string {
  return [
    "import { test, expect } from '@playwright/test';",
    '',
    "test('test', async ({ page }) => {",
    `  await page.goto(${JSON.stringify(url)});`,
    ...statements.map((s) => `  ${s}`),
    '});',
    '',
  ].join('\n');
}

export function formatProbe(result: ProbeResult): string {
  const lines: string[] = [`goal: ${result.goal}`, `model: ${result.model} (ai.${result.role}), vision: ${result.vision}`, ''];
  for (const a of result.asks) {
    if (a.note !== null) {
      lines.push(`ask ${a.n}  failed: ${a.note}`);
      continue;
    }
    lines.push(
      `ask ${a.n}  ${a.done ? 'done' : `${a.planned.length} step${a.planned.length === 1 ? '' : 's'}`}  attempts ${a.attempts}  ${(a.ms / 1000).toFixed(1)} s  prompt ${a.promptTokens} tokens  elements shown/visible/total ${a.elements}`,
    );
    for (const list of a.lists) lines.push(`  list: ${list}`);
    if (a.image !== null) lines.push(`  screenshot: ${path.relative(process.cwd(), a.image)}`);
    for (const s of result.steps.filter((x) => x.ask === a.n)) {
      lines.push(`  step ${s.n}  ${s.description}  ${s.outcome}`);
      if (s.statement !== null) lines.push(`      ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
      if (s.note !== null) lines.push(`      note: ${s.note}`);
      if (s.appeared.length > 0) lines.push(`      new: ${s.appeared.join(', ')}`);
    }
  }
  lines.push('', `stopped: ${result.stopped} after ${result.asks.length} ask${result.asks.length === 1 ? '' : 's'} and ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.codegenFile !== null) {
    lines.push('', `codegen file: ${path.relative(process.cwd(), result.codegenFile)} (insert it into a demo spec with: pdg stitch <demo>)`);
  }
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/author-probe.test.ts

**Context:** The select test also checks `lists`, `elementsText` and the printed `list:` line. This replaces the whole file.
**Target File:** `tests/author-probe.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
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
  closed = false;
  private index = 0;
  private attempts = 0;
  constructor(
    private snapshots: string[],
    private opts: { urls?: string[]; failActs?: number[]; options?: Record<string, string[]> } = {},
  ) {}
  async options(ref: string): Promise<string[] | null> {
    return this.opts.options?.[ref] ?? null;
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
});
```

**Verify:** `npx vitest run tests/author-probe.test.ts` → `15 passed`; `npm run check` → all pass, totals unchanged (101 test files, 557 tests).

---

## Review gate (human)

1. Run the date-range goal again with the big model (thinking off):
```
node bin/pdg.js author-probe $U --goal "set the date range to September 2026 and turn on compare previous" --demo gsc-demo --execute --steps 14 --headed --codegen
```
2. In the printed output, after `Custom Range...` was clicked, look for the `list:` lines of the next question. Send them to me together with the whole output.
   - With options (`[options: ...]`): the model has to choose one of them; tell me whether the run now gets further.
   - Without options: the two selects are not native `<select>` elements; send me the `elementsText` of that ask from `.build/author-probe.json` (the 40 lines around the date picker) and I will handle custom dropdowns.
