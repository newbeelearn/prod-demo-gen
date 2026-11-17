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
  listSnapshot: string[];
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
    const read = await page.options(entry.ref as string);
    entry.options = read.labels;
    entry.optionsInfo = read.info;
    if (read.labels !== null) changed = true;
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
      const listEntries = view.entries.filter(isList);
      const lists = listEntries.map(
        (e) => describeElement(e) + (e.options === null && e.optionsInfo !== null ? `   [options not read: ${e.optionsInfo}]` : ''),
      );
      const rawLines = text.split('\n');
      const listSnapshot = listEntries.slice(0, 2).flatMap((e) => rawLines.slice(e.line, e.line + 8));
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
