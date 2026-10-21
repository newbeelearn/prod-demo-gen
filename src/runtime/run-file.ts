import { readJson } from '../io';
import { RunSchema, type Run } from '../schemas/index';

export const RUN_ENV = 'PDG_RUN';

export function loadRun(env: NodeJS.ProcessEnv = process.env): Run | null {
  const file = env[RUN_ENV];
  if (!file) return null;
  return readJson(file, RunSchema);
}