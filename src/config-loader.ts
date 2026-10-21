import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveConfig, type Config } from './schemas/index';

export const CONFIG_FILE = 'pdg.config.ts';

export function loadConfig(root: string = process.cwd()): Config {
  const file = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(file)) return resolveConfig({});
  const mod = require(file);
  return resolveConfig(mod.default ?? mod);
}