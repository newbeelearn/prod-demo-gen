import { spawnSync } from 'node:child_process';
import { ffmpegBin } from './media-tools';

export function parseScenePts(stderr: string): number[] {
  return [...stderr.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Math.round(Number(m[1]) * 1000));
}

export function detectFlashesMs(video: string): number[] {
  const result = spawnSync(
    ffmpegBin(),
    ['-hide_banner', '-i', video, '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  return parseScenePts(result.stderr ?? '');
}

export function median(values: number[]): number {
  if (values.length === 0) throw new Error('median of an empty list');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
