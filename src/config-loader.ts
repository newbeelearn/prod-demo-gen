import * as fs from 'node:fs';
import * as path from 'node:path';
import { deepMerge } from './deep-merge';
import { resolveConfig, type Config } from './schemas/index';

export const CONFIG_FILE = 'pdg.config.json';
export const DEMO_CONFIG_FILE = 'demo.config.json';
export const SCHEMA_FILE = 'pdg.config.schema.json';
export const OLD_CONFIG_FILE = 'pdg.config.ts';
export const OLD_DEMO_CONFIG_FILE = 'demo.config.ts';

export function globalConfigFile(root: string = process.cwd()): string {
  return path.join(root, CONFIG_FILE);
}

export function demoConfigFile(demo: string, root: string = process.cwd()): string {
  return path.join(root, 'demos', demo, DEMO_CONFIG_FILE);
}

export function schemaRef(kind: 'global' | 'demo'): string {
  return kind === 'global' ? `./${SCHEMA_FILE}` : `../../${SCHEMA_FILE}`;
}

function oldFileOf(file: string): string {
  const base = path.basename(file) === DEMO_CONFIG_FILE ? OLD_DEMO_CONFIG_FILE : OLD_CONFIG_FILE;
  return path.join(path.dirname(file), base);
}

export function readConfigFile(file: string): Record<string, unknown> {
  const old = oldFileOf(file);
  if (fs.existsSync(old)) {
    throw new Error(`${old} is no longer read; settings are JSON now. Convert it with: pdg config-migrate`);
  }
  if (!fs.existsSync(file)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: cannot read JSON (${(e as Error).message})`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`${file}: must contain a JSON object`);
  }
  const { $schema: _schema, ...settings } = raw as Record<string, unknown>;
  return settings;
}

export function checkSettings(settings: unknown, label: string): void {
  try {
    resolveConfig(settings);
  } catch (e) {
    const issues = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues;
    if (issues === undefined) throw e;
    const text = issues.map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`${label}: invalid settings (${text})`);
  }
}

export function loadConfig(root: string = process.cwd(), demo?: string): Config {
  const globalFile = globalConfigFile(root);
  const global = readConfigFile(globalFile);
  checkSettings(global, globalFile);
  if (demo === undefined) return resolveConfig(global);
  const demoFile = demoConfigFile(demo, root);
  const local = readConfigFile(demoFile);
  checkSettings(deepMerge(global, local), demoFile);
  return resolveConfig(deepMerge(global, local));
}

export function writeConfigFile(file: string, kind: 'global' | 'demo', settings: Record<string, unknown>): void {
  const { $schema: _schema, ...rest } = settings;
  checkSettings(rest, file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ $schema: schemaRef(kind), ...rest }, null, 2) + '\n');
}