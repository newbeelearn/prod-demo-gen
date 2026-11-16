import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { resolveTarget } from '../author/resolve';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { decideSteps, type PlannedStep } from '../author/steps';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { buildVocabulary } from '../author/vocabulary';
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
}

export interface ProbeAsk {
  n: number;
  ms: number;
  attempts: number;
  promptTokens: number;
  elements: string;
  image: string | null;
  done: boolean;
  reason: string;
  planned: PlannedStep[];
  note: string | null;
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
          done: false, reason: '', planned: [], note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      asks.push({
        n: ask, ms: Date.now() - t0, attempts: decided.attempts, promptTokens: decided.promptTokens,
        elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
        done: decided.done, reason: decided.reason, planned: decided.steps, note: null,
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
          steps.push({ ...base, description: `${step.action} "${step.target}"`, statement: null, approximate: false, outcome: 'unresolved', note: 'no element with that name on the page now' });
          history.push(`${steps.length}. ${step.action} "${step.target}" -> no such element on the page`);
          failures++;
          break;
        }
        const choice: ActionChoice = { action: step.action, ref: resolved.entry.ref as string, value: step.value };
        const description = describeChoice(choice, resolved.entry);
        const statement = statementFor(choice, entries);
        const stmt = { statement: statement?.text ?? null, approximate: statement?.approximate ?? false };
        const note = resolved.ambiguous ? 'several elements fit this name; the best one was used' : null;

        const blocked = blockedReason(resolved.entry, opts.goal, author.blockWords);
        if (blocked !== null) {
          steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: blocked });
          history.push(`${steps.length}. ${description} -> not done: ${blocked}`);
          failures++;
          break;
        }
        if (recent.slice(-4).filter((r) => sameChoice(r, choice)).length >= 2) {
          steps.push({ ...base, description, ...stmt, outcome: 'repeat', note: 'the same action was already done twice' });
          history.push(`${steps.length}. ${description} -> not done: it was already done twice, do something else`);
          failures++;
          break;
        }
        if (!execute) {
          steps.push({ ...base, description, ...stmt, outcome: 'planned', note });
          continue;
        }
        recent.push(choice);
        executed++;
        try {
          await page.act(choice);
          await page.settle(author.settleMs);
        } catch (e) {
          steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e) });
          history.push(`${steps.length}. ${description} -> failed: ${shortMessage(e)}`);
          failures++;
          text = await page.snapshot();
          break;
        }
        const after = await page.snapshot();
        const changed = hashOf(after) !== hashOf(text);
        steps.push({ ...base, description, ...stmt, outcome: changed ? 'changed' : 'unchanged', note });
        if (statement !== null) statements.push(statement.text);
        history.push(`${steps.length}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}`);
        failures = 0;
        text = after;
        entries = parseSnapshot(text);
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
    asks, steps, stopped, totalMs: Date.now() - started, statements, firstElements, firstSnapshot, file: null,
  };
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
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
    if (a.reason !== '') lines.push(`  reason: ${a.reason}`);
    if (a.image !== null) lines.push(`  screenshot: ${path.relative(process.cwd(), a.image)}`);
    for (const s of result.steps.filter((x) => x.ask === a.n)) {
      lines.push(`  step ${s.n}  ${s.description}  ${s.outcome}`);
      if (s.statement !== null) lines.push(`      ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
      if (s.note !== null) lines.push(`      note: ${s.note}`);
    }
  }
  lines.push('', `stopped: ${result.stopped} after ${result.asks.length} ask${result.asks.length === 1 ? '' : 's'} and ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
