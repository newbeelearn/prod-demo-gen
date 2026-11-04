import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { briefDemo } from '../src/stages/brief';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-brief-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(
    path.join(specDir, 'demo-a.spec.ts'),
    [
      "import { test, expect } from '../../src/demo-fixture';",
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('one', 'We open the shop.', { ai: 'Show the shop' });",
      "  await page.getByRole('button', { name: 'Add' }).click();",
      "  await demo.scene('two', null, { ai: 'Add an item to the cart' });",
      "  await page.getByRole('button', { name: 'Pay' }).click();",
      '  await demo.end();',
      '});',
      '',
    ].join('\n'),
  );
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  const names = ['00-one', '01-two', '02-end'];
  names.forEach((name, i) => fs.writeFileSync(path.join(dir, 'observe', `${name}.txt`), `Shop\nstate ${i}`));
  const state = (index: number, label: string, name: string) => ({
    index,
    label,
    url: 'http://x/',
    title: 'T',
    screenshot: null,
    text: `observe/${name}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, {
    version: 1,
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', names[0]), state(1, 'two', names[1]), state(2, 'end', names[2])],
    scenes: [
      { id: 'one', order: 0, narration: 'We open the shop.', caption: null, ai: { hint: 'Show the shop' }, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'Add an item to the cart' }, before: 1, after: 2 },
    ],
  });
  return root;
}

describe('briefDemo', () => {
  it('prints the messages of every scene with the existing narration as previous narration', () => {
    const text = briefDemo('demo-a', { root: makeRoot(), config: resolveConfig({}), level: 'text' });
    expect(text).toContain('===== scene one (level text) =====');
    expect(text).toContain('===== scene two (level text) =====');
    expect(text).toContain('- one: We open the shop.');
    expect(text).toContain('Goal: Add an item to the cart');
    expect(text).toContain('1. click button "Pay"');
    expect(text).toMatch(/about \d+ text tokens, 0 images/);
  });

  it('prints only the requested scene and rejects an unknown one', () => {
    const root = makeRoot();
    const text = briefDemo('demo-a', { root, config: resolveConfig({}), scene: 'two', level: 'steps' });
    expect(text).not.toContain('scene one');
    expect(text).not.toContain('Goal:');
    expect(() => briefDemo('demo-a', { root, config: resolveConfig({}), scene: 'nope' })).toThrow(
      /scene "nope" not found \(scenes: one, two\)/,
    );
  });
});
