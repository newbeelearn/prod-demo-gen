import * as fs from 'node:fs';
import { classifyError } from './error-codes';

export const RESULT_ENV = 'PDG_RESULT';

let current: unknown = null;

export function setResult(value: unknown): void {
  current = value;
}

export function writeResultFile(error: Error | null, env: NodeJS.ProcessEnv = process.env): void {
  const file = env[RESULT_ENV];
  if (file === undefined || file === '') return;
  // a failed test carries the failure report of the fixture (see PlaywrightFailure)
  const diagnostics = error === null ? undefined : (error as { diagnostics?: unknown }).diagnostics;
  // a failure carries a stable code and, when there is one, the command to run next (see error-codes.ts)
  const failed = error === null ? null : { ok: false, error: error.message, ...classifyError(error) };
  const outcome =
    failed === null
      ? { ok: true, result: current }
      : diagnostics !== undefined && diagnostics !== null
        ? { ...failed, result: { diagnostics } }
        : failed;
  fs.writeFileSync(file, JSON.stringify(outcome, null, 2) + '\n');
}