import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractSceneSteps, loadDemoEvidence } from '../src/ai/scenes';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, type ObserveFile } from '../src/schemas/index';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/');",
  "  await demo.scene('one', 'Hello.');",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  "  await expect(page.locator('#r')).toHaveText('ok');",
  '  await demo.wait(500);',
  "  await demo.scene('two');",
  "  await page.getByLabel('Name').fill('Bob');",
  '  await demo.end();',
  '});',
  '',
].join('\n');

function makeRoot(withObserve: boolean): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-scenes-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(path.join(specDir, 'demo-a.spec.ts'), SPEC);
  if (!withObserve) return root;

  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  for (const [name, text] of [
    ['00-one', 'Shop\nAdd'],
    ['01-two', 'Shop\nAdd\nAdded to cart'],
    ['02-end', 'Shop\nAdded to cart\nBob'],
  ]) {
    fs.writeFileSync(path.join(dir, 'observe', `${name}.txt`), text);
    fs.writeFileSync(path.join(dir, 'observe', `${name}.jpg`), 'fake');
  }
  const state = (index: number, label: string, name: string) => ({
    index,
    label,
    url: 'http://x/',
    title: 'T',
    screenshot: `observe/${name}.jpg`,
    text: `observe/${name}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  const observe: ObserveFile = {
    version: 1,
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'two', '01-two'), state(2, 'end', '02-end')],
    scenes: [
      { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: { hint: 'Add an item' }, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: null, before: 1, after: 2 },
    ],
  };
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, observe);
  return root;
}

describe('extractSceneSteps', () => {
  it('groups statements by scene and leaves out demo calls and assertions', () => {
    expect(extractSceneSteps(SPEC, 'spec.ts')).toEqual([
      { id: 'one', steps: ['click button "Add"'] },
      { id: 'two', steps: ['fill field "Name" with "Bob"'] },
    ]);
  });
});

describe('loadDemoEvidence', () => {
  it('combines the spec steps with the observed texts, screenshots, ai options and references', () => {
    const root = makeRoot(true);
    const scenes = loadDemoEvidence('demo-a', root);
    expect(scenes).toHaveLength(2);
    expect(scenes[0]).toMatchObject({
      id: 'one',
      steps: ['click button "Add"'],
      ai: { hint: 'Add an item' },
      textBefore: 'Shop\nAdd',
      textAfter: 'Shop\nAdd\nAdded to cart',
      reference: 'Hello.',
    });
    expect(scenes[0].images?.before).toBe(path.join(root, '.build', 'demo-a', 'observe', '00-one.jpg'));
    expect(scenes[1]).toMatchObject({ id: 'two', ai: null, reference: null, textAfter: 'Shop\nAdded to cart\nBob' });
  });

  it('asks for pdg observe when observe.json is missing', () => {
    expect(() => loadDemoEvidence('demo-a', makeRoot(false))).toThrow(/pdg observe demo-a/);
  });
});
