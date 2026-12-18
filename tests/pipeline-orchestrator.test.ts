import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  CHANGE_REASONS,
  STAGE_NAMES,
  formatRunReport,
  pipelineStatus,
  runPipeline,
  type RunRow,
  type StageDef,
  type StageStatus,
} from '../src/pipeline/orchestrator';
import { readManifest } from '../src/pipeline/manifest';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-pipe-'));
  const log: string[] = [];
  const inputs: Record<string, string[]> = {};
  const failing = new Set<string>();
  const stages: StageDef[] = STAGE_NAMES.map((name) => ({
    name,
    inputs: () => inputs[name] ?? ['same'],
    outputs: () => [path.join(dir, `${name}.out`)],
    before: () => {
      log.push(`before:${name}`);
    },
    run: () => {
      if (failing.has(name)) throw new Error(`boom ${name}`);
      fs.writeFileSync(path.join(dir, `${name}.out`), 'ok');
      log.push(`run:${name}`);
    },
  }));
  return { dir, log, inputs, failing, stages };
}

const statuses = (rows: RunRow[]): string[] => rows.map((r) => `${r.stage}:${r.status}`);

describe('runPipeline', () => {
  it('runs every stage in order on the first run', async () => {
    const t = setup();
    const rows = await runPipeline(t.stages, t.dir);
    expect(rows.every((r) => r.status === 'ran' && r.reason === 'first run')).toBe(true);
    expect(t.log.filter((l) => l.startsWith('run:'))).toEqual(STAGE_NAMES.map((n) => `run:${n}`));
  });

  it('skips everything on the second run', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const rows = await runPipeline(t.stages, t.dir);
    expect(rows.every((r) => r.status === 'skipped' && r.reason === 'inputs unchanged')).toBe(true);
  });

  it('re-runs only the stage whose inputs changed', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    t.inputs.synthesize = ['changed'];
    const rows = await runPipeline(t.stages, t.dir);
    expect(statuses(rows)).toEqual([
      'collect:skipped',
      'synthesize:ran',
      'record:skipped',
      'captions:skipped',
      'audio:skipped',
      'render:skipped',
      'outputs:skipped',
    ]);
    expect(rows[1].reason).toBe('inputs changed');
  });

  it('re-runs a stage whose output is missing', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    fs.rmSync(path.join(t.dir, 'record.out'));
    const rows = await runPipeline(t.stages, t.dir);
    const record = rows.find((r) => r.stage === 'record');
    expect(record).toEqual({ stage: 'record', status: 'ran', reason: 'output missing' });
  });

  it('--from forces that stage and only considers later stages', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const rows = await runPipeline(t.stages, t.dir, { from: 'record' });
    expect(statuses(rows)).toEqual(['record:ran', 'captions:skipped', 'audio:skipped', 'render:skipped', 'outputs:skipped']);
    expect(rows[0].reason).toBe('forced');
  });

  it('--to stops after the given stage', async () => {
    const t = setup();
    const rows = await runPipeline(t.stages, t.dir, { to: 'synthesize' });
    expect(statuses(rows)).toEqual(['collect:ran', 'synthesize:ran']);
  });

  it('a stage marked alwaysRun runs even when nothing changed', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const stages = t.stages.map((s) => (s.name === 'synthesize' ? { ...s, alwaysRun: true } : s));
    const rows = await runPipeline(stages, t.dir, { to: 'synthesize' });
    expect(rows.map((r) => `${r.stage}:${r.status}:${r.reason}`)).toEqual(['collect:skipped:inputs unchanged', 'synthesize:ran:forced']);
  });

  it('--force re-runs every selected stage', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const rows = await runPipeline(t.stages, t.dir, { force: true });
    expect(rows.every((r) => r.status === 'ran' && r.reason === 'forced')).toBe(true);
  });

  it('rejects --from after --to', async () => {
    const t = setup();
    await expect(runPipeline(t.stages, t.dir, { from: 'audio', to: 'record' })).rejects.toThrow(/comes after/);
  });

  it('keeps progress when a stage fails and resumes afterwards', async () => {
    const t = setup();
    t.failing.add('record');
    await expect(runPipeline(t.stages, t.dir)).rejects.toThrow(/boom record/);
    expect(Object.keys(readManifest(t.dir))).toEqual(['collect', 'synthesize']);
    t.failing.clear();
    const rows = await runPipeline(t.stages, t.dir);
    expect(statuses(rows)).toEqual([
      'collect:skipped',
      'synthesize:skipped',
      'record:ran',
      'captions:ran',
      'audio:ran',
      'render:ran',
      'outputs:ran',
    ]);
  });

  it('calls before() only when a stage actually runs', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const beforeCount = t.log.filter((l) => l.startsWith('before:')).length;
    expect(beforeCount).toBe(7);
    await runPipeline(t.stages, t.dir);
    expect(t.log.filter((l) => l.startsWith('before:')).length).toBe(7);
  });
});

describe('formatRunReport', () => {
  it('prints one aligned line per stage', () => {
    const lines = formatRunReport([
      { stage: 'collect', status: 'ran', reason: 'first run' },
      { stage: 'synthesize', status: 'skipped', reason: 'inputs unchanged' },
    ]).split('\n');
    expect(lines[0]).toMatch(/^collect\s+ran\s+first run$/);
    expect(lines[1]).toMatch(/^synthesize\s+skipped\s+inputs unchanged$/);
  });
});

describe('pipelineStatus', () => {
  const states = (rows: StageStatus[]): string[] => rows.map((r) => `${r.stage}:${r.state}`);

  it('says never run, then up to date, without running anything', async () => {
    const t = setup();
    expect(pipelineStatus([{ note: null, stages: t.stages }], t.dir).map((r) => r.state)).toEqual(STAGE_NAMES.map(() => 'not-run'));
    await runPipeline(t.stages, t.dir);
    t.log.length = 0;
    const rows = pipelineStatus([{ note: null, stages: t.stages }], t.dir);
    expect(rows.every((r) => r.state === 'done' && r.reason === 'up to date')).toBe(true);
    expect(t.log).toEqual([]);
  });

  it('marks a changed stage and every stage after it as out of date', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    t.inputs.synthesize = ['other voice'];
    const rows = pipelineStatus([{ note: null, stages: t.stages }], t.dir);
    expect(states(rows)).toEqual(['collect:done', 'synthesize:stale', 'record:stale', 'captions:stale', 'audio:stale', 'render:stale', 'outputs:stale']);
    expect(rows[1].reason).toBe(CHANGE_REASONS.synthesize);
    expect(rows[2].reason).toBe('waits for synthesize');
  });

  it('accepts a stage that matches another variant, and names it', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const other = t.stages.map((s) => (s.name === 'render' ? { ...s, inputs: () => ['final'] } : s));
    const rows = pipelineStatus([{ note: null, stages: other }, { note: 'quick draft', stages: t.stages }], t.dir);
    expect(rows[5]).toEqual({ stage: 'render', state: 'done', reason: 'up to date (quick draft)' });
  });

  it('a missing output or input file makes the stage out of date', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    fs.rmSync(path.join(t.dir, 'audio.out'));
    expect(pipelineStatus([{ note: null, stages: t.stages }], t.dir)[4].reason).toBe('its output is missing');
    const broken = t.stages.map((s) => (s.name === 'record' ? { ...s, inputs: (): string[] => { throw new Error('gone'); } } : s));
    expect(pipelineStatus([{ note: null, stages: broken }], t.dir)[2]).toEqual({ stage: 'record', state: 'stale', reason: 'an input file is missing' });
  });
});
