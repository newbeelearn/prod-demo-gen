import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { decideNext } from '../author/decide';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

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
  out?: string | null;
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export type StepOutcome = 'done' | 'not executed' | 'changed' | 'unchanged' | 'failed' | 'blocked';

export interface ProbeStep {
  n: number;
  action: string;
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
  outcome: StepOutcome;
  note: string | null;
}

export interface ProbeResult {
  url: string;
  goal: string;
  execute: boolean;
  role: string;
  model: string;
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
  const maxSteps = execute ? (opts.steps ?? author.maxSteps) : 1;
  const startOrigin = new URL(opts.url).origin;
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const open =
    opts.openPage ??
    (require('../author/browser') as typeof import('../author/browser')).openPlaywrightPage;
  const page = await open(opts.url, {
    width: config.video.width,
    height: config.video.height,
    headed: opts.headed === true,
    loadStorage: opts.loadStorage,
    settleMs: author.settleMs,
  });

  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const history: string[] = [];
  let previous: { choice: ActionChoice; changed: boolean } | null = null;
  let failures = 0;
  let stopped = 'step limit';
  let firstElements = '';
  const started = Date.now();

  try {
    let text = await page.snapshot();
    for (let n = 1; n <= maxSteps; n++) {
      const entries = parseSnapshot(text);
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
            history,
            entries,
            maxElements: author.maxElements,
            system: config.ai.prompt.authorSystem,
            user: config.ai.prompt.author,
            previous,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
      } catch (e) {
        steps.push({
          n, action: '', ref: '', value: '', reason: '', description: '', statement: null, approximate: false,
          attempts: 0, ms: Date.now() - t0, promptTokens: 0, elements: '', outcome: 'failed', note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      if (n === 1) firstElements = result.elementsText;
      const d = result.decision;
      const base = {
        n, action: d.action, ref: d.ref, value: d.value, reason: d.reason,
        attempts: result.attempts, ms: Date.now() - t0, promptTokens: result.promptTokens,
        elements: `${result.shown}/${result.total}`,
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
        previous = null;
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
      try {
        await page.act(choice);
        await page.settle(author.settleMs);
      } catch (e) {
        steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e) });
        history.push(`${n}. ${description} -> failed: ${shortMessage(e)}`);
        previous = null;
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
      previous = { choice, changed };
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
    url: opts.url, goal: opts.goal, execute, role, model: settings.model,
    steps, stopped, totalMs: Date.now() - started, statements, firstElements, file: null,
  };
  const out = opts.out === undefined ? path.join(root, '.build', 'author-probe.json') : opts.out;
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function formatProbe(result: ProbeResult): string {
  const lines: string[] = [`goal: ${result.goal}`, `model: ${result.model} (ai.${result.role})`, ''];
  for (const s of result.steps) {
    if (s.outcome === 'failed' && s.action === '') {
      lines.push(`step ${s.n}  failed: ${s.note}`);
      continue;
    }
    lines.push(
      `step ${s.n}  ${s.description}  [${s.ref || '-'}]  ${s.outcome}  attempts ${s.attempts}  ${(s.ms / 1000).toFixed(1)} s  prompt ${s.promptTokens} tokens  elements ${s.elements}`,
    );
    if (s.statement !== null) lines.push(`        ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
    if (s.reason !== '') lines.push(`        reason: ${s.reason}`);
    if (s.note !== null) lines.push(`        note: ${s.note}`);
  }
  lines.push('', `stopped: ${result.stopped} after ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
