import * as fs from 'node:fs';
import * as path from 'path';
import { deepMerge } from './deep-merge';
import { resolveConfig, type Config } from './schemas/index';

export const CONFIG_FILE = 'pdg.config.ts';
export const DEMO_CONFIG_FILE = 'demo.config.ts';

function loadRaw(file: string): unknown {
  if (!fs.existsSync(file)) return {};
  const mod = require(file);
  return mod.default ?? mod;
}

export function loadConfig(root: string = process.cwd(), demo?: string): Config {
  const global = loadRaw(path.join(root, CONFIG_FILE));
  const local = demo === undefined ? {} : loadRaw(path.join(root, 'demos', demo, DEMO_CONFIG_FILE));
  return resolveConfig(deepMerge(global, local));
}
