import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSpec } from '../ast/outline';
import { resolveBrowser } from '../browser-channel';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { scaffoldBareDemo } from '../scaffold';
import type { Config } from '../schemas/index';
import { formatStitch, recordedFileOf, stitchDemo, type StitchOptions, type StitchStageResult } from './stitch';

// codegen opens Playwright's Chromium unless it is told another channel
function channelArgs(config: Config): string[] {
  const channel = resolveBrowser(config.browser.channel).channel;
  return channel === undefined ? [] : ['--channel', channel];
}

export interface CodegenOptions {
  root?: string;
  config?: Config;
  url?: string;
  noStitch?: boolean;
  loadStorage?: string;
  saveStorage?: string;
  extra?: string[];
  mode?: StitchOptions['mode'];
  dryRun?: boolean;
  interactive?: boolean;
  choose?: StitchOptions['choose'];
  run?: (args: string[]) => number;
}

export interface CodegenResult {
  demo: string;
  created: boolean;
  url: string;
  recordedFile: string;
  stitched: StitchStageResult | null;
}

export function startUrlOf(spec: string): string | null {
  for (const item of outlineSpec(spec).items) {
    const match = /^open "(.*)"$/.exec(item.summary);
    if (match !== null) return match[1];
  }
  return null;
}

export async function codegenDemo(demo: string, opts: CodegenOptions = {}): Promise<CodegenResult> {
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

  const recordedFile = recordedFileOf(demo, root);
  fs.mkdirSync(path.dirname(recordedFile), { recursive: true });
  fs.rmSync(recordedFile, { force: true });

  const args = [
    'playwright',
    'codegen',
    '--target=playwright-test',
    '--viewport-size',
    `${config.video.width},${config.video.height}`,
    ...channelArgs(config),
    '-o',
    recordedFile,
    ...(opts.loadStorage !== undefined ? ['--load-storage', opts.loadStorage] : []),
    ...(opts.saveStorage !== undefined ? ['--save-storage', opts.saveStorage] : []),
    ...(opts.extra ?? []),
    url,
  ];
  const run =
    opts.run ??
    ((a: string[]): number => spawnSync('npx', a, { cwd: root, stdio: 'inherit' }).status ?? 1);
  const status = run(args);
  if (status !== 0) throw new Error(`playwright codegen failed (exit ${status})`);
  if (!fs.existsSync(recordedFile)) throw new Error('codegen wrote no file: nothing was recorded');

  if (opts.noStitch === true) return { demo, created, url, recordedFile, stitched: null };
  const stitched = await stitchDemo(demo, {
    root,
    file: recordedFile,
    mode: opts.mode,
    dryRun: opts.dryRun,
    interactive: opts.interactive,
    choose: opts.choose,
  });
  return { demo, created, url, recordedFile, stitched };
}

export function formatCodegen(result: CodegenResult): string {
  const lines: string[] = [];
  if (result.created) lines.push(`created demos/${result.demo}/ (bare spec)`);
  if (result.stitched === null) {
    const rel = path.relative(process.cwd(), result.recordedFile);
    lines.push(`recorded to ${rel}; to insert it into the spec: pdg stitch ${result.demo}`);
  } else {
    lines.push(formatStitch(result.stitched));
  }
  return lines.join('\n');
}
