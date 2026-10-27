import * as fs from 'node:fs';
import { combineHashes } from './hash';
import { readManifest, writeManifest } from './manifest';

export const STAGE_NAMES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export interface StageDef {
  name: StageName;
  inputs(): string[];
  outputs(): string[];
  before?(): void;
  run(): Promise<void> | void;
}

export interface RunOptions {
  from?: StageName;
  to?: StageName;
  force?: boolean;
}

export interface RunRow {
  stage: StageName;
  status: 'ran' | 'skipped';
  reason: string;
}

export async function runPipeline(stages: StageDef[], dir: string, opts: RunOptions = {}): Promise<RunRow[]> {
  const orderOf = (name: StageName): number => STAGE_NAMES.indexOf(name);
  const fromIndex = opts.from !== undefined ? orderOf(opts.from) : 0;
  const toIndex = opts.to !== undefined ? orderOf(opts.to) : STAGE_NAMES.length - 1;
  if (fromIndex > toIndex) throw new Error(`--from ${opts.from} comes after --to ${opts.to}`);

  const manifest = readManifest(dir);
  const rows: RunRow[] = [];

  for (const stage of stages) {
    const index = orderOf(stage.name);
    if (index < fromIndex || index > toIndex) continue;

    const key = combineHashes(stage.inputs());
    const forced = opts.force === true || (opts.from !== undefined && stage.name === opts.from);
    const outputsExist = stage.outputs().every((file) => fs.existsSync(file));

    if (!forced && manifest[stage.name] === key && outputsExist) {
      rows.push({ stage: stage.name, status: 'skipped', reason: 'inputs unchanged' });
      continue;
    }

    const reason = forced
      ? 'forced'
      : manifest[stage.name] === undefined
        ? 'first run'
        : !outputsExist
          ? 'output missing'
          : 'inputs changed';

    stage.before?.();
    await stage.run();
    manifest[stage.name] = key;
    writeManifest(dir, manifest);
    rows.push({ stage: stage.name, status: 'ran', reason });
  }
  return rows;
}

export function formatRunReport(rows: RunRow[]): string {
  return rows.map((r) => `${r.stage.padEnd(10)} ${r.status.padEnd(7)} ${r.reason}`).join('\n');
}
