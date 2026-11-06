import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setNarrations } from '../src/ast/narration-edit';
import { markerDetails, parseSpec } from '../src/ast/source';

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

function writeSpec(markers: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-narr-'));
  const file = path.join(dir, 'spec.ts');
  const lines = [IMPORT, '', "test('t', async ({ page, demo }) => {", ...markers.map((m) => `  ${m}`), '});'];
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

const lineOf = (file: string, n: number): string => fs.readFileSync(file, 'utf8').split('\n')[3 + n];

describe('markerDetails', () => {
  it('tells the kinds of narration arguments apart', () => {
    const file = writeSpec([
      "await demo.scene('a');",
      "await demo.scene('b', null, { ai: 'x' });",
      "await demo.scene('c', undefined);",
      "await demo.scene('d', 'Text.');",
      'await demo.scene(\'e\', `Template.`);',
      "await demo.scene('f', someVariable);",
    ]);
    const spec = parseSpec(fs.readFileSync(file, 'utf8'), file);
    const kinds = spec.statements.map((s) => markerDetails(s)?.kind);
    expect(kinds).toEqual(['missing', 'null', 'null', 'string', 'string', 'other']);
    expect(markerDetails(spec.statements[3])?.value).toBe('Text.');
    expect(markerDetails(spec.statements[4])?.value).toBe('Template.');
  });
});

describe('setNarrations', () => {
  it('inserts a missing narration after the id', () => {
    const file = writeSpec(["await demo.scene('a');"]);
    setNarrations(file, [{ id: 'a', narration: 'We open the shop.' }]);
    expect(lineOf(file, 0)).toBe("  await demo.scene('a', 'We open the shop.');");
  });

  it('replaces null and TODO narrations and keeps every option untouched', () => {
    const file = writeSpec([
      "await demo.scene('a', null, { caption: 'Cap', ai: { hint: 'Show the shop', context: 'More.' } });",
      "await demo.scene('b', 'TODO: later', { padMs: 300, ai: 'Pay' });",
    ]);
    setNarrations(file, [
      { id: 'a', narration: 'We open the shop.' },
      { id: 'b', narration: 'Then we pay.' },
    ]);
    expect(lineOf(file, 0)).toBe(
      "  await demo.scene('a', 'We open the shop.', { caption: 'Cap', ai: { hint: 'Show the shop', context: 'More.' } });",
    );
    expect(lineOf(file, 1)).toBe("  await demo.scene('b', 'Then we pay.', { padMs: 300, ai: 'Pay' });");
  });

  it('quotes and collapses the text and leaves all other lines identical', () => {
    const file = writeSpec(["await demo.scene('a');", "await page.getByRole('button', { name: 'Pay' }).click();"]);
    const before = fs.readFileSync(file, 'utf8').split('\n');
    setNarrations(file, [{ id: 'a', narration: "It's a\n shop." }]);
    const after = fs.readFileSync(file, 'utf8').split('\n');
    expect(after[3]).toBe("  await demo.scene('a', 'It\\'s a shop.');");
    expect(after.filter((_, i) => i !== 3)).toEqual(before.filter((_, i) => i !== 3));
  });

  it('reports every problem and writes nothing', () => {
    const file = writeSpec(["await demo.scene('a', someVariable);", "await demo.scene('b');"]);
    const original = fs.readFileSync(file, 'utf8');
    expect(() =>
      setNarrations(file, [
        { id: 'a', narration: 'Text.' },
        { id: 'nope', narration: 'Text.' },
        { id: 'b', narration: '  ' },
        { id: 'b', narration: 'Again.' },
      ]),
    ).toThrow(/not a plain string[\s\S]*scene "nope" not found[\s\S]*narration is empty[\s\S]*given twice/);
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  });

  it('a dry run returns the text and does not write', () => {
    const file = writeSpec(["await demo.scene('a');"]);
    const original = fs.readFileSync(file, 'utf8');
    const result = setNarrations(file, [{ id: 'a', narration: 'We open the shop.' }], { dryRun: true });
    expect(result.text).toContain("await demo.scene('a', 'We open the shop.');");
    expect(result.changed).toEqual(['a']);
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  });

  it('edits several markers in one pass at the right places', () => {
    const file = writeSpec(["await demo.scene('a');", "await demo.scene('b', null);", "await demo.scene('c', 'Old.');"]);
    setNarrations(file, [
      { id: 'c', narration: 'Third.' },
      { id: 'a', narration: 'First.' },
      { id: 'b', narration: 'Second.' },
    ]);
    expect([0, 1, 2].map((n) => lineOf(file, n))).toEqual([
      "  await demo.scene('a', 'First.');",
      "  await demo.scene('b', 'Second.');",
      "  await demo.scene('c', 'Third.');",
    ]);
  });
});
