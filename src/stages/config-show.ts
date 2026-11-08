import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, /apikey/i.test(key) && typeof v === 'string' ? '***' : maskSecrets(v)]),
    );
  }
  return value;
}

export interface ShowConfigOptions {
  root?: string;
  demo?: string;
  config?: Config;
  section?: string;
}

export function showConfig(opts: ShowConfigOptions = {}): string {
  const config = opts.config ?? loadConfig(opts.root ?? process.cwd(), opts.demo);
  let value: unknown = maskSecrets(config);
  if (opts.section !== undefined) {
    for (const part of opts.section.split('.')) {
      if (typeof value !== 'object' || value === null || !(part in value)) {
        throw new Error(`no such setting: ${opts.section}`);
      }
      value = (value as Record<string, unknown>)[part];
    }
  }
  return JSON.stringify(value, null, 2);
}
