import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir } from '../io';
import { loadConfig } from '../config-loader';
import { detectFlashesMs, median } from '../calibration-detect';
import { runRecording } from './record';
import type { Config } from '../schemas/index';

export interface CalibrationRun {
  flashTimelineMs: number;
  flashVideoMs: number;
  offsetMs: number;
}

export interface CalibrationResult {
  runs: CalibrationRun[];
  suggestedMs: number;
}

export function calibrateOnce(root: string, config: Config): CalibrationRun {
  const dir = buildDir('calibration', root);
  const flashFile = path.join(dir, 'flash.json');
  fs.rmSync(flashFile, { force: true });

  runRecording('calibration', { ...config, slowMo: 0, syncOffsetMs: 0 }, root, false, false);

  if (!fs.existsSync(flashFile)) throw new Error('calibration: flash.json was not written');
  const flash = JSON.parse(fs.readFileSync(flashFile, 'utf8')) as { flashMs?: unknown };
  if (typeof flash.flashMs !== 'number') throw new Error('calibration: flash.json has no flashMs number');

  const flashes = detectFlashesMs(path.join(dir, 'video.webm'));
  if (flashes.length === 0) throw new Error('calibration: no flash was detected in the video');
  return { flashTimelineMs: flash.flashMs, flashVideoMs: flashes[0], offsetMs: flashes[0] - flash.flashMs };
}

export function calibrateStage(
  runs: number,
  root: string = process.cwd(),
  config: Config = loadConfig(root),
): CalibrationResult {
  const results: CalibrationRun[] = [];
  for (let i = 0; i < runs; i++) results.push(calibrateOnce(root, config));
  return { runs: results, suggestedMs: median(results.map((r) => r.offsetMs)) };
}

export function formatCalibration(result: CalibrationResult): string {
  const lines = result.runs.map(
    (r, i) =>
      `  run ${i + 1}: flash at ${r.flashTimelineMs} ms (timeline), ${r.flashVideoMs} ms (video) -> offset ${r.offsetMs} ms`,
  );
  return [
    'calibration results:',
    ...lines,
    `suggested syncOffsetMs: ${result.suggestedMs}`,
    'set it in pdg.config.json as: "syncOffsetMs": <value>',
  ].join('\n');
}
