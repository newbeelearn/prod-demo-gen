import * as fs from 'node:fs';

export const RESULT_ENV = 'PDG_RESULT';

let current: unknown = null;

export function setResult(value: unknown): void {
  current = value;
}

export function writeResultFile(error: Error | null, env: NodeJS.ProcessEnv = process.env): void {
  const file = env[RESULT_ENV];
  if (file === undefined || file === '') return;
  const outcome = error === null ? { ok: true, result: current } : { ok: false, error: error.message };
  fs.writeFileSync(file, JSON.stringify(outcome, null, 2) + '\n');
}