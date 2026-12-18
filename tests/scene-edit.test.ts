import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { removeScene, updateScene } from '../src/ast/scene-edit';
import { sceneChangeFromFlags } from '../src/stages/spec-tools';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await demo.scene('details', null, { ai: 'show the details', padMs: 800 });",
  "  await page.getByRole('link', { name: 'Details' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

function specFile(text: string = SPEC): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-scene-'));
  const file = path.join(dir, 'demo-a.spec.ts');
  fs.writeFileSync(file, text);
  return file;
}

const lineOf = (file: string, id: string): string | undefined =>
  fs.readFileSync(file, 'utf8').split('\n').find((l) => l.includes(`demo.scene('${id}'`));

describe('updateScene', () => {
  it('sets the narration and keeps the other options', () => {
    const file = specFile();
    updateScene(file, 'details', { narration: "Here's the detail view." });
    expect(lineOf(file, 'details')).toBe("  await demo.scene('details', 'Here\\'s the detail view.', { padMs: 800, ai: 'show the details' });");
  });

  it('adds and clears options, renames, and makes a scene silent', () => {
    const file = specFile();
    updateScene(file, 'intro', { caption: 'Open it', tts: 'Open the ap', offsetMs: 200 });
    expect(lineOf(file, 'intro')).toBe("  await demo.scene('intro', 'Open the app.', { caption: 'Open it', tts: 'Open the ap', offsetMs: 200 });");
    updateScene(file, 'intro', { id: 'start', narration: null, caption: null, tts: null, offsetMs: null });
    expect(lineOf(file, 'start')).toBe("  await demo.scene('start');");
    expect(lineOf(file, 'intro')).toBeUndefined();
  });

  it('leaves every other line untouched', () => {
    const file = specFile();
    updateScene(file, 'intro', { narration: 'Start here.' });
    const before = SPEC.split('\n');
    const after = fs.readFileSync(file, 'utf8').split('\n');
    expect(after.filter((l, i) => l !== before[i])).toEqual(["  await demo.scene('intro', 'Start here.');"]);
  });

  it('refuses unknown scenes, taken ids, empty text and dry runs write nothing', () => {
    const file = specFile();
    expect(() => updateScene(file, 'nope', { narration: 'x' })).toThrow(/scene "nope" not found/);
    expect(() => updateScene(file, 'intro', { id: 'details' })).toThrow(/already exists/);
    expect(() => updateScene(file, 'intro', { id: 'Bad_Id' })).toThrow(/kebab-case/);
    expect(() => updateScene(file, 'intro', { narration: '  ' })).toThrow(/narration is empty/);
    const result = updateScene(file, 'intro', { narration: 'Dry.' }, { dryRun: true });
    expect(result.text).toContain("demo.scene('intro', 'Dry.')");
    expect(fs.readFileSync(file, 'utf8')).toBe(SPEC);
  });

  it('refuses markers it cannot rewrite safely', () => {
    const file = specFile(SPEC.replace("{ ai: 'show the details', padMs: 800 }", "{ ai: { hint: 'x' } }"));
    expect(() => updateScene(file, 'details', { narration: 'x' })).toThrow(/option ai is not a plain string; edit it by hand/);
    const file2 = specFile(SPEC.replace("'Open the app.'", 'text'));
    expect(() => updateScene(file2, 'intro', { padMs: 100 })).toThrow(/narration is not a plain string; edit it by hand/);
  });
});

describe('removeScene', () => {
  it('removes the whole marker line and keeps the statements', () => {
    const file = specFile();
    removeScene(file, 'details');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toContain("demo.scene('details'");
    expect(text).toContain("  await page.getByRole('button', { name: 'Go' }).click();\n  await page.getByRole('link'");
  });
});

describe('sceneChangeFromFlags', () => {
  it('turns flags into a change', () => {
    expect(sceneChangeFromFlags({ narration: 'Hi.', padMs: '300', clear: 'caption, ai' })).toEqual({
      id: undefined,
      narration: 'Hi.',
      caption: null,
      tts: undefined,
      padMs: 300,
      offsetMs: undefined,
      ai: null,
    });
    expect(sceneChangeFromFlags({ silent: true }).narration).toBeNull();
  });

  it('refuses contradictions, bad numbers, unknown names and empty changes', () => {
    expect(() => sceneChangeFromFlags({ narration: 'x', silent: true })).toThrow(/only one of --narration and --silent/);
    expect(() => sceneChangeFromFlags({ padMs: '1.5' })).toThrow(/--pad-ms must be a whole number/);
    expect(() => sceneChangeFromFlags({ clear: 'speed' })).toThrow(/unknown option "speed"/);
    expect(() => sceneChangeFromFlags({ caption: 'x', clear: 'caption' })).toThrow(/do not also set it/);
    expect(() => sceneChangeFromFlags({})).toThrow(/nothing to change/);
  });

  it('turns the automatic zoom of a scene off and back on', () => {
    const file = specFile();
    updateScene(file, 'intro', { zoom: false });
    expect(lineOf(file, 'intro')).toBe("  await demo.scene('intro', 'Open the app.', { zoom: false });");
    updateScene(file, 'intro', { caption: 'Hi' });
    expect(lineOf(file, 'intro')).toBe("  await demo.scene('intro', 'Open the app.', { caption: 'Hi', zoom: false });");
    updateScene(file, 'intro', { zoom: null });
    expect(lineOf(file, 'intro')).toBe("  await demo.scene('intro', 'Open the app.', { caption: 'Hi' });");
  });

  it('reads --zoom on and off', () => {
    expect(sceneChangeFromFlags({ zoom: 'off' })).toEqual({ zoom: false });
    expect(sceneChangeFromFlags({ zoom: 'on' })).toEqual({ zoom: null });
    expect(sceneChangeFromFlags({ clear: 'zoom' })).toEqual({ zoom: null });
    expect(() => sceneChangeFromFlags({ zoom: 'maybe' })).toThrow('--zoom must be on or off');
  });
});
