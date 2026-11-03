import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { ObserveFileSchema } from '../src/schemas/index';

const root = process.cwd();
const demo = 'observe-check';
const dir = path.join(root, 'demos', demo);
const spec = path.join(dir, `${demo}.spec.ts`);
const buildDir = path.join(root, '.build', demo);

const SPEC = `import { test, expect } from '../../src/demo-fixture';

test('observe-check', async ({ page, demo }) => {
  await page.setContent('<h1>Shop</h1><button>Add</button><p id="r"></p><script>document.querySelector("button").onclick = () => { document.getElementById("r").textContent = "Added to cart"; };</script>');
  await demo.scene('open', 'We start on the shop page.', { ai: 'Show the shop page' });
  await page.getByRole('button', { name: 'Add' }).click();
  await demo.scene('add', null, { ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' } });
  await expect(page.locator('#r')).toHaveText('Added to cart');
  await demo.end();
});
`;

function pdg(args: string[]): { status: number | null; out: string } {
  const r = spawnSync('node', ['bin/pdg.js', ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe('pdg observe end to end', () => {
  it('captures states with screenshots, page text and ai options', () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(spec, SPEC);

      const result = pdg(['observe', demo]);
      expect(result.status, result.out).toBe(0);
      expect(result.out).toContain('observe-check: 2 scenes, 3 states captured');

      const file = readJson(path.join(buildDir, 'observe.json'), ObserveFileSchema);
      expect(file.scenes.map((s) => s.id)).toEqual(['open', 'add']);
      expect(file.scenes[0].ai).toEqual({ hint: 'Show the shop page' });
      expect(file.scenes[1].ai).toEqual({ hint: 'Add an item', context: 'The cart shows a confirmation.' });
      expect(file.states.map((s) => s.label)).toEqual(['open', 'add', 'end']);

      const text = (i: number): string => fs.readFileSync(path.join(buildDir, file.states[i].text as string), 'utf8');
      expect(text(0)).toContain('Shop');
      expect(text(0)).not.toContain('Added to cart');
      expect(text(1)).toContain('Added to cart');
      for (const state of file.states) {
        expect(fs.existsSync(path.join(buildDir, state.screenshot as string))).toBe(true);
        expect(state.error).toBeNull();
      }

      const plain = spawnSync('npx', ['playwright', 'test', `demos/${demo}/${demo}.spec.ts`], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, PDG_RUN: '' },
      });
      expect(plain.status, plain.stdout + plain.stderr).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(buildDir, { recursive: true, force: true });
    }
  }, 180_000);
});
