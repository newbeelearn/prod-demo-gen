import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { stableStringify } from '../tts/cache';

export function hashFile(file: string): string {
  if (!fs.existsSync(file)) {
    throw new Error(`${file} not found; run the earlier pipeline stage first`);
  }
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function hashJson(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

export function combineHashes(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex');
}
