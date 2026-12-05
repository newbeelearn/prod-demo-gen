import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BusyError, JobRunner, runCli, type JobInfo } from '../src/ui/jobs';

// A stand-in for bin/pdg.js: what it does is chosen by its first argument.
const FAKE_CLI = `
const fs = require('node:fs');
const [mode] = process.argv.slice(2);
const done = (outcome) => fs.writeFileSync(process.env.PDG_RESULT, JSON.stringify(outcome));
if (mode === 'ok') {
  process.stdout.write('one\\ntwo\\rthree\\n');
  process.stderr.write('warn\\n');
  done({ ok: true, result: { answer: 42 } });
} else if (mode === 'fail') {
  console.error('broken');
  done({ ok: false, error: 'broken' });
  process.exit(1);
} else if (mode === 'sleep') {
  console.log('sleeping');
  setTimeout(() => done({ ok: true, result: null }), 30000);
}
`;

function fakeCli(): { root: string; cliPath: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-jobs-'));
  const cliPath = path.join(root, 'fake-cli.js');
  fs.writeFileSync(cliPath, FAKE_CLI);
  return { root, cliPath };
}

const ended = (runner: JobRunner): Promise<JobInfo> => new Promise((resolve) => runner.once('end', resolve));

describe('JobRunner', () => {
  it('runs a command, keeps its lines and reads its result', async () => {
    const runner = new JobRunner(fakeCli());
    const seen: string[] = [];
    runner.on('line', (_id: string, line: string) => seen.push(line));
    const job = runner.start('lint', 'demo-a', ['ok']);
    expect(job.state).toBe('running');
    expect(runner.current()?.id).toBe(job.id);
    const info = await ended(runner);
    expect(info.state).toBe('done');
    expect(info.exitCode).toBe(0);
    expect(info.result).toEqual({ answer: 42 });
    expect([...runner.lines(job.id)].sort()).toEqual(['one', 'three', 'two', 'warn']);
    expect(seen.length).toBe(4);
    expect(runner.current()).toBeNull();
  });

  it('reports a failed command with its error', async () => {
    const runner = new JobRunner(fakeCli());
    runner.start('lint', 'demo-a', ['fail']);
    const info = await ended(runner);
    expect(info.state).toBe('failed');
    expect(info.error).toBe('broken');
  });

  it('allows one job at a time and cancels the running one', async () => {
    const runner = new JobRunner(fakeCli());
    const job = runner.start('run', 'demo-a', ['sleep']);
    expect(() => runner.start('lint', 'demo-a', ['ok'])).toThrow(BusyError);
    await new Promise((r) => setTimeout(r, 300));
    expect(runner.cancel('other')).toBe(false);
    expect(runner.cancel(job.id)).toBe(true);
    const info = await ended(runner);
    expect(info.state).toBe('cancelled');
    expect(runner.list()[0].id).toBe(job.id);
  });

  it('keeps only the most recent jobs', async () => {
    const runner = new JobRunner({ ...fakeCli(), keep: 2 });
    for (let i = 0; i < 3; i++) {
      runner.start('lint', null, ['ok']);
      await ended(runner);
    }
    expect(runner.list()).toHaveLength(2);
  });
});

describe('runCli', () => {
  it('returns the outcome of a short command', async () => {
    const outcome = await runCli(fakeCli(), ['ok']);
    expect(outcome).toMatchObject({ exitCode: 0, ok: true, result: { answer: 42 }, error: null });
    const failed = await runCli(fakeCli(), ['fail']);
    expect(failed).toMatchObject({ exitCode: 1, ok: false, error: 'broken' });
  });
});
