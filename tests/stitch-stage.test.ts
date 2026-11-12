import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir } from '../src/io';
import { specFile } from '../src/project';
import { formatStitch, recordedFileOf, stitchDemo, stitchModeFromFlags } from '../src/stages/stitch';

const WITH_STATEMENTS = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  "  await demo.scene('one', 'First.');",
  "  await page.getByRole('button', { name: 'A' }).click();",
  "  await demo.scene('two', 'Second.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const BARE = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const RECORDED = [
  "import { test, expect } from '@playwright/test';",
  '',
  "test('test', async ({ page }) => {",
  "  await page.goto('http://x/');",
  "  await page.getByRole('textbox', { name: 'Q' }).fill('tool');",
  "  await page.getByRole('textbox', { name: 'Q' }).press('Enter');",
  '});',
  '',
].join('\n');

function makeRoot(spec: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-stitch-'));
  const dir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec);
  fs.mkdirSync(buildDir('demo-a', root), { recursive: true });
  fs.writeFileSync(recordedFileOf('demo-a', root), RECORDED);
  return root;
}

const specText = (root: string): string => fs.readFileSync(specFile('demo-a', root), 'utf8');
const backupFile = (root: string): string => path.join(buildDir('demo-a', root), 'spec.before-stitch.ts');

describe('pdg stitch', () => {
  it('replaces the statements of a scene given by a flag, keeps a backup and words the result', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    const result = await stitchDemo('demo-a', { root, mode: { kind: 'replace', scene: 'two' } });
    expect(result).toMatchObject({ cancelled: false, inserted: 2, removed: 1, droppedGoto: true });
    expect(specText(root)).toContain("fill('tool')");
    expect(specText(root)).not.toContain("name: 'B'");
    expect(fs.readFileSync(backupFile(root), 'utf8')).toBe(WITH_STATEMENTS);
    const text = formatStitch(result);
    expect(text).toContain('inserted 2 statements replacing the statements of scene "two" (removed 1)');
    expect(text).toContain('spec.before-stitch.ts');
  });

  it('--dry-run writes nothing', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    const result = await stitchDemo('demo-a', { root, mode: { kind: 'append' }, dryRun: true });
    expect(result.text).toContain("fill('tool')");
    expect(specText(root)).toBe(WITH_STATEMENTS);
    expect(fs.existsSync(backupFile(root))).toBe(false);
    expect(formatStitch(result)).toContain('(dry run: nothing was written)');
  });

  it('a spec without real statements gets the statements appended without a question', async () => {
    const root = makeRoot(BARE);
    const choose = async (): Promise<never> => {
      throw new Error('must not ask');
    };
    const result = await stitchDemo('demo-a', { root, choose });
    expect(result.mode).toEqual({ kind: 'append' });
    const lines = specText(root).split('\n');
    const end = lines.indexOf('  await demo.end();');
    expect(lines[end - 1]).toBe("  await page.getByRole('textbox', { name: 'Q' }).press('Enter');");
  });

  it('without a terminal and without a flag it stops and names the flags', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    await expect(stitchDemo('demo-a', { root, interactive: false })).rejects.toThrow(
      '--append, --after <scene> or --replace <scene>',
    );
    expect(specText(root)).toBe(WITH_STATEMENTS);
  });

  it('asks which place to use, and a cancelled question changes nothing', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    let labels: string[] = [];
    const picked = await stitchDemo('demo-a', {
      root,
      choose: async (choices) => {
        labels = choices.map((c) => c.label);
        return choices[0].mode;
      },
    });
    expect(labels).toEqual([
      'append before demo.end()',
      'after the scene "one"',
      'replace the statements of the scene "one"',
      'after the scene "two"',
      'replace the statements of the scene "two"',
    ]);
    expect(picked.mode).toEqual({ kind: 'append' });

    const other = makeRoot(WITH_STATEMENTS);
    const cancelled = await stitchDemo('demo-a', { root: other, choose: async () => null });
    expect(cancelled.cancelled).toBe(true);
    expect(specText(other)).toBe(WITH_STATEMENTS);
    expect(formatStitch(cancelled)).toBe('demo-a: cancelled; nothing was changed');
  });

  it('turns the flags into a mode and allows only one', () => {
    expect(stitchModeFromFlags({})).toBeUndefined();
    expect(stitchModeFromFlags({ append: true })).toEqual({ kind: 'append' });
    expect(stitchModeFromFlags({ after: 'one' })).toEqual({ kind: 'after', scene: 'one' });
    expect(stitchModeFromFlags({ replace: 'two' })).toEqual({ kind: 'replace', scene: 'two' });
    expect(() => stitchModeFromFlags({ append: true, after: 'one' })).toThrow('give only one of');
  });
});
