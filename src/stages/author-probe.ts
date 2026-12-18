import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { resolveBrowser } from '../browser-channel';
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
    channel: resolveBrowser(config.browser.channel).channel,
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
