import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const root = process.cwd();
const buildDir = path.join(root, '.build', 'pipeline-check');

function pdg(args: string[]): { status: number | null; out: string } {
  const r = spawnSync('node', ['bin/pdg.js', ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

const reportLines = (out: string, status: 'ran' | 'skipped'): string[] =>
  out.split('\n').filter((line) => new RegExp(`^(collect|synthesize|record|captions|audio|render)\\s+${status}\\s`).test(line));

describe('pdg run end to end', () => {
  it('runs everything, then skips unchanged stages, then honours --from', () => {
    fs.rmSync(buildDir, { recursive: true, force: true });

    const first = pdg(['run', 'pipeline-check', '--mock', '--draft']);
    expect(first.status, first.out).toBe(0);
    expect(reportLines(first.out, 'ran')).toHaveLength(6);
    expect(fs.existsSync(path.join(buildDir, 'demo.draft.mp4'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'pipeline.log'))).toBe(true);

    const second = pdg(['run', 'pipeline-check', '--mock', '--draft']);
    expect(second.status, second.out).toBe(0);
    expect(reportLines(second.out, 'skipped')).toHaveLength(6);

    const third = pdg(['run', 'pipeline-check', '--mock', '--draft', '--from', 'captions']);
    expect(third.status, third.out).toBe(0);
    expect(reportLines(third.out, 'ran').map((l) => l.split(/\s+/)[0])).toEqual(['captions']);
    expect(reportLines(third.out, 'skipped').map((l) => l.split(/\s+/)[0])).toEqual(['audio', 'render']);
  }, 300_000);
});
