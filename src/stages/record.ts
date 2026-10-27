import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { runPlaywright, writeRunFile } from '../runner';
import { TimelineFileSchema, type Config, type TimelineFile } from '../schemas/index';

export interface RecordOptions {
  root?: string;
  headed?: boolean;
  config?: Config;
}

export function runRecording(
  demo: string,
  config: Config,
  root: string,
  headed: boolean,
  requireDurations: boolean,
): TimelineFile {
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const durationsPath = path.join(dir, 'durations.json');
  if (requireDurations && !fs.existsSync(durationsPath)) {
    throw new Error(`${durationsPath} not found; run "pdg collect ${demo}" and "pdg synthesize ${demo}" first`);
  }

  const runFile = writeRunFile('record', demo, config, root);
  const video = path.join(dir, 'video.webm');
  const timeline = path.join(dir, 'timeline.json');
  fs.rmSync(video, { force: true });
  fs.rmSync(timeline, { force: true });

  const status = runPlaywright(path.relative(root, spec), runFile, root, headed ? ['--headed'] : []);
  if (status !== 0) throw new Error(`playwright exited with status ${status}; no timeline written`);
  if (!fs.existsSync(video)) throw new Error('the test passed but video.webm was not written');
  if (!fs.existsSync(timeline)) {
    throw new Error('the test passed but timeline.json was not written (does the test use the "demo" fixture?)');
  }
  const file = readJson(timeline, TimelineFileSchema);
  if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
  return file;
}

export function recordStage(demo: string, opts: RecordOptions = {}): TimelineFile {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  return runRecording(demo, config, root, opts.headed ?? false, true);
}

export function findOverruns(timeline: TimelineFile): string[] {
  const problems: string[] = [];
  for (const s of timeline.scenes) {
    if (s.narrationStartMs === null) continue;
    const over = s.narrationStartMs + s.audioMs - s.endMs;
    if (over > 0) problems.push(`${s.id}: audio ends ${over} ms after the scene ends`);
  }
  return problems;
}

export function formatRecordSummary(timeline: TimelineFile): string {
  const last = timeline.scenes[timeline.scenes.length - 1];
  const lines = timeline.scenes.map(
    (s, i) => `  ${i + 1}. ${s.id}  ${s.startMs}-${s.endMs} ms (audio ${s.audioMs} ms)`,
  );
  return [
    `${timeline.demo}: ${timeline.scenes.length} scenes, preroll ${timeline.preRollMs} ms, ends at ${last.endMs} ms`,
    ...lines,
  ].join('\n');
}
