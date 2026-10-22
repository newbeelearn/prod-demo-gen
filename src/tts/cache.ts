import { createHash } from 'node:crypto';

export interface CacheInput {
  text: string;
  model: string;
  voice: string;
  speed: number;
  format: string;
  extra: Record<string, unknown>;
  processing?: { trimSilence: boolean; loudnessLUFS: number };
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const body = Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',');
  return `{${body}}`;
}

export function cacheKey(input: CacheInput): string {
  const payload = stableStringify([
    input.text,
    input.model,
    input.voice,
    input.speed,
    input.format,
    input.extra,
    input.processing ?? null,
  ]);
  return createHash('sha256').update(payload).digest('hex');
}