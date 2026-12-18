import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { encodeWav, parseWav } from '../audio/wav';
import { mixTrack, type PlacedClip } from '../audio/track';
import { DurationsFileSchema, TimelineFileSchema, type Config } from '../schemas/index';

const SAMPLE_RATE = 24000;

export interface AudioOptions {
  root?: string;
  config?: Config;
  // the folder of a format recorded on its own (its timeline.json and narration.wav); the clips stay the demo's
  takeDir?: string;
}

export interface AudioResult {
  file: string;
  totalMs: number;
  clips: number;
}

export function audioStage(demo: string, opts: AudioOptions = {}): AudioResult {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const take = opts.takeDir ?? dir;
  const timelinePath = path.join(take, 'timeline.json');
  const durationsPath = path.join(dir, 'durations.json');
  if (!fs.existsSync(timelinePath)) throw new Error(`${timelinePath} not found; run "pdg record ${demo}" first`);
  if (!fs.existsSync(durationsPath)) throw new Error(`${durationsPath} not found; run "pdg synthesize ${demo}" first`);

  const timeline = readJson(timelinePath, TimelineFileSchema);
  const durations = readJson(durationsPath, DurationsFileSchema);
  const config = opts.config ?? loadConfig(root, demo);
  if (timeline.scenes.length === 0) throw new Error('timeline has no scenes');

  let totalMs = timeline.scenes[timeline.scenes.length - 1].endMs + config.syncOffsetMs;
  const clips: PlacedClip[] = [];

  for (const scene of timeline.scenes) {
    if (scene.narrationStartMs === null || scene.audioMs <= 0) continue;
    const entry = durations.scenes[scene.id];
    if (entry === undefined) {
      throw new Error(`no audio entry for scene "${scene.id}"; run "pdg synthesize ${demo}" and "pdg record ${demo}"`);
    }
    if (entry.durationMs !== scene.audioMs) {
      throw new Error(
        `audio for scene "${scene.id}" changed since recording (${entry.durationMs} ms vs ${scene.audioMs} ms in the timeline); run "pdg record ${demo}" again`,
      );
    }
    const wav = parseWav(fs.readFileSync(path.join(dir, entry.file)));
    if (wav.sampleRate !== SAMPLE_RATE || wav.channels !== 1 || wav.bitsPerSample !== 16) {
      throw new Error(`clip ${entry.file} must be 24000 Hz, mono, 16-bit PCM`);
    }
    const startMs = scene.narrationStartMs + config.syncOffsetMs;
    clips.push({ startMs, pcm: wav.data });
    totalMs = Math.max(totalMs, startMs + (wav.data.length / 2 / SAMPLE_RATE) * 1000);
  }

  totalMs = Math.round(totalMs);
  const file = path.join(take, 'narration.wav');
  fs.writeFileSync(file, encodeWav(mixTrack(clips, totalMs, SAMPLE_RATE), SAMPLE_RATE));
  return { file, totalMs, clips: clips.length };
}
