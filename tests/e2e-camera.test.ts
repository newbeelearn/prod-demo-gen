import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

// A small demo with a click, typing and a focus shot, recorded and rendered with the camera and a frame.
const root = process.cwd();
const demoDir = path.join(root, 'demos', 'camera-check');
const outDir = path.join(root, '.build', 'camera-check');
const SPEC = `import { test } from '../../src/demo-fixture';

test('camera-check', async ({ page, demo }) => {
  await page.goto('data:text/html,<h1>Shop</h1><input aria-label="Search"><button>Find</button><p style="margin-top:300px"><span id="result">3 results</span></p>');
  await demo.scene('search', 'Search for a product.');
  await page.getByLabel('Search').fill('lamp');
  await page.getByRole('button', { name: 'Find' }).click();
  await demo.scene('result', null, { zoom: false });
  await demo.focus(page.locator('#result'), { pause: 800 });
  await demo.end();
});
`;

describe('camera and frame end to end', () => {
  beforeAll(() => {
    fs.mkdirSync(demoDir, { recursive: true });
    fs.writeFileSync(path.join(demoDir, 'camera-check.spec.ts'), SPEC);
    fs.writeFileSync(
      path.join(demoDir, 'demo.config.json'),
      JSON.stringify({ slowMo: 100, camera: { auto: true }, frame: { style: 'browser', preset: 'ink', url: 'shop.test' } }),
    );
    fs.rmSync(outDir, { recursive: true, force: true });
  });
  afterAll(() => {
    fs.rmSync(demoDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('records the actions and the focus shot and renders the camera inside the frame', () => {
    const r = spawnSync('node', ['bin/pdg.js', 'run', 'camera-check', '--mock', '--draft'], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const timeline = JSON.parse(fs.readFileSync(path.join(outDir, 'timeline.json'), 'utf8'));
    expect(timeline.actions.map((a: { kind: string; scene: string }) => `${a.scene}:${a.kind}`)).toEqual([
      'search:type',
      'search:click',
      'result:focus',
    ]);
    expect(timeline.scenes.map((s: { zoom?: boolean }) => s.zoom)).toEqual([undefined, false]);
    expect(timeline.pageUrl).toMatch(/^data:text\/html,/);
    expect(fs.readdirSync(outDir).filter((f) => /^frame-[0-9a-f]{12}\.png$/.test(f))).toHaveLength(1);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(outDir, 'demo.draft.mp4')], { encoding: 'utf8' });
    expect(probe.stdout.trim()).toBe('640,400');
  }, 240_000);
});
