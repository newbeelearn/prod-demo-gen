import { execFileSync } from 'node:child_process';
import { ffprobeBin } from '../media-tools';

export function probeDurationMs(file: string): number {
  const out = execFileSync(
    ffprobeBin(),
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  ).trim();
  const seconds = Number.parseFloat(out);
  if (!Number.isFinite(seconds)) {
    throw new Error(`ffprobe could not read the duration of ${file}`);
  }
  return Math.round(seconds * 1000);
}