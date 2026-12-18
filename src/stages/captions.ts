import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { buildCues, formatSrt, type Cue } from '../captions/srt';
import { TimelineFileSchema, type Config } from '../schemas/index';

export interface CaptionsOptions {
  root?: string;
  config?: Config;
  // the folder of a format recorded on its own (its timeline.json); the demo's build folder by default
  takeDir?: string;
}

export interface CaptionsResult {
  cues: Cue[];
  file: string;
}

export function captionsStage(demo: string, opts: CaptionsOptions = {}): CaptionsResult {
  const root = opts.root ?? process.cwd();
  const dir = opts.takeDir ?? buildDir(demo, root);
  const timelinePath = path.join(dir, 'timeline.json');
  if (!fs.existsSync(timelinePath)) {
    throw new Error(`${timelinePath} not found; run "pdg record ${demo}" first`);
  }
  const timeline = readJson(timelinePath, TimelineFileSchema);
  const config = opts.config ?? loadConfig(root, demo);
  const cues = buildCues(timeline, {
    maxCharsPerLine: config.captions.maxCharsPerLine,
    maxLines: config.captions.maxLines,
    minCueMs: config.captions.minCueMs,
    syncOffsetMs: config.syncOffsetMs,
  });
  const file = path.join(dir, 'captions.srt');
  fs.writeFileSync(file, formatSrt(cues));
  return { cues, file };
}
