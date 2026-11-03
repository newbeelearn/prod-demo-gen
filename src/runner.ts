import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { buildDir, writeJson } from './io';
import { RunSchema, type Config } from './schemas/index';
import { RUN_ENV } from './runtime/run-file';

export function writeRunFile(
  mode: 'collect' | 'record' | 'observe',
  demo: string,
  config: Config,
  root: string = process.cwd(),
): string {
  const outDir = buildDir(demo, root);
  const file = path.join(outDir, 'run.json');
  writeJson(file, RunSchema, { version: 1, mode, demo, outDir, config });
  return file;
}

export function runPlaywright(
  specRelPath: string,
  runFile: string,
  root: string = process.cwd(),
  extraArgs: string[] = [],
): number {
  const result = spawnSync('npx', ['playwright', 'test', specRelPath, ...extraArgs], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, [RUN_ENV]: runFile },
  });
  return result.status ?? 1;
}
