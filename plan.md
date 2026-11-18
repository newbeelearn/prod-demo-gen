# prd-demo-gen — AI-12 (`pdg author`: goals in, a stitched spec with scenes out)

**Your last run:** the big model (thinking off) completed the date-range goal, the one that had failed for three plans in a row: the two selects now show their options (`[options: Jan | Feb | ... | Dec]` and `[options: 2018 | ... | 2029]`), the model chose `Sep` and `2026`, then `1`, `Apply`, opened the range menu again and checked `Compare previous`, and answered `done` after 8 questions and 118 s. The probe is good enough to build the real command on top of it. Two things in that run to know:
- **"Done" is the model's opinion.** The range it set is `2026-09-01 → 2026-09-01` (only day 1 was clicked); a person would click `1` and `30`. The tool cannot check this. A goal that says what the end state should be ("... from September 1 to September 30") helps, and the result has to be looked at before the video is made.
- **Repeated work:** the two selects were done twice (the first round's second select changed nothing because 2026 was already selected, so the model repeated the pair). Steps that changed nothing are now **left out of the recorded steps** (they appear as comments in the recorded file and in the probe output), so the stitched spec has each action once.

**What this plan adds: `pdg author <demo>`**
```
pdg author gsc-new --url http://localhost:8000/tools/gsc-insight/app/index.html \
  --goal "set the date range to September 2026 and turn on compare previous" \
  --goal "filter the pages by the word tool" \
  --goal "open the Countries filter and search for united"
```
- The goals run **one after the other in one browser session** (the page keeps its state from goal to goal). `--goal` can be repeated, or `--goals-file goals.txt` has one goal per line (empty lines and lines that start with `#` are ignored).
- **Each goal becomes a scene:** in the recorded steps it is a marker `await demo.scene('<id>', null, { ai: '<the goal>' });` followed by the statements of that goal. The id is made from the first six words of the goal (kebab-case, unique, also against the scenes that are already in the spec). The goal is the hint for `pdg narrate`, so the next command writes the narrations.
- The recording is written to `.build/<demo>/codegen.ts` and **stitched into the spec** exactly like `pdg codegen` does it: a missing demo is created as a bare demo (`--url` needed), a spec without real statements gets the steps appended, a spec that has statements asks in the terminal where to put them, or you give `--append`, `--after <scene>` or `--replace <scene>`; the old spec is saved to `.build/<demo>/spec.before-stitch.ts`; `--dry-run` records but does not change the spec.
- **It stops at the first goal that is not reached** (the page is then in an unknown state, so later goals are not run). What that goal did before it failed is kept, with a comment line `// goal not reached (...)` in the recorded file, and the output lists the goals that were not run.
- `--narrate` runs `pdg narrate <demo>` afterwards (it fills the scenes that have a hint and no narration, so only the new ones).
- Details of every question and step go to `.build/<demo>/author.json`; with `--vision screenshot` the pictures go to `.build/<demo>/author/goal-NN-ask-NN.jpg`.
- Settings are the ones of the probe (`ai.author.*`, `ai.prompt.authorSystem`, `ai.prompt.author`, the model of `ai.author.role`); `--steps` is the limit per goal.

The full path is now: `pdg author <demo> --url ... --goal ...` → `pdg narrate <demo>` → `pdg run <demo>`.

**How it is built:** the loop of the probe moves into `src/author/run.ts` (`runGoal`, one goal on an open page); `author-probe` and `author` both use it.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Playwright 1.64.1 is already installed.

Prompts must be run in order.

---

## Prompt 1: src/author/run.ts

**Context:** The goal runner: the loop of the probe for one goal on a page that is already open (`runGoal`), with the types of the questions and steps. A step that changed nothing is collected in `noEffect` instead of `statements`. New file.
**Target File:** `src/author/run.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LlmClient } from '../ai/llm';
import type { ProbePage } from './page';
import { matchOption, resolveTarget } from './resolve';
import { parseSnapshot, type SnapshotEntry } from './snapshot';
import { describeChoice, statementFor, type ActionChoice } from './statement';
import { decideSteps, stepProblem, type PlannedStep } from './steps';
import { buildVocabulary, describeElement, isUsable, renderVocabularyText } from './vocabulary';

export type VisionMode = 'off' | 'screenshot';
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
  listSnapshot: string[];
  elementsText: string;
}

export interface RunContext {
  page: ProbePage;
  client: LlmClient;
  retries: number;
  settingsPath: string;
  execute: boolean;
  vision: VisionMode;
  maxSteps: number;
  startOrigin: string;
  product: string;
  maxElements: number;
  settleMs: number;
  blockWords: string[];
  system: string[];
  user: string[];
  screensDir: string | null;
  screenPrefix: string;
}

export interface GoalRun {
  goal: string;
  asks: ProbeAsk[];
  steps: ProbeStep[];
  statements: string[];
  noEffect: string[];
  stopped: string;
  firstElements: string;
  firstSnapshot: string[];
  text: string;
  totalMs: number;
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
    const read = await page.options(entry.ref as string);
    entry.options = read.labels;
    entry.optionsInfo = read.info;
    if (read.labels !== null) changed = true;
  }
  return changed;
}

const hashOf = (text: string): string => createHash('sha1').update(text).digest('hex').slice(0, 12);
export const shortMessage = (e: unknown): string => String((e as Error).message ?? e).split('\n')[0].slice(0, 200);
const sameChoice = (a: ActionChoice, b: ActionChoice): boolean => a.action === b.action && a.ref === b.ref && a.value === b.value;

// One goal on a page that is already open; the page keeps its state, so goals can follow each other.
export async function runGoal(ctx: RunContext, goal: string, startText: string): Promise<GoalRun> {
  const { page } = ctx;
  const asks: ProbeAsk[] = [];
  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const noEffect: string[] = [];
  const history: string[] = [];
  const recent: ActionChoice[] = [];
  let failures = 0;
  let executed = 0;
  let stopped = 'step limit';
  let firstElements = '';
  const started = Date.now();
  let text = startText;
  const firstSnapshot = text.split('\n').slice(0, 60);
  const viewport = page.viewport();

  for (let ask = 1; ask <= ctx.maxSteps && executed < ctx.maxSteps; ask++) {
    let entries = parseSnapshot(text);
    const view = buildVocabulary(entries, viewport, `${goal} ${history.slice(-3).join(' ')}`, ctx.maxElements);
    if (await attachOptions(page, view.entries, 8)) view.text = renderVocabularyText(view.entries, view.hidden);
    const listEntries = view.entries.filter(isList);
    const lists = listEntries.map(
      (e) => describeElement(e) + (e.options === null && e.optionsInfo !== null ? `   [options not read: ${e.optionsInfo}]` : ''),
    );
    const rawLines = text.split('\n');
    const listSnapshot = listEntries.slice(0, 2).flatMap((e) => rawLines.slice(e.line, e.line + 8));
    if (ask === 1) firstElements = view.text;
    let image: string | null = null;
    let imageFile: string | null = null;
    if (ctx.vision === 'screenshot') {
      image = await page.screenshot();
      if (ctx.screensDir !== null) {
        fs.mkdirSync(ctx.screensDir, { recursive: true });
        imageFile = path.join(ctx.screensDir, `${ctx.screenPrefix}ask-${String(ask).padStart(2, '0')}.jpg`);
        fs.writeFileSync(imageFile, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
      }
    }
    const t0 = Date.now();
    let decided;
    try {
      decided = await decideSteps(
        ctx.client,
        {
          goal,
          url: page.url(),
          title: await page.title(),
          product: ctx.product,
          history,
          entries,
          view,
          viewport,
          image,
          system: ctx.system,
          user: ctx.user,
        },
        { retries: ctx.retries, settingsPath: ctx.settingsPath },
      );
    } catch (e) {
      asks.push({
        n: ask, ms: Date.now() - t0, attempts: 0, promptTokens: 0, elements: '', image: imageFile,
        done: false, planned: [], note: shortMessage(e), lists, listSnapshot, elementsText: view.text,
      });
      stopped = 'the model gave no valid answer';
      break;
    }
    asks.push({
      n: ask, ms: Date.now() - t0, attempts: decided.attempts, promptTokens: decided.promptTokens,
      elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
      done: decided.done, planned: decided.steps, note: null, lists, listSnapshot, elementsText: view.text,
    });
    if (decided.done) {
      stopped = 'done';
      break;
    }

    let stopRound = false;
    for (const step of decided.steps) {
      if (executed >= ctx.maxSteps) break;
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
      const blocked = blockedReason(resolved.entry, goal, ctx.blockWords);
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
      if (!ctx.execute) {
        steps.push({ ...base, description, ...stmt, outcome: 'planned', note, appeared: [] });
        continue;
      }
      recent.push(choice);
      executed++;
      try {
        await page.act(choice);
        await page.settle(ctx.settleMs);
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
      if (statement !== null) (changed ? statements : noEffect).push(statement.text);
      history.push(
        `${steps.length}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}${appeared.length > 0 ? `; new elements: ${appeared.join(', ')}` : ''}`,
      );
      failures = 0;
      text = after;
      entries = afterEntries;
      if (new URL(page.url()).origin !== ctx.startOrigin) {
        stopped = 'the page left the site';
        stopRound = true;
        break;
      }
    }
    if (stopRound) break;
    if (!ctx.execute) {
      stopped = 'decision only (add --execute to run the steps and continue)';
      break;
    }
    if (failures >= 3) {
      stopped = 'too many blocked, failed or unresolved steps';
      break;
    }
  }
  return { goal, asks, steps, statements, noEffect, stopped, firstElements, firstSnapshot, text, totalMs: Date.now() - started };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other files of this plan that are written by later prompts; the final check is after Prompt 6.

---

## Prompt 2: src/stages/author-probe.ts

**Context:** The probe now opens the page, calls `runGoal` once, and writes the result; the output and the codegen file show statements without a visible effect as comments. This replaces the whole file.
**Target File:** `src/stages/author-probe.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { OpenPageOptions, ProbePage } from '../author/page';
import {
  blockedReason,
  newElements,
  runGoal,
  type ProbeAsk,
  type ProbeStep,
  type StepOutcome,
  type VisionMode,
} from '../author/run';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export { blockedReason, newElements };
export type { ProbeAsk, ProbeStep, StepOutcome, VisionMode };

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
  noEffect: string[];
  firstElements: string;
  firstSnapshot: string[];
  file: string | null;
  codegenFile: string | null;
}

export async function authorProbe(opts: AuthorProbeOptions): Promise<ProbeResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, opts.demo);
  const author = config.ai.author;
  const role = author.role as 'narration' | 'implementer';
  const settings = config.ai[role];
  const execute = opts.execute === true;
  const vision: VisionMode = opts.vision ?? author.vision;
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const out = opts.out === undefined ? path.join(root, '.build', 'author-probe.json') : opts.out;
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

  let run;
  try {
    run = await runGoal(
      {
        page,
        client: opts.client ?? new OpenAiChatClient(settings),
        retries: settings.retries,
        settingsPath: `ai.${role}`,
        execute,
        vision,
        maxSteps: execute ? (opts.steps ?? author.maxSteps) : 1,
        startOrigin: new URL(opts.url).origin,
        product: product.join('\n'),
        maxElements: author.maxElements,
        settleMs: author.settleMs,
        blockWords: author.blockWords,
        system: config.ai.prompt.authorSystem,
        user: config.ai.prompt.author,
        screensDir: out === null ? null : path.join(path.dirname(out), 'author-probe'),
        screenPrefix: '',
      },
      opts.goal,
      await page.snapshot(),
    );
  } finally {
    await page.close();
  }

  const result: ProbeResult = {
    url: opts.url, goal: opts.goal, execute, role, model: settings.model, vision,
    asks: run.asks, steps: run.steps, stopped: run.stopped, totalMs: run.totalMs,
    statements: run.statements, noEffect: run.noEffect,
    firstElements: run.firstElements, firstSnapshot: run.firstSnapshot, file: null, codegenFile: null,
  };
  if (opts.codegen !== undefined && run.statements.length > 0) {
    fs.mkdirSync(path.dirname(opts.codegen), { recursive: true });
    fs.writeFileSync(opts.codegen, codegenText(opts.url, run.statements, run.noEffect));
    result.codegenFile = opts.codegen;
  }
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function codegenText(url: string, statements: string[], skipped: string[] = []): string {
  return [
    "import { test, expect } from '@playwright/test';",
    '',
    "test('test', async ({ page }) => {",
    `  await page.goto(${JSON.stringify(url)});`,
    ...statements.map((s) => `  ${s}`),
    ...skipped.map((s) => `  // no visible effect, left out: ${s}`),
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
  if (result.noEffect.length > 0) lines.push('', 'statements without a visible effect (left out of the codegen file):', ...result.noEffect.map((s) => `  ${s}`));
  if (result.codegenFile !== null) {
    lines.push('', `codegen file: ${path.relative(process.cwd(), result.codegenFile)} (insert it into a demo spec with: pdg stitch <demo>)`);
  }
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other files of this plan that are written by later prompts; the final check is after Prompt 6.

---

## Prompt 3: src/stages/codegen.ts

**Context:** `startUrlOf` (the first `page.goto` URL of a spec) is also needed by `pdg author`. One edit.
**Target File:** `src/stages/codegen.ts` (edit)

**Change 1:**
Identifier: the line `function startUrlOf(spec: string): string | null {`
Instruction: replace it with:
```ts
export function startUrlOf(spec: string): string | null {
```

**Verify:** `npx tsc --noEmit` → may still report errors in files of this plan that are written by later prompts; the final check is after Prompt 6.

---

## Prompt 4: src/stages/author.ts

**Context:** `authorDemo`: creates a bare demo when needed, opens the page once, runs the goals one after the other with `runGoal`, stops at the first goal that is not reached, writes `.build/<demo>/author.json` and `.build/<demo>/codegen.ts` (a scene marker with the goal as hint, then the statements, then comments for steps without effect and for a goal that was not reached) and stitches it with `stitchDemo`. Also `sceneIdFor`, `readGoals` and `formatAuthor`. New file.
**Target File:** `src/stages/author.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { markerStatement } from '../ast/edits';
import { outlineSpec } from '../ast/outline';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { runGoal, shortMessage, type GoalRun, type VisionMode } from '../author/run';
import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import { specFile } from '../project';
import { scaffoldBareDemo } from '../scaffold';
import { SCENE_ID_PATTERN, type Config } from '../schemas/index';
import { startUrlOf } from './codegen';
import { formatStitch, recordedFileOf, stitchDemo, type StitchOptions, type StitchStageResult } from './stitch';

export interface AuthorOptions {
  goals: string[];
  url?: string;
  root?: string;
  config?: Config;
  steps?: number;
  headed?: boolean;
  loadStorage?: string;
  vision?: VisionMode;
  mode?: StitchOptions['mode'];
  dryRun?: boolean;
  interactive?: boolean;
  choose?: StitchOptions['choose'];
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export interface GoalSummary {
  goal: string;
  id: string;
  stopped: string;
  asks: number;
  steps: number;
  statements: number;
  ms: number;
}

export interface AuthorResult {
  demo: string;
  created: boolean;
  url: string;
  goals: GoalSummary[];
  notRun: string[];
  recordedFile: string | null;
  detailsFile: string;
  stitched: StitchStageResult | null;
}

export function readGoals(file: string): string[] {
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

export function sceneIdFor(goal: string, used: Set<string>, n: number): string {
  let base = (goal.toLowerCase().match(/[a-z0-9]+/g) ?? []).slice(0, 6).join('-').slice(0, 40).replace(/-+$/, '');
  if (base === '' || !SCENE_ID_PATTERN.test(base)) base = `scene-${n}`;
  let id = base;
  for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
  used.add(id);
  return id;
}

export function authorCodegenText(url: string, runs: { id: string; run: GoalRun }[]): string {
  const body: string[] = [];
  for (const { id, run } of runs) {
    body.push(`  ${markerStatement({ insertBefore: 0, id, ai: run.goal })}`);
    for (const statement of run.statements) body.push(`  ${statement}`);
    for (const statement of run.noEffect) body.push(`  // no visible effect, left out: ${statement}`);
    if (run.stopped !== 'done') body.push(`  // goal not reached (${run.stopped}): ${run.goal}`);
  }
  return [
    "import { test, expect } from '@playwright/test';",
    '',
    "test('test', async ({ page }) => {",
    `  await page.goto(${JSON.stringify(url)});`,
    ...body,
    '});',
    '',
  ].join('\n');
}

export async function authorDemo(demo: string, opts: AuthorOptions): Promise<AuthorResult> {
  if (opts.goals.length === 0) throw new Error('give at least one goal (--goal "..." or --goals-file <file>)');
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
  let created = false;
  if (!fs.existsSync(spec)) {
    if (opts.url === undefined) throw new Error(`demos/${demo} does not exist; give --url <start url> to create it`);
    scaffoldBareDemo(demo, opts.url, root);
    created = true;
  }
  const config = opts.config ?? loadConfig(root, demo);
  const url = opts.url ?? startUrlOf(spec);
  if (url === null) throw new Error('no start URL: give --url <url> (the spec has no page.goto with a plain URL)');

  const author = config.ai.author;
  const role = author.role as 'narration' | 'implementer';
  const settings = config.ai[role];
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const used = new Set(outlineSpec(spec).items.map((item) => item.markerId).filter((id): id is string => id !== null));
  const dir = buildDir(demo, root);
  const open =
    opts.openPage ??
    (require('../author/browser') as typeof import('../author/browser')).openPlaywrightPage;
  const page = await open(url, {
    width: config.video.width,
    height: config.video.height,
    headed: opts.headed === true,
    loadStorage: opts.loadStorage,
    settleMs: author.settleMs,
    imageQuality: author.imageQuality,
  });

  const client = opts.client ?? new OpenAiChatClient(settings);
  const runs: { id: string; run: GoalRun }[] = [];
  let failed = false;
  try {
    let text = await page.snapshot();
    for (let i = 0; i < opts.goals.length; i++) {
      const goal = opts.goals[i];
      const run = await runGoal(
        {
          page,
          client,
          retries: settings.retries,
          settingsPath: `ai.${role}`,
          execute: true,
          vision: opts.vision ?? author.vision,
          maxSteps: opts.steps ?? author.maxSteps,
          startOrigin: new URL(url).origin,
          product: product.join('\n'),
          maxElements: author.maxElements,
          settleMs: author.settleMs,
          blockWords: author.blockWords,
          system: config.ai.prompt.authorSystem,
          user: config.ai.prompt.author,
          screensDir: path.join(dir, 'author'),
          screenPrefix: `goal-${String(i + 1).padStart(2, '0')}-`,
        },
        goal,
        text,
      );
      runs.push({ id: sceneIdFor(goal, used, i + 1), run });
      text = run.text;
      if (run.stopped !== 'done') {
        failed = true;
        break;
      }
    }
  } catch (e) {
    throw new Error(`author stopped: ${shortMessage(e)}`);
  } finally {
    await page.close();
  }

  const goals: GoalSummary[] = runs.map(({ id, run }) => ({
    goal: run.goal,
    id,
    stopped: run.stopped,
    asks: run.asks.length,
    steps: run.steps.length,
    statements: run.statements.length,
    ms: run.totalMs,
  }));
  const notRun = failed ? opts.goals.slice(runs.length) : [];

  fs.mkdirSync(dir, { recursive: true });
  const detailsFile = path.join(dir, 'author.json');
  fs.writeFileSync(detailsFile, JSON.stringify({ url, goals, notRun, runs: runs.map((r) => r.run) }, null, 2) + '\n');

  const total = runs.reduce((n, r) => n + r.run.statements.length, 0);
  let recordedFile: string | null = null;
  let stitched: StitchStageResult | null = null;
  if (total > 0) {
    recordedFile = recordedFileOf(demo, root);
    fs.writeFileSync(recordedFile, authorCodegenText(url, runs));
    stitched = await stitchDemo(demo, {
      root,
      file: recordedFile,
      mode: opts.mode,
      dryRun: opts.dryRun,
      interactive: opts.interactive,
      choose: opts.choose,
    });
  }
  return { demo, created, url, goals, notRun, recordedFile, detailsFile, stitched };
}

export function formatAuthor(result: AuthorResult): string {
  const lines: string[] = [];
  if (result.created) lines.push(`created demos/${result.demo}/ (bare spec)`);
  result.goals.forEach((g, i) => {
    const ok = g.stopped === 'done';
    lines.push(
      `goal ${i + 1} "${g.goal}" -> scene ${g.id}: ${ok ? 'done' : `NOT reached (${g.stopped})`}, ${g.asks} question${g.asks === 1 ? '' : 's'}, ${g.statements} statement${g.statements === 1 ? '' : 's'}, ${(g.ms / 1000).toFixed(1)} s`,
    );
  });
  for (const goal of result.notRun) lines.push(`not run (an earlier goal was not reached): "${goal}"`);
  if (result.stitched === null) {
    lines.push('no statements were recorded; the spec was not changed');
  } else {
    lines.push(formatStitch(result.stitched));
  }
  lines.push(`details: ${path.relative(process.cwd(), result.detailsFile)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other files of this plan that are written by later prompts; the final check is after Prompt 6.

---

## Prompt 5: tests/author-probe.test.ts

**Context:** Tests for the probe (one more test, for statements without a visible effect). This replaces the whole file.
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
```

**Verify:** `npx vitest run tests/author-probe.test.ts` → `18 passed`.

---

## Prompt 6: tests/author.test.ts

**Context:** Tests for `pdg author` with a fake page, a scripted model and the real stitching: two goals in one session, steps without effect, a goal that is not reached (with and without earlier statements), an existing spec (flags, terminal, unique ids), `--dry-run`, missing goal or URL, scene ids, the goals file and the wording. New file.
**Target File:** `tests/author.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { ProbePage } from '../src/author/page';
import type { ActionChoice } from '../src/author/statement';
import { buildDir } from '../src/io';
import { specFile } from '../src/project';
import { bareSpecTemplate } from '../src/scaffold';
import { resolveConfig } from '../src/schemas/index';
import { authorDemo, formatAuthor, readGoals, sceneIdFor } from '../src/stages/author';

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
  constructor(private snapshots: string[]) {}
  url(): string {
    return 'http://app.test/';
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
  async options(): Promise<{ labels: string[] | null; info: string }> {
    return { labels: null, info: 'unknown' };
  }
  async act(choice: ActionChoice): Promise<void> {
    this.acts.push(choice);
    this.index++;
  }
  async settle(): Promise<void> {}
  async close(): Promise<void> {
    this.closed = true;
  }
}

const S0 = ['- button "Last 30 Days" [ref=e1] [cursor=pointer]', '- textbox "Search Pages..." [ref=e2]'].join('\n');
const S1 = `${S0}\n- button "Apply" [ref=e3] [cursor=pointer]`;
const S2 = `${S1}\n- text: filtered`;

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data', author: { settleMs: 0 } } });
const step = (action: string, target: string, value = '') => ({ action, target, value });
const answer = (steps: unknown[], done = false) => ({ done, steps });
const DONE = answer([], true);
const GOAL1 = 'open the date menu';
const GOAL2 = 'filter the pages by the word tool';

function makeRoot(spec?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-author-'));
  if (spec !== undefined) {
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec);
  }
  return root;
}

const specOf = (root: string): string => fs.readFileSync(specFile('demo-a', root), 'utf8');
const base = (page: FakePage, client: LlmClient, extra: Record<string, unknown> = {}) => ({
  config,
  client,
  openPage: async () => page,
  ...extra,
});

describe('authorDemo', () => {
  it('runs the goals one after the other on one page, writes one scene per goal and stitches them into a new bare demo', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days')]),
      DONE,
      answer([step('fill', 'Search Pages', 'tool')]),
      DONE,
    ]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1, GOAL2], ...base(page, client) });
    expect(result.created).toBe(true);
    expect(result.goals.map((g) => [g.id, g.stopped, g.statements])).toEqual([
      ['open-the-date-menu', 'done', 1],
      ['filter-the-pages-by-the-word', 'done', 1],
    ]);
    expect(page.closed).toBe(true);
    const spec = specOf(root).split('\n');
    const lines = [
      "  await demo.scene('open-the-date-menu', null, { ai: 'open the date menu' });",
      "  await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "  await demo.scene('filter-the-pages-by-the-word', null, { ai: 'filter the pages by the word tool' });",
      "  await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
      '  await demo.end();',
    ];
    const positions = lines.map((l) => spec.indexOf(l));
    expect(positions.every((p) => p > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(specOf(root).match(/page\.goto/g)).toHaveLength(1);
    expect(fs.existsSync(path.join(buildDir('demo-a', root), 'author.json'))).toBe(true);
    expect(result.stitched).toMatchObject({ inserted: 4, cancelled: false });
  });

  it('keeps steps without a visible effect out of the spec, but shows them in the recorded file', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Apply')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(page, client) });
    const recorded = fs.readFileSync(result.recordedFile as string, 'utf8');
    expect(recorded).toContain("  // no visible effect, left out: await page.getByRole('button', { name: 'Apply' }).click();");
    expect(specOf(root)).not.toContain("name: 'Apply'");
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
  });

  it('stops at the first goal that is not reached, does not run the later goals and says so', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1]);
    const bad = answer([step('click', 'Nothing here')]);
    const client = new ScriptedClient([bad, bad, bad]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1, GOAL2], ...base(page, client) });
    expect(result.goals).toHaveLength(1);
    expect(result.goals[0].stopped).toBe('the model gave no valid answer');
    expect(result.notRun).toEqual([GOAL2]);
    expect(result.stitched).toBeNull();
    expect(specOf(root)).toBe(bareSpecTemplate('demo-a', 'http://app.test/'));
    const text = formatAuthor(result);
    expect(text).toContain('NOT reached (the model gave no valid answer)');
    expect(text).toContain(`not run (an earlier goal was not reached): "${GOAL2}"`);
    expect(text).toContain('no statements were recorded; the spec was not changed');
  });

  it('keeps what a goal did before it failed, with a comment in the recorded file', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1]);
    const bad = answer([step('click', 'Nothing here')]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), bad, bad, bad]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1, GOAL2], ...base(page, client) });
    expect(result.goals[0]).toMatchObject({ stopped: 'the model gave no valid answer', statements: 1 });
    expect(fs.readFileSync(result.recordedFile as string, 'utf8')).toContain(
      '// goal not reached (the model gave no valid answer): open the date menu',
    );
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
    expect(formatAuthor(result)).toContain('goal 1 "open the date menu" -> scene open-the-date-menu: NOT reached');
  });

  it('into a spec that already has statements it needs a flag or a terminal, and scene ids stay unique', async () => {
    const existing = [
      "import { test, expect } from '../../src/demo-fixture';",
      '',
      "test('t', async ({ page, demo }) => {",
      '  await page.goto("http://app.test/");',
      "  await demo.scene('open-the-date-menu', 'Old.');",
      "  await page.getByRole('button', { name: 'Old' }).click();",
      '  await demo.end();',
      '});',
      '',
    ].join('\n');
    const root = makeRoot(existing);
    const client1 = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    await expect(
      authorDemo('demo-a', { root, goals: [GOAL1], interactive: false, ...base(new FakePage([S0, S1]), client1) }),
    ).rejects.toThrow('--append, --after <scene> or --replace <scene>');
    expect(specOf(root)).toBe(existing);

    const client2 = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', {
      root,
      goals: [GOAL1],
      mode: { kind: 'append' },
      ...base(new FakePage([S0, S1]), client2),
    });
    expect(result.created).toBe(false);
    expect(result.goals[0].id).toBe('open-the-date-menu-2');
    expect(specOf(root)).toContain("  await demo.scene('open-the-date-menu-2', null, { ai: 'open the date menu' });");
  });

  it('--dry-run records the file but does not change the spec', async () => {
    const root = makeRoot();
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], dryRun: true, ...base(new FakePage([S0, S1]), client) });
    expect(result.stitched?.dryRun).toBe(true);
    expect(fs.existsSync(result.recordedFile as string)).toBe(true);
    expect(specOf(root)).toBe(bareSpecTemplate('demo-a', 'http://app.test/'));
  });

  it('needs a goal, and a start URL for a demo that does not exist; the browser is not opened before', async () => {
    let opened = 0;
    const openPage = async () => {
      opened++;
      return new FakePage([S0]);
    };
    await expect(authorDemo('demo-a', { root: makeRoot(), url: 'http://app.test/', goals: [], config, openPage })).rejects.toThrow(
      'give at least one goal',
    );
    await expect(authorDemo('demo-a', { root: makeRoot(), goals: [GOAL1], config, openPage })).rejects.toThrow('--url');
    expect(opened).toBe(0);
  });
});

describe('sceneIdFor', () => {
  it('makes a kebab-case id from the first words, unique, with a fallback', () => {
    const used = new Set<string>();
    expect(sceneIdFor('Set the date range to September 2026 and turn on compare previous', used, 1)).toBe('set-the-date-range-to-september');
    expect(sceneIdFor('Set the date range to September 2026', used, 2)).toBe('set-the-date-range-to-september-2');
    expect(sceneIdFor('???', used, 3)).toBe('scene-3');
    expect(sceneIdFor('a'.repeat(60), used, 4)).toBe('a'.repeat(40));
  });
});

describe('formatAuthor', () => {
  it('words the goals and the stitch result', async () => {
    const root = makeRoot();
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(new FakePage([S0, S1]), client) });
    const text = formatAuthor(result);
    expect(text).toContain('created demos/demo-a/ (bare spec)');
    expect(text).toContain('goal 1 "open the date menu" -> scene open-the-date-menu: done, 2 questions, 1 statement');
    expect(text).toContain('inserted 2 statements before demo.end()');
    expect(text).toContain('details: ');
  });
});

describe('readGoals', () => {
  it('reads one goal per line and ignores empty lines and comments', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-goals-')), 'goals.txt');
    fs.writeFileSync(file, '# the tour\nopen the date menu\n\n  filter the pages by the word tool  \r\n# last\n');
    expect(readGoals(file)).toEqual(['open the date menu', 'filter the pages by the word tool']);
  });
});
```

**Verify:** `npx vitest run tests/author.test.ts` → `10 passed`; `npm run check` → all pass (102 test files, 571 tests: 560 + 11).

---

## Prompt 7: src/cli.ts

**Context:** The `author` command. Two edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { authorProbe, formatProbe } from './stages/author-probe';`
Instruction: add this line directly after it.
```ts
import { authorDemo, formatAuthor, readGoals } from './stages/author';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('author <demo>')
  .description('let the model operate the page for one or more goals, record the steps and stitch them into the demo spec (one scene per goal)')
  .option('--url <url>', 'start URL (creates a bare demo when the demo does not exist yet)')
  .option(
    '--goal <text>',
    'a goal in plain words (repeatable; each goal becomes a scene)',
    (value: string, previous: string[]) => previous.concat([value]),
    [] as string[],
  )
  .option('--goals-file <file>', 'a text file with one goal per line (empty lines and lines starting with # are ignored)')
  .option('--steps <n>', 'most steps per goal (default: ai.author.maxSteps)')
  .option('--vision <mode>', 'give the model a screenshot of the page: off or screenshot; default: ai.author.vision')
  .option('--headed', 'show the browser')
  .option('--load-storage <file>', 'start logged in with a storage state file')
  .option('--append', 'insert before demo.end()')
  .option('--after <scene>', 'insert at the end of that scene')
  .option('--replace <scene>', 'replace the statements of that scene')
  .option('--dry-run', 'record the steps but do not change the spec')
  .option('--narrate', 'run pdg narrate afterwards (writes narrations for the new scenes)')
  .action(
    async (
      demo: string,
      options: {
        url?: string;
        goal: string[];
        goalsFile?: string;
        steps?: string;
        vision?: string;
        headed?: boolean;
        loadStorage?: string;
        append?: boolean;
        after?: string;
        replace?: string;
        dryRun?: boolean;
        narrate?: boolean;
      },
    ) => {
      const goals = [...options.goal, ...(options.goalsFile !== undefined ? readGoals(options.goalsFile) : [])];
      const steps = options.steps === undefined ? undefined : Number.parseInt(options.steps, 10);
      if (steps !== undefined && !(steps >= 1)) throw new Error('--steps must be a positive number');
      if (options.vision !== undefined && !['off', 'screenshot'].includes(options.vision)) {
        throw new Error('--vision must be off or screenshot');
      }
      const result = await authorDemo(demo, {
        goals,
        url: options.url,
        steps,
        vision: options.vision as 'off' | 'screenshot' | undefined,
        headed: options.headed,
        loadStorage: options.loadStorage,
        mode: stitchModeFromFlags(options),
        dryRun: options.dryRun,
      });
      console.log(formatAuthor(result));
      if (options.narrate === true && result.stitched !== null && !result.stitched.dryRun && !result.stitched.cancelled) {
        console.log(formatNarrate(await narrateDemo(demo, {})));
      }
    },
  );
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js author --help
```
Expected: `tsc` no output; the help lists `--url`, `--goal`, `--goals-file`, `--steps`, `--vision`, `--append`, `--after`, `--replace`, `--dry-run` and `--narrate`.

---

## Prompt 8: docs/ai.md

**Context:** Document `pdg author`. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the line `## pdg author-probe (experiment)`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
````markdown
## pdg author

```
node bin/pdg.js author <demo> --url <url> --goal "set the date range to September 2026" --goal "filter the pages by the word tool"
node bin/pdg.js author <demo> --goals-file goals.txt --narrate
```

The model operates the page for each goal (the same engine as `pdg author-probe`, see below), the goals run one after the other in one browser session, and every goal becomes a scene: `await demo.scene('<id>', null, { ai: '<the goal>' });` followed by the statements that had an effect. The recording is written to `.build/<demo>/codegen.ts` and stitched into the spec like `pdg codegen` does (a missing demo is created as a bare demo and needs `--url`; for a spec that already has statements give `--append`, `--after <scene>` or `--replace <scene>`, or the terminal asks; `--dry-run` records without changing the spec; the old spec is saved to `.build/<demo>/spec.before-stitch.ts`). The first goal that is not reached stops the run (the page is then in an unknown state); what it did before is kept, with a comment `// goal not reached (...)` in the recorded file. Steps that changed nothing are left out of the spec and shown as comments in the recorded file. The goals are the hints of the scenes, so `pdg narrate <demo>` (or `--narrate`) writes the narrations next. Details are in `.build/<demo>/author.json`. The model decides when a goal is done: say in the goal what the end state is (for example "from September 1 to September 30"), and look at the result before you make the video.
````

**Verify:** `grep -n "^## pdg author$" docs/ai.md` shows the heading.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-11-fixes-2 applied (101 test files, 560 tests), the totals are 102 test files and 571 tests (560 + 11).
2. The probe still works as before: `node bin/pdg.js author-probe $U --goal "filter the pages by the word tool" --demo gsc-demo --execute --steps 6 --headed`.
3. Your real test, a new bare demo with three goals (the big model, thinking off):
```
node bin/pdg.js author gsc-new --url $U \
  --goal "set the date range to September 2026, from September 1 to September 30, and turn on compare previous" \
  --goal "filter the pages by the word tool" \
  --goal "open the Countries filter and search for united" \
  --headed
```
   Then look at `demos/gsc-new/gsc-new.spec.ts`: three scenes with their hints, each followed by its statements; compare with your recorded `gsc-demo` (the order of the actions, the locators).
4. `node bin/pdg.js narrate gsc-new --samples 2 --dry-run`, then `node bin/pdg.js narrate gsc-new`, then `node bin/pdg.js run gsc-new --draft`: this is the whole chain from URL and goals to a draft video.
5. Send me the output of the `author` run, the spec it wrote, and how the draft video compares with your manual one.
