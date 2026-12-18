// pdg eval demos: records whole demos (with mock speech by default) as a regression check of record,
// author and render against real sites, and writes a report. Each demo runs as its own `pdg run`, so
// one that fails does not stop the others, and its PDG_RESULT gives the error code.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { probeDurationMs } from '../audio/ffprobe';
import { buildDir } from '../io';
import { specFile } from '../project';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { readOutputs } from './outputs';

export const DEMO_LIST = path.join('evals', 'demos.txt');

export interface DemoEvalRow {
  demo: string;
  state: 'passed' | 'failed' | 'skipped';
  code: string | null;
  error: string | null;
  scenes: number;
  videoMs: number | null;
  // relative to the root
  files: string[];
  warnings: string[];
  seconds: number;
}

export interface DemoEvalOptions {
  root?: string;
  mock?: boolean;
  draft?: boolean;
  log?: (line: string) => void;
  // the program that runs one demo (tests swap it); default: node bin/pdg.js
  cli?: string[];
}

// The demos of evals/demos.txt: one name per line; empty lines and lines starting with # are ignored.
export function listEvalDemos(root: string): string[] {
  const file = path.join(root, DEMO_LIST);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}

export function evalDemos(names: string[], opts: DemoEvalOptions = {}): DemoEvalRow[] {
  const root = opts.root ?? process.cwd();
  const log = opts.log ?? ((): void => {});
  const cli = opts.cli ?? [process.execPath, path.join(__dirname, '..', '..', 'bin', 'pdg.js')];
  const rows: DemoEvalRow[] = [];
  for (const demo of names) {
    const skipped = (error: string): DemoEvalRow => ({ demo, state: 'skipped', code: null, error, scenes: 0, videoMs: null, files: [], warnings: [], seconds: 0 });
    if (!SCENE_ID_PATTERN.test(demo)) {
      rows.push(skipped('not a demo name (kebab-case)'));
      continue;
    }
    if (!fs.existsSync(specFile(demo, root))) {
      rows.push(skipped(`no spec at ${path.relative(root, specFile(demo, root))}`));
      log(`${demo}: skipped, no spec`);
      continue;
    }
    const resultFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-eval-')), 'result.json');
    const args = [...cli.slice(1), 'run', demo, ...(opts.mock !== false ? ['--mock'] : []), ...(opts.draft === true ? ['--draft'] : [])];
    log(`${demo}: pdg ${args.slice(cli.length - 1).join(' ')}`);
    const started = Date.now();
    const run = spawnSync(cli[0], args, { cwd: root, encoding: 'utf8', env: { ...process.env, PDG_RESULT: resultFile }, maxBuffer: 64 * 1024 * 1024 });
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    let outcome: { ok?: boolean; error?: string; code?: string } = {};
    try {
      outcome = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    } catch {
      outcome = { ok: false, error: (run.stderr || run.stdout || `exit ${run.status}`).trim().split('\n').slice(-3).join(' '), code: 'failed' };
    }
    const dir = buildDir(demo, root);
    const video = path.join(dir, opts.draft === true ? 'demo.draft.mp4' : 'demo.mp4');
    const timelineFile = path.join(dir, 'timeline.json');
    const scenes = fs.existsSync(timelineFile) ? (JSON.parse(fs.readFileSync(timelineFile, 'utf8')).scenes?.length ?? 0) : 0;
    const outputs = readOutputs(demo, root);
    const files = [video, ...(outputs?.items ?? []).map((i) => path.join(dir, i.file))].filter((f) => fs.existsSync(f));
    const warnings = [...(run.stdout ?? '').matchAll(/^warning: (.*)$/gm)].map((m) => m[1]);
    const ok = outcome.ok === true && fs.existsSync(video);
    rows.push({
      demo,
      state: ok ? 'passed' : 'failed',
      code: ok ? null : (outcome.code ?? 'failed'),
      error: ok ? null : (outcome.error ?? `${path.relative(root, video)} was not made`),
      scenes,
      videoMs: fs.existsSync(video) ? probeDurationMs(video) : null,
      files: files.map((f) => path.relative(root, f).split(path.sep).join('/')),
      warnings,
      seconds,
    });
    log(`${demo}: ${ok ? 'passed' : `failed (${outcome.code ?? 'failed'})`} in ${seconds} s`);
  }
  return rows;
}

export function renderDemoEvalReport(rows: DemoEvalRow[], meta: { date: string; mock: boolean; draft: boolean }): string {
  const cell = (t: string): string => t.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    '# Demo evals',
    '',
    `${meta.date}; speech: ${meta.mock ? 'mock' : 'tts.baseURL'}; ${meta.draft ? 'draft' : 'full'} render`,
    '',
    '| Demo | Result | Scenes | Length | Time | Notes |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => {
      const notes = r.state === 'passed' ? r.warnings.map((w) => `warning: ${w}`).join('; ') : `${r.code === null ? '' : `\`${r.code}\` `}${r.error ?? ''}`;
      const length = r.videoMs === null ? '' : `${(r.videoMs / 1000).toFixed(1)} s`;
      return `| ${r.demo} | ${r.state} | ${r.scenes || ''} | ${length} | ${r.seconds ? `${r.seconds} s` : ''} | ${cell(notes)} |`;
    }),
    '',
  ];
  return lines.join('\n');
}
