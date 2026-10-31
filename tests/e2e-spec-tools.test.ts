import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { NarrationFileSchema } from '../src/schemas/index';

const root = process.cwd();
const demo = 'roundtrip-check';
const dir = path.join(root, 'demos', demo);
const spec = path.join(dir, `${demo}.spec.ts`);
const buildDir = path.join(root, '.build', demo);

const ORIGINAL_STATEMENTS = [
  "  await page.setContent('<button>One</button><button>Two</button><button>Three</button>');",
  "  await page.getByRole('button', { name: 'One' }).click();",
  "  await page.getByRole('button', { name: 'Two' }).click();",
  "  await page.getByRole('button', { name: 'Three' }).click();",
];

const RAW = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('roundtrip-check', async ({ page, demo }) => {",
  ...ORIGINAL_STATEMENTS,
  '});',
  '',
].join('\n');

function pdg(args: string[]): { status: number | null; out: string } {
  const r = spawnSync('node', ['bin/pdg.js', ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe('outline, apply and collect round trip', () => {
  it('adds markers to a raw test without touching its statements', () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(spec, RAW);

      const outline = pdg(['outline', demo, '--json']);
      expect(outline.status, outline.out).toBe(0);
      const parsed = JSON.parse(outline.out) as { fileHash: string; items: { anchor: string }[] };
      expect(parsed.items).toHaveLength(4);

      const editsFile = path.join(dir, 'edits.json');
      fs.writeFileSync(
        editsFile,
        JSON.stringify({
          basedOn: parsed.fileHash,
          edits: [
            { insertBefore: 0, id: 'intro', narration: 'Hello.' },
            { before: parsed.items[2].anchor, id: 'second', narration: 'Second part.' },
          ],
        }),
      );
      const applied = pdg(['apply', demo, editsFile]);
      expect(applied.status, applied.out).toBe(0);

      const after = fs.readFileSync(spec, 'utf8');
      for (const line of ORIGINAL_STATEMENTS) expect(after).toContain(line);
      expect(after).toContain("  await demo.scene('intro', 'Hello.');");
      expect(after).toContain("  await demo.scene('second', 'Second part.');");

      const stale = pdg(['apply', demo, editsFile]);
      expect(stale.status).not.toBe(0);
      expect(stale.out).toContain('changed since the outline');

      const plain = spawnSync('npx', ['playwright', 'test', `demos/${demo}/${demo}.spec.ts`], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, PDG_RUN: '' },
      });
      expect(plain.status, plain.stdout + plain.stderr).toBe(0);

      const collected = pdg(['collect', demo]);
      expect(collected.status, collected.out).toBe(0);
      const narration = readJson(path.join(buildDir, 'narration.json'), NarrationFileSchema);
      expect(narration.scenes.map((s) => s.id)).toEqual(['intro', 'second']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(buildDir, { recursive: true, force: true });
    }
  }, 180_000);
});
