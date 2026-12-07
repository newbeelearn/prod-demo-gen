import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import { pipelineStatus, type StageStatus } from '../pipeline/orchestrator';
import { buildStages } from '../pipeline/real-stages';
import type { Config } from '../schemas/index';

export interface StatusOptions {
  root?: string;
  config?: Config;
}

// Which pipeline stages of a demo are up to date. Nothing is run; only files are read and hashed.
export function statusStage(demo: string, opts: StatusOptions = {}): StageStatus[] {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const variant = (note: string | null, draft: boolean, mock: boolean) => ({ note, stages: buildStages(demo, { root, config, draft, mock }) });
  return pipelineStatus(
    [variant(null, false, false), variant('quick draft', true, false), variant('mock speech', false, true), variant('quick draft, mock speech', true, true)],
    buildDir(demo, root),
  );
}

// The first stage that is not up to date, where pdg run would start.
export function firstStale(rows: StageStatus[]): StageStatus | null {
  return rows.find((r) => r.state !== 'done') ?? null;
}

export function formatStatus(demo: string, rows: StageStatus[]): string {
  const label = { done: 'done', stale: 'outdated', 'not-run': 'not run' } as const;
  const lines = rows.map((r) => `${r.stage.padEnd(10)} ${label[r.state].padEnd(8)} ${r.reason}`);
  const first = firstStale(rows);
  lines.push(
    first === null
      ? `${demo}: everything is up to date`
      : `next: pdg run ${demo} (runs ${first.stage} and the stages after it; --to <stage> stops earlier)`,
  );
  return lines.join('\n');
}
