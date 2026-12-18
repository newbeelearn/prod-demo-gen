import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { playwrightFailure, runPlaywright, writeRunFile, type TakeInfo } from '../runner';
import { TAKE_TIMELINE, TAKE_VIDEO } from '../runtime/record-demo';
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
  take?: TakeInfo,
): TimelineFile {
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const durationsPath = path.join(dir, 'durations.json');
  if (requireDurations && !fs.existsSync(durationsPath)) {
    throw new Error(`${durationsPath} not found; run "pdg collect ${demo}" and "pdg synthesize ${demo}" first`);
  }

  const runFile = writeRunFile('record', demo, config, root, take);
  // the new take is recorded next to the last good one (video.webm, timeline.json) and replaces it only when it is complete;
  // a format recorded on its own (take) keeps its recording in its own folder
  const into = take?.dir ?? dir;
  fs.mkdirSync(into, { recursive: true });
  const takeVideo = path.join(into, TAKE_VIDEO);
  const takeTimeline = path.join(into, TAKE_TIMELINE);
  const discard = (): void => {
    fs.rmSync(takeVideo, { force: true });
    fs.rmSync(takeTimeline, { force: true });
  };
  discard();

  // the spec can tell which format it records from PDG_OUTPUT (empty for the main video)
  const env = { PDG_OUTPUT: take?.name ?? '' };
  const status = runPlaywright(path.relative(root, spec), runFile, root, headed ? ['--headed'] : [], env);
  const kept = fs.existsSync(path.join(into, 'video.webm')) ? '; the previous recording is kept' : '';
  if (status !== 0) {
    discard();
    throw playwrightFailure(status, `no timeline written${kept}`, runFile, root);
  }
  try {
    if (!fs.existsSync(takeVideo)) throw new Error(`the test passed but ${TAKE_VIDEO} was not written`);
    if (!fs.existsSync(takeTimeline)) {
      throw new Error(`the test passed but ${TAKE_TIMELINE} was not written (does the test use the "demo" fixture?)`);
    }
    const file = readJson(takeTimeline, TimelineFileSchema);
    if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
    fs.renameSync(takeVideo, path.join(into, 'video.webm'));
    fs.renameSync(takeTimeline, path.join(into, 'timeline.json'));
    return file;
  } catch (e) {
    discard();
    throw new Error(`${(e as Error).message}${kept}`);
  }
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
