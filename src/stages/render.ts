import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { probeDurationMs } from '../audio/ffprobe';
import { buildRenderArgs, formatCommand, shellQuote } from '../render/args';
import { TimelineFileSchema, type Config } from '../schemas/index';

export interface RenderStageOptions {
  root?: string;
  config?: Config;
  draft?: boolean;
  dryRun?: boolean;
}

export interface RenderResult {
  command: string;
  file: string;
  totalMs: number;
  ran: boolean;
  warnings: string[];
}

const REQUIRED: [string, string][] = [
  ['video.webm', 'record'],
  ['narration.wav', 'audio'],
  ['captions.srt', 'captions'],
  ['timeline.json', 'record'],
];

export function renderStage(demo: string, opts: RenderStageOptions = {}): RenderResult {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  for (const [name, stage] of REQUIRED) {
    if (!fs.existsSync(path.join(dir, name))) {
      throw new Error(`${path.join(dir, name)} not found; run "pdg ${stage} ${demo}" first`);
    }
  }
  const config = opts.config ?? loadConfig(root, demo);
  const timeline = readJson(path.join(dir, 'timeline.json'), TimelineFileSchema);
  const warnings: string[] = [];

  let totalMs = probeDurationMs(path.join(dir, 'narration.wav'));
  const videoMs = probeDurationMs(path.join(dir, 'video.webm'));
  if (totalMs > videoMs) {
    warnings.push(`narration track (${totalMs} ms) is longer than the video (${videoMs} ms); cutting at the video end`);
    totalMs = videoMs;
  }

  const draft = opts.draft ?? false;
  const output = draft ? 'demo.draft.mp4' : 'demo.mp4';
  const hasCaptions = fs.statSync(path.join(dir, 'captions.srt')).size > 0;
  const args = buildRenderArgs({
    video: 'video.webm',
    audio: 'narration.wav',
    subtitles: hasCaptions ? 'captions.srt' : null,
    output,
    totalMs,
    fps: config.video.fps,
    width: timeline.size.width,
    height: timeline.size.height,
    draft,
    style: config.captions,
  });
  const command = `cd ${shellQuote(dir)} && ${formatCommand(args)}`;
  const file = path.join(dir, output);

  if (opts.dryRun) return { command, file, totalMs, ran: false, warnings };
  fs.rmSync(file, { force: true });
  execFileSync('ffmpeg', args, { cwd: dir, stdio: 'inherit' });
  if (!fs.existsSync(file)) throw new Error('ffmpeg finished but the output file was not created');
  return { command, file, totalMs, ran: true, warnings };
}
