import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  checkSettings,
  CONFIG_FILE,
  DEMO_CONFIG_FILE,
  OLD_CONFIG_FILE,
  OLD_DEMO_CONFIG_FILE,
  writeConfigFile,
} from './config-loader';

export interface MigrateRow {
  from: string;
  to: string;
}

export type ModuleLoader = (file: string) => unknown;

function requireDefault(file: string): unknown {
  const mod = require(file);
  return mod.default ?? mod;
}

function candidates(root: string): { from: string; to: string; kind: 'global' | 'demo' }[] {
  const out: { from: string; to: string; kind: 'global' | 'demo' }[] = [];
  out.push({ from: path.join(root, OLD_CONFIG_FILE), to: path.join(root, CONFIG_FILE), kind: 'global' });
  const demos = path.join(root, 'demos');
  if (fs.existsSync(demos)) {
    for (const name of fs.readdirSync(demos).sort()) {
      const dir = path.join(demos, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      out.push({ from: path.join(dir, OLD_DEMO_CONFIG_FILE), to: path.join(dir, DEMO_CONFIG_FILE), kind: 'demo' });
    }
  }
  return out.filter((c) => fs.existsSync(c.from));
}

export function migrateConfigs(root: string = process.cwd(), load: ModuleLoader = requireDefault): MigrateRow[] {
  const planned: { from: string; to: string; kind: 'global' | 'demo'; settings: Record<string, unknown> }[] = [];
  for (const c of candidates(root)) {
    if (fs.existsSync(c.to)) throw new Error(`${c.to} already exists; remove one of ${c.from} and ${c.to} by hand`);
    const value = load(c.from);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`${c.from}: the default export is not an object`);
    }
    const settings = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
    if (!isDeepStrictEqual(settings, value)) {
      throw new Error(`${c.from}: holds values that JSON cannot store (functions, undefined, ...); convert it by hand`);
    }
    checkSettings(settings, c.from);
    planned.push({ ...c, settings });
  }
  for (const p of planned) {
    writeConfigFile(p.to, p.kind, p.settings);
    fs.rmSync(p.from);
  }
  return planned.map((p) => ({ from: p.from, to: p.to }));
}

export function formatMigrate(rows: MigrateRow[], root: string = process.cwd()): string {
  if (rows.length === 0) return 'no TypeScript config files found; nothing to convert';
  return rows.map((r) => `converted ${path.relative(root, r.from)} -> ${path.relative(root, r.to)}`).join('\n');
}