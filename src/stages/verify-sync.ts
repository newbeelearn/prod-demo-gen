import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir } from '../io';
import { loadConfig } from '../config-loader';
import { detectFlashesMs } from '../calibration-detect';
import { parseWav } from '../audio/wav';
import { findToneOnsetMs } from '../audio/onset';
import { MockProvider } from '../tts/mock-provider';
import { audioStage } from './audio';
import { collectStage } from './collect';
import { runRecording } from './record';
import { synthesizeStage } from './synthesize';
import type { Config } from '../schemas/index';

export interface SyncCheckResult {
  flashVideoMs: number;
  toneOnsetMs: number;
  deltaMs: number;
}

export async function verifySyncStage(
  root: string = process.cwd(),
  config: Config = loadConfig(root),
): Promise<SyncCheckResult> {
  const demo = 'sync-check';
  const cfg = { ...config, slowMo: 0 };

  collectStage(demo, root);
  await synthesizeStage(demo, { root, config: cfg, provider: new MockProvider() });
  runRecording(demo, cfg, root, false, true);
  audioStage(demo, { root, config: cfg });

  const dir = buildDir(demo, root);
  const flashes = detectFlashesMs(path.join(dir, 'video.webm'));
  if (flashes.length === 0) throw new Error('verify-sync: no flash was detected in the video');
  const wav = parseWav(fs.readFileSync(path.join(dir, 'narration.wav')));
  const onset = findToneOnsetMs(wav.data, wav.sampleRate, 500);
  if (onset === null) throw new Error('verify-sync: no tone was found in narration.wav');

  const toneOnsetMs = Math.round(onset);
  return { flashVideoMs: flashes[0], toneOnsetMs, deltaMs: toneOnsetMs - flashes[0] };
}

export function formatSyncReport(result: SyncCheckResult, toleranceMs: number = 50): string {
  const verdict = Math.abs(result.deltaMs) <= toleranceMs ? 'PASS' : 'WARN';
  return [
    `sync check: flash in video at ${result.flashVideoMs} ms, tone starts at ${result.toneOnsetMs} ms`,
    `delta (tone - flash): ${result.deltaMs} ms -> ${verdict} (tolerance +-${toleranceMs} ms)`,
  ].join('\n');
}
