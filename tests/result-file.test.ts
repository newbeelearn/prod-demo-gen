import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setResult, writeResultFile } from '../src/result-file';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-result-'));

function pdg(args: string[], resultFile: string): number {
  const run = spawnSync('node', [path.join(process.cwd(), 'bin', 'pdg.js'), ...args], {
    cwd: process.cwd(),
    env: { ...process.env, PDG_RESULT: resultFile },
    encoding: 'utf8',
  });
  return run.status ?? 1;
}

describe('PDG_RESULT', () => {
  it('receives the result of a command as JSON', () => {
    const file = path.join(tmp(), 'result.json');
    expect(pdg(['outline', 'sample-site'], file)).toBe(0);
    const outcome = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.items.length).toBeGreaterThan(3);
  });

  it('receives the error message when a command fails', () => {
    const file = path.join(tmp(), 'result.json');
    expect(pdg(['outline', 'no-such-demo'], file)).toBe(1);
    const outcome = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(outcome).toEqual({ ok: false, error: expect.stringMatching(/^spec not found: /) });
  });

  it('writeResultFile writes only when PDG_RESULT is set', () => {
    const file = path.join(tmp(), 'result.json');
    setResult({ answer: 42 });
    writeResultFile(null, {});
    expect(fs.existsSync(file)).toBe(false);
    writeResultFile(null, { PDG_RESULT: file });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ ok: true, result: { answer: 42 } });
  });
});