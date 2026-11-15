import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { buildCandidates } from '../author/candidates';
import { decideNext } from '../author/decide';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { makePlan } from '../author/plan';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export type VisionMode = 'off' | 'screenshot' | 'marks';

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
  plan?: boolean;
  out?: string | null;
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export type StepOutcome = 'done' | 'not executed' | 'changed' | 'unchanged' | 'failed' | 'blocked';

export interface ProbeStep {
  n: number;
  action: string;
  element: number;
  ref: string;
  value: string;
  reason: string;
  description: string;
  statement: string | null;
  approximate: boolean;
  attempts: number;
  ms: number;
  promptTokens: number;
  elements: string;
  image: string | null;
  outcome: StepOutcome;
  note: string | null;
}

export interface ProbeResult {
  url: string;
  goal: string;
  execute: boolean;
  role: string;
  model: string;
  vision: VisionMode;
  plan: string[];
  planNote: string | null;
  steps: ProbeStep[];
  stopped: string;
  totalMs: number;
  statements: string[];
  firstElements: string;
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
const shortMessage = (e: unknown): string => String((e as Error).message ?? e).split('\n')[0].slice(0, 160);

export async function authorProbe(opts: AuthorProbeOptions): Promise<ProbeResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, opts.demo);
  const author = config.ai.author;
  const role = author.role as 'narration' | 'implementer';
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);
  const execute = opts.execute === true;
  const vision: VisionMode = opts.vision ?? author.vision;
  const usePlan = opts.plan ?? author.plan;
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

  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const history: string[] = [];
  const recent: ActionChoice[] = [];
  let plan: string[] = [];
  let planNote: string | null = null;
  let failures = 0;
  let stopped = 'step limit';
  let firstElements = '';
  const started = Date.now();

  try {
    let text = await page.snapshot();
    if (usePlan) {
      try {
        const made = await makePlan(
          client,
          {
            goal: opts.goal,
            title: await page.title(),
            url: page.url(),
            product: product.join('\n'),
            system: config.ai.prompt.authorPlanSystem,
            user: config.ai.prompt.authorPlan,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
        plan = made.steps;
      } catch (e) {
        planNote = `no plan: ${shortMessage(e)}`;
      }
    }

    for (let n = 1; n <= maxSteps; n++) {
      const entries = parseSnapshot(text);
      const viewport = page.viewport();
      const view = buildCandidates(entries, viewport, `${opts.goal} ${plan.join(' ')}`, author.maxElements);
      let image: string | null = null;
      let imageFile: string | null = null;
      if (vision !== 'off') {
        const marks =
          vision === 'marks'
            ? view.candidates.flatMap((c) => (c.entry.absBox === null ? [] : [{ n: c.n, ...c.entry.absBox }]))
            : [];
        image = await page.screenshot(marks);
        if (screensDir !== null) {
          fs.mkdirSync(screensDir, { recursive: true });
          imageFile = path.join(screensDir, `step-${String(n).padStart(2, '0')}.jpg`);
          fs.writeFileSync(imageFile, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
        }
      }
      const t0 = Date.now();
      let result;
      try {
        result = await decideNext(
          client,
          {
            goal: opts.goal,
            url: page.url(),
            title: await page.title(),
            product: product.join('\n'),
            plan,
            history,
            view,
            image,
            imageNote:
              vision === 'marks'
                ? 'A screenshot of the page is attached. The red numbers on it are the numbers of the elements in the list.'
                : 'A screenshot of the page is attached.',
            recent: recent.slice(-4),
            system: config.ai.prompt.authorSystem,
            user: config.ai.prompt.author,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
      } catch (e) {
        steps.push({
          n, action: '', element: 0, ref: '', value: '', reason: '', description: '', statement: null, approximate: false,
          attempts: 0, ms: Date.now() - t0, promptTokens: 0, elements: '', image: imageFile, outcome: 'failed', note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      if (n === 1) firstElements = view.text;
      const d = result.decision;
      const base = {
        n, action: d.action, element: d.element, ref: d.ref, value: d.value, reason: d.reason,
        attempts: result.attempts, ms: Date.now() - t0, promptTokens: result.promptTokens,
        elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
      };
      if (d.action === 'done') {
        steps.push({ ...base, description: 'done', statement: null, approximate: false, outcome: 'done', note: null });
        stopped = 'done';
        break;
      }
      const choice: ActionChoice = { action: d.action, ref: d.ref, value: d.value };
      const entry = entries.find((e) => e.ref === d.ref);
      const description = describeChoice(choice, entry);
      const statement = statementFor(choice, entries);
      const stmt = { statement: statement?.text ?? null, approximate: statement?.approximate ?? false };

      const blocked = entry === undefined ? null : blockedReason(entry, opts.goal, author.blockWords);
      if (blocked !== null) {
        steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: blocked });
        history.push(`${n}. ${description} -> not done: ${blocked}`);
        if (++failures >= 3) {
          stopped = 'too many blocked or failed steps';
          break;
        }
        continue;
      }
      if (!execute) {
        steps.push({ ...base, description, ...stmt, outcome: 'not executed', note: null });
        stopped = 'decision only (add --execute to run it and continue)';
        break;
      }
      recent.push(choice);
      try {
        await page.act(choice);
        await page.settle(author.settleMs);
      } catch (e) {
        steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e) });
        history.push(`${n}. ${description} -> failed: ${shortMessage(e)}`);
        if (++failures >= 3) {
          stopped = 'too many blocked or failed steps';
          break;
        }
        text = await page.snapshot();
        continue;
      }
      const after = await page.snapshot();
      const changed = hashOf(after) !== hashOf(text);
      steps.push({ ...base, description, ...stmt, outcome: changed ? 'changed' : 'unchanged', note: null });
      if (statement !== null) statements.push(statement.text);
      history.push(`${n}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}`);
      failures = 0;
      text = after;
      if (new URL(page.url()).origin !== startOrigin) {
        stopped = 'the page left the site';
        break;
      }
    }
  } finally {
    await page.close();
  }

  const result: ProbeResult = {
    url: opts.url, goal: opts.goal, execute, role, model: settings.model, vision, plan, planNote,
    steps, stopped, totalMs: Date.now() - started, statements, firstElements, file: null,
  };
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function formatProbe(result: ProbeResult): string {
  const lines: string[] = [`goal: ${result.goal}`, `model: ${result.model} (ai.${result.role}), vision: ${result.vision}`];
  if (result.plan.length > 0) lines.push('plan:', ...result.plan.map((s, i) => `  ${i + 1}. ${s}`));
  if (result.planNote !== null) lines.push(result.planNote);
  lines.push('');
  for (const s of result.steps) {
    if (s.outcome === 'failed' && s.action === '') {
      lines.push(`step ${s.n}  failed: ${s.note}`);
      continue;
    }
    lines.push(
      `step ${s.n}  ${s.description}  [element ${s.element}]  ${s.outcome}  attempts ${s.attempts}  ${(s.ms / 1000).toFixed(1)} s  prompt ${s.promptTokens} tokens  elements shown/visible/total ${s.elements}`,
    );
    if (s.statement !== null) lines.push(`        ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
    if (s.reason !== '') lines.push(`        reason: ${s.reason}`);
    if (s.note !== null) lines.push(`        note: ${s.note}`);
    if (s.image !== null) lines.push(`        screenshot: ${path.relative(process.cwd(), s.image)}`);
  }
  lines.push('', `stopped: ${result.stopped} after ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
