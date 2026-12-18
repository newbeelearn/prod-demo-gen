import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { markerStatement } from '../ast/edits';
import { outlineSpec } from '../ast/outline';
import { updateScene } from '../ast/scene-edit';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { resolveBrowser } from '../browser-channel';
import { replayPlan, type ReplayPlan } from '../author/replay';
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
  fresh?: boolean;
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
  replayed: number;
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

export function authorCodegenText(url: string, runs: { id: string; run: GoalRun }[], markers = true): string {
  const body: string[] = [];
  for (const { id, run } of runs) {
    if (markers) body.push(`  ${markerStatement({ insertBefore: 0, id, ai: run.goal })}`);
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
  const replace = opts.mode?.kind === 'replace' ? opts.mode.scene : null;
  if (replace !== null && opts.goals.length !== 1) {
    throw new Error(`--replace ${replace} takes exactly one goal (given ${opts.goals.length})`);
  }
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

  const replay: ReplayPlan | null =
    opts.mode !== undefined && opts.fresh !== true && !created
      ? replayPlan(fs.readFileSync(spec, 'utf8'), spec, opts.mode)
      : null;

  const used = new Set(outlineSpec(spec).items.map((item) => item.markerId).filter((id): id is string => id !== null));
  const dir = buildDir(demo, root);
  const open =
    opts.openPage ??
    (require('../author/browser') as typeof import('../author/browser')).openPlaywrightPage;
  const page = await open(url, {
    width: config.video.width,
    height: config.video.height,
    headed: opts.headed === true,
    channel: resolveBrowser(config.browser.channel).channel,
    loadStorage: opts.loadStorage,
    settleMs: author.settleMs,
    imageQuality: author.imageQuality,
  });

  if (replay !== null && replay.statements > 0) {
    try {
      await page.run(replay.code);
    } catch (e) {
      await page.close();
      throw new Error(
        `could not bring the browser to ${replay.point}: ${shortMessage(e)}\n` +
          'the spec statements before that point are replayed in a fresh browser; statements that use variables from outside the test cannot run there. Give --fresh to start from the URL instead.',
      );
    }
  }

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
    fs.writeFileSync(recordedFile, authorCodegenText(url, runs, replace === null));
    stitched = await stitchDemo(demo, {
      root,
      file: recordedFile,
      mode: opts.mode,
      dryRun: opts.dryRun,
      interactive: opts.interactive,
      choose: opts.choose,
    });
    if (replace !== null && !stitched.dryRun && !stitched.cancelled) updateScene(spec, replace, { ai: runs[0].run.goal });
  }
  return { demo, created, url, goals, notRun, replayed: replay?.statements ?? 0, recordedFile, detailsFile, stitched };
}

export function formatAuthor(result: AuthorResult): string {
  const lines: string[] = [];
  if (result.created) lines.push(`created demos/${result.demo}/ (bare spec)`);
  if (result.replayed > 0) {
    lines.push(`replayed ${result.replayed} spec statement${result.replayed === 1 ? '' : 's'} before the first goal`);
  }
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
    lines.push(...formatStitch(result.stitched).split('\n').filter((line) => !line.startsWith('next:')));
    if (!result.stitched.dryRun && !result.stitched.cancelled) {
      lines.push(`next: pdg narrate ${result.demo} (writes the narrations from the goals), then pdg run ${result.demo}`);
    }
  }
  lines.push(`details: ${path.relative(process.cwd(), result.detailsFile)}`);
  return lines.join('\n');
}
