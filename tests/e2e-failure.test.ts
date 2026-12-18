import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// A demo whose last click is blocked by an overlay when DIAG_FAIL=1.
const root = process.cwd();
const demoDir = path.join(root, 'demos', 'diag-check');
const outDir = path.join(root, '.build', 'diag-check');
const SPEC = `import { test } from '../../src/demo-fixture';

test('diag-check', async ({ page, demo }) => {
  await page.setContent('<input type="password" aria-label="Password"><button>Apply</button><div class="overlay" style="position:fixed;inset:0"></div>');
  await demo.scene('fill');
  await page.getByLabel('Password').fill('hunter2-secret');
  await demo.scene('press');
  if (process.env.DIAG_FAIL === '1') await page.getByRole('button', { name: 'Apply' }).click({ timeout: 1500 });
  await demo.end();
});
`;

function pdg(args: string[], fail: boolean) {
  const resultFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-diag-')), 'result.json');
  const r = spawnSync('node', ['bin/pdg.js', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PDG_RESULT: resultFile, DIAG_FAIL: fail ? '1' : '0' },
  });
  const outcome = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : null;
  return { status: r.status, output: r.stdout + r.stderr, outcome };
}

describe('failure report end to end', () => {
  beforeAll(() => {
    fs.mkdirSync(demoDir, { recursive: true });
    fs.writeFileSync(path.join(demoDir, 'diag-check.spec.ts'), SPEC);
    fs.rmSync(outDir, { recursive: true, force: true });
  });
  afterAll(() => {
    fs.rmSync(demoDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('a failed collect names the scene, the statement and what covered the button', () => {
    const r = pdg(['collect', 'diag-check'], true);
    expect(r.status, r.output).toBe(1);
    expect(r.output).toContain('in scene "press", line 8:');
    expect(r.output).toContain('covered by: <div class="overlay"');
    const d = r.outcome.result.diagnostics;
    expect(d).toMatchObject({ mode: 'collect', scene: 'press', line: 8, screenshot: 'diagnostics/failure.png' });
    expect(d.statement).toContain("getByRole('button', { name: 'Apply' })");
    expect(fs.existsSync(path.join(outDir, 'diagnostics', 'failure.png'))).toBe(true);
    const text = fs.readFileSync(path.join(outDir, 'diagnostics', 'failure.txt'), 'utf8');
    expect(text).toContain('--- accessibility ---');
    expect(text).not.toContain('hunter2-secret');
  }, 120_000);

  it('a passing collect leaves no failure report behind', () => {
    const r = pdg(['collect', 'diag-check'], false);
    expect(r.status, r.output).toBe(0);
    expect(fs.existsSync(path.join(outDir, 'diagnostics'))).toBe(false);
  }, 120_000);

  it('a failed recording keeps the last good one', () => {
    fs.writeFileSync(
      path.join(outDir, 'durations.json'),
      JSON.stringify({ version: 1, tts: { baseURL: 'x', model: 'x', voice: 'x', speed: 1 }, scenes: {} }),
    );
    const good = pdg(['record', 'diag-check'], false);
    expect(good.status, good.output).toBe(0);
    const video = fs.readFileSync(path.join(outDir, 'video.webm'));
    const timeline = fs.readFileSync(path.join(outDir, 'timeline.json'), 'utf8');

    const bad = pdg(['record', 'diag-check'], true);
    expect(bad.status, bad.output).toBe(1);
    expect(bad.output).toContain('the previous recording is kept');
    expect(bad.outcome.result.diagnostics.mode).toBe('record');
    expect(fs.readFileSync(path.join(outDir, 'video.webm')).equals(video)).toBe(true);
    expect(fs.readFileSync(path.join(outDir, 'timeline.json'), 'utf8')).toBe(timeline);
    expect(fs.existsSync(path.join(outDir, 'video.new.webm'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'timeline.new.json'))).toBe(false);
  }, 180_000);
});
