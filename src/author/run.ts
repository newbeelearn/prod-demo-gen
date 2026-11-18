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
