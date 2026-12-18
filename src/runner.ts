import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, writeJson } from './io';
import { RunSchema, type Config } from './schemas/index';
import { DIAGNOSTICS_DIR, formatFailure, readFailure, type FailureInfo } from './runtime/failure';
import { RUN_ENV } from './runtime/run-file';

export interface TakeInfo {
  name: string;
  dir: string;
  mobile: boolean;
}

export function writeRunFile(
  mode: 'collect' | 'record' | 'observe',
  demo: string,
  config: Config,
  root: string = process.cwd(),
  take?: TakeInfo,
): string {
  const outDir = buildDir(demo, root);
  const file = path.join(outDir, 'run.json');
  writeJson(file, RunSchema, { version: 1, mode, demo, outDir, config, ...(take !== undefined ? { take } : {}) });
  return file;
}

export function runPlaywright(
  specRelPath: string,
  runFile: string,
  root: string = process.cwd(),
  extraArgs: string[] = [],
  env: Record<string, string> = {},
): number {
  // the failure report of an earlier run must not be mistaken for one of this run
  fs.rmSync(path.join(path.dirname(runFile), DIAGNOSTICS_DIR), { recursive: true, force: true });
  const result = spawnSync('npx', ['playwright', 'test', specRelPath, ...extraArgs], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env, [RUN_ENV]: runFile },
  });
  return result.status ?? 1;
}

// The error of a failed test, with the failure report the fixture saved (the scene, the statement, the reason,
// a screenshot). The report also travels as `diagnostics`, so that PDG_RESULT and the interface can show it.
export class PlaywrightFailure extends Error {
  constructor(
    message: string,
    readonly diagnostics: FailureInfo | null,
  ) {
    super(message);
  }
}

export function playwrightFailure(status: number, consequence: string, runFile: string, root: string = process.cwd()): PlaywrightFailure {
  const outDir = path.dirname(runFile);
  const info = readFailure(outDir);
  const head = `playwright exited with status ${status}; ${consequence}`;
  if (info === null) return new PlaywrightFailure(head, null);
  const shown = path.relative(root, outDir) || '.';
  return new PlaywrightFailure([head, ...formatFailure(info, shown)].join('\n'), info);
}
