import * as fs from 'node:fs';
import { combineHashes } from './hash';
import { readManifest, writeManifest } from './manifest';

export const STAGE_NAMES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render', 'outputs'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export interface StageDef {
  name: StageName;
  inputs(): string[];
  outputs(): string[];
  before?(): void;
  run(): Promise<void> | void;
  // runs even when its inputs did not change (for example when audio of some scenes is to be made again)
  alwaysRun?: boolean;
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
    const forced = opts.force === true || stage.alwaysRun === true || (opts.from !== undefined && stage.name === opts.from);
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

export type StageState = 'done' | 'stale' | 'not-run';

export interface StageStatus {
  stage: StageName;
  state: StageState;
  reason: string;
}

// What makes a stage out of date, in words; the inputs themselves are hashes.
export const CHANGE_REASONS: Record<StageName, string> = {
  collect: 'the spec changed',
  synthesize: 'the narration, the spoken text or the speech settings changed',
  record: 'the spec, the audio lengths or the video settings changed',
  captions: 'the timing or the caption settings changed',
  audio: 'the timing or the audio changed',
  render: 'the video, the audio or the captions changed',
  outputs: 'the video or the output settings changed',
};

// Whether each stage is up to date, without running anything. A stage is done when its inputs match
// what it last ran with (for one of the variants: draft or not, mock speech or not) and its outputs exist.
// Every stage after one that is not done is out of date too, because it waits for that stage.
export function pipelineStatus(variants: { note: string | null; stages: StageDef[] }[], dir: string): StageStatus[] {
  const manifest = readManifest(dir);
  const out: StageStatus[] = [];
  let blocker: StageName | null = null;
  for (const name of STAGE_NAMES) {
    if (manifest[name] === undefined) {
      out.push({ stage: name, state: 'not-run', reason: 'never run' });
      blocker ??= name;
      continue;
    }
    if (blocker !== null) {
      out.push({ stage: name, state: 'stale', reason: `waits for ${blocker}` });
      continue;
    }
    let done: string | null = null;
    let inputMissing = false;
    let outputMissing = false;
    for (const variant of variants) {
      const stage = variant.stages.find((s) => s.name === name);
      if (stage === undefined) continue;
      let key: string;
      try {
        key = combineHashes(stage.inputs());
      } catch {
        inputMissing = true;
        continue;
      }
      if (key !== manifest[name]) continue;
      if (!stage.outputs().every((file) => fs.existsSync(file))) {
        outputMissing = true;
        continue;
      }
      done = variant.note === null ? 'up to date' : `up to date (${variant.note})`;
      break;
    }
    if (done !== null) {
      out.push({ stage: name, state: 'done', reason: done });
      continue;
    }
    const reason = outputMissing ? 'its output is missing' : inputMissing ? 'an input file is missing' : CHANGE_REASONS[name];
    out.push({ stage: name, state: 'stale', reason });
    blocker = name;
  }
  return out;
}

export function formatRunReport(rows: RunRow[]): string {
  return rows.map((r) => `${r.stage.padEnd(10)} ${r.status.padEnd(7)} ${r.reason}`).join('\n');
}
