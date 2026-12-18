import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

// A demo with a vertical cut of the recording and a phone format recorded again in its own window;
// the spec tells the two recordings apart with PDG_OUTPUT.
const root = process.cwd();
const demoDir = path.join(root, 'demos', 'outputs-check');
const outDir = path.join(root, '.build', 'outputs-check');
const SPEC = `import { test } from '../../src/demo-fixture';

test('outputs-check', async ({ page, demo }) => {
  await page.goto('data:text/html,<h1>Shop</h1><button>Menu</button><p id="out"></p>');
  await demo.scene('open', 'Open the shop.');
  if (process.env.PDG_OUTPUT === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
  await demo.scene('done', null);
  await demo.end();
});
`;

const size = (file: string): string =>
  spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim();

describe('outputs end to end', () => {
  beforeAll(() => {
    fs.mkdirSync(demoDir, { recursive: true });
    fs.writeFileSync(path.join(demoDir, 'outputs-check.spec.ts'), SPEC);
    fs.writeFileSync(
      path.join(demoDir, 'demo.config.json'),
      JSON.stringify({
        slowMo: 100,
        outputs: {
          formats: [
            { name: 'vertical', aspect: '9:16' },
            { name: 'phone', aspect: '9:16', mode: 'record', mobile: true, viewport: { width: 390, height: 694 } },
          ],
          poster: { enabled: true },
        },
      }),
    );
    fs.rmSync(outDir, { recursive: true, force: true });
  });
  afterAll(() => {
    fs.rmSync(demoDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('cuts one shape from the recording and records the other again in its window', () => {
    const r = spawnSync('node', ['bin/pdg.js', 'run', 'outputs-check', '--mock', '--draft'], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/outputs\s+ran\s+first run/);
    const main = JSON.parse(fs.readFileSync(path.join(outDir, 'timeline.json'), 'utf8'));
    const phone = JSON.parse(fs.readFileSync(path.join(outDir, 'takes', 'phone', 'timeline.json'), 'utf8'));
    expect(main.actions ?? []).toEqual([]);
    expect(phone.size).toEqual({ width: 390, height: 694 });
    expect(phone.actions.map((a: { kind: string }) => a.kind)).toEqual(['click']);
    expect(fs.existsSync(path.join(outDir, 'takes', 'phone', 'narration.wav'))).toBe(true);
    expect(size(path.join(outDir, 'outputs', 'vertical.draft.mp4'))).toBe('640,1138');
    expect(size(path.join(outDir, 'outputs', 'phone.draft.mp4'))).toBe('640,1138');
    expect(fs.existsSync(path.join(outDir, 'outputs', 'poster.png'))).toBe(true);
    const listed = JSON.parse(fs.readFileSync(path.join(outDir, 'outputs', 'outputs.json'), 'utf8'));
    expect(listed.items.map((i: { name: string; mode?: string }) => `${i.name}:${i.mode ?? ''}`)).toEqual(['vertical:reframe', 'phone:record', 'poster:']);

    const again = spawnSync('node', ['bin/pdg.js', 'run', 'outputs-check', '--mock', '--draft'], { cwd: root, encoding: 'utf8' });
    expect(again.status, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).toMatch(/outputs\s+skipped\s+inputs unchanged/);
  }, 300_000);
});
