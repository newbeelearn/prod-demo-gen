import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setResult, writeResultFile } from '../src/result-file';
import { PlaywrightFailure } from '../src/runner';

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
    expect(outcome).toEqual({ ok: false, error: expect.stringMatching(/^spec not found: /), code: 'failed', next: null });
  });

  it('gives a stage that has not run its code and the command to run next', () => {
    const file = path.join(tmp(), 'result.json');
    expect(pdg(['render', 'no-such-demo'], file)).toBe(1);
    const outcome = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect([outcome.code, outcome.next]).toEqual(['missing-input', 'pdg record no-such-demo']);
  });

  it('a wrong command line ends with the code usage', () => {
    const file = path.join(tmp(), 'result.json');
    expect(pdg(['render', 'x', '--no-such-option'], file)).toBe(1);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      ok: false,
      error: "error: unknown option '--no-such-option'",
      code: 'usage',
      next: 'pdg help',
    });
    expect(pdg(['--version'], file)).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ ok: true, result: null });
  });

  it('writeResultFile writes only when PDG_RESULT is set', () => {
    const file = path.join(tmp(), 'result.json');
    setResult({ answer: 42 });
    writeResultFile(null, {});
    expect(fs.existsSync(file)).toBe(false);
    writeResultFile(null, { PDG_RESULT: file });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ ok: true, result: { answer: 42 } });
  });

  it('a failed test also writes its failure report as result.diagnostics', () => {
    const file = path.join(tmp(), 'result.json');
    writeResultFile(new PlaywrightFailure('playwright exited with status 1', { scene: 'dates' } as never), { PDG_RESULT: file });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      ok: false,
      error: 'playwright exited with status 1',
      code: 'test-failed',
      next: null,
      result: { diagnostics: { scene: 'dates' } },
    });
  });
});
