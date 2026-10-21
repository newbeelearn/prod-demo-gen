import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readJson, writeJson } from '../src/io';
import { loadRun } from '../src/runtime/run-file';
import { createDemo } from '../src/runtime/demo';
import { NarrationFileSchema, RunSchema, resolveConfig, type Run } from '../src/schemas/index';

function makeRun(mode: 'collect' | 'record' = 'collect'): Run {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-demo-'));
  return { version: 1, mode, demo: 'demo-a', outDir, config: resolveConfig({}) };
}

describe('loadRun', () => {
  it('returns null when PDG_RUN is not set', () => {
    expect(loadRun({})).toBeNull();
  });

  it('reads and validates the run file', () => {
    const run = makeRun();
    const file = path.join(run.outDir, 'run.json');
    writeJson(file, RunSchema, run);
    expect(loadRun({ PDG_RUN: file })).toEqual(run);
  });
});

describe('createDemo', () => {
  it('off mode accepts any call without validating', async () => {
    const demo = createDemo(null);
    await demo.scene('Not_Valid', '');
    await demo.wait(100);
    await demo.end();
    await demo.finish(true);
  });

  it('collect mode writes narration.json when the test passed', async () => {
    const run = makeRun();
    const demo = createDemo(run);
    await demo.scene('one', 'Hello.');
    await demo.scene('two');
    await demo.wait(500);
    await demo.end();
    await demo.finish(true);
    const f = readJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema);
    expect(f.scenes.map((s) => s.id)).toEqual(['one', 'two']);
  });

  it('collect mode writes nothing when the test failed', async () => {
    const run = makeRun();
    const demo = createDemo(run);
    await demo.scene('one', 'Hello.');
    await demo.finish(false);
    expect(fs.existsSync(path.join(run.outDir, 'narration.json'))).toBe(false);
  });

  it('collect mode rejects an invalid scene id', async () => {
    const demo = createDemo(makeRun());
    await expect(demo.scene('Bad_Id', 'x')).rejects.toThrow(/invalid id/);
  });

  it('record mode is not implemented yet', () => {
    expect(() => createDemo(makeRun('record'))).toThrow(/not implemented/);
  });
});