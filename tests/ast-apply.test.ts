import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { applyEdits } from '../src/ast/apply';
import { outlineSpec } from '../src/ast/outline';
import { fileHash } from '../src/ast/source';

function writeSpec(lines: string[], eol: string = '\n'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-apply-'));
  const file = path.join(dir, 'spec.ts');
  fs.writeFileSync(file, lines.join(eol) + eol);
  return file;
}

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

const RAW = [
  IMPORT,
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/');",
  "  await page.getByRole('button', { name: 'One' }).click();",
  "  await page.getByRole('button', { name: 'Two' }).click();",
  '});',
];
const RAW_TEXT = RAW.join('\n') + '\n';

describe('applyEdits', () => {
  it('inserts markers before the given statements and writes the file', () => {
    const file = writeSpec(RAW);
    const result = applyEdits(file, [
      { insertBefore: 0, id: 'intro', narration: 'Hello.' },
      { insertBefore: 2, id: 'second', narration: 'Second.' },
    ]);
    const expected = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('intro', 'Hello.');",
      "  await page.goto('http://localhost/');",
      "  await page.getByRole('button', { name: 'One' }).click();",
      "  await demo.scene('second', 'Second.');",
      "  await page.getByRole('button', { name: 'Two' }).click();",
      '});',
      '',
    ].join('\n');
    expect(result.inserted).toBe(2);
    expect(result.text).toBe(expected);
    expect(fs.readFileSync(file, 'utf8')).toBe(expected);
  });

  it('appends when insertBefore equals the statement count', () => {
    const { text } = applyEdits(writeSpec(RAW), [{ insertBefore: 3, id: 'outro', narration: 'Bye.' }]);
    expect(text).toContain("  await demo.scene('outro', 'Bye.');\n});");
  });

  it('keeps the given order for edits at the same position', () => {
    const { text } = applyEdits(writeSpec(RAW), [
      { insertBefore: 1, id: 'first' },
      { insertBefore: 1, id: 'second' },
    ]);
    const lines = text.split('\n');
    const first = lines.findIndex((l) => l.includes("scene('first')"));
    const second = lines.findIndex((l) => l.includes("scene('second')"));
    expect(second).toBe(first + 1);
  });

  it('never changes existing text (only marker lines are added)', () => {
    const { text } = applyEdits(writeSpec(RAW), [
      { insertBefore: 0, id: 'a', narration: 'One.' },
      { insertBefore: 1, id: 'b', narration: 'Two.', caption: 'Cap' },
      { insertBefore: 3, id: 'c' },
    ]);
    const withoutMarkers = text
      .split('\n')
      .filter((line) => !line.trim().startsWith('await demo.scene('))
      .join('\n');
    expect(withoutMarkers).toBe(RAW_TEXT);
  });

  it('adds demo to the callback parameters when it is missing', () => {
    const variants: [string, string][] = [
      ['{ page }', '{ page, demo }'],
      ['{ page, }', '{ page, demo }'],
      ['{}', '{ demo }'],
    ];
    for (const [before, after] of variants) {
      const lines = [IMPORT, '', `test('t', async (${before}) => {`, "  await page.goto('/');", '});'];
      const { text } = applyEdits(writeSpec(lines), [{ insertBefore: 0, id: 'intro' }]);
      expect(text).toContain(`test('t', async (${after}) => {`);
    }
  });

  it('rejects invalid edits with all messages and does not write the file', () => {
    const file = writeSpec(RAW);
    expect(() =>
      applyEdits(file, [
        { insertBefore: 9, id: 'a' },
        { insertBefore: 0, id: 'a', narration: ' ' },
      ]),
    ).toThrow(/beyond the end[\s\S]*scene id already exists[\s\S]*narration is empty/);
    expect(fs.readFileSync(file, 'utf8')).toBe(RAW_TEXT);
  });

  it('dry run returns the text and does not write', () => {
    const file = writeSpec(RAW);
    const result = applyEdits(file, [{ insertBefore: 0, id: 'intro' }], { dryRun: true });
    expect(result.text).toContain("await demo.scene('intro');");
    expect(fs.readFileSync(file, 'utf8')).toBe(RAW_TEXT);
  });

  it('counts existing markers as statements and rejects a duplicate id', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('intro', 'Hello.');",
      "  await page.goto('/');",
      '});',
    ];
    const file = writeSpec(lines);
    expect(() => applyEdits(file, [{ insertBefore: 0, id: 'intro' }])).toThrow(/scene id already exists/);
    const { text } = applyEdits(file, [{ insertBefore: 1, id: 'after-intro' }]);
    expect(text.split('\n').indexOf("  await demo.scene('after-intro');")).toBe(4);
  });

  it('follows the indentation of the file (four spaces and tabs)', () => {
    const four = [IMPORT, '', "test('t', async ({ page, demo }) => {", "    await page.goto('/');", '});'];
    expect(applyEdits(writeSpec(four), [{ insertBefore: 0, id: 'intro' }]).text).toContain(
      "\n    await demo.scene('intro');\n",
    );
    const tabs = [IMPORT, '', "test('t', async ({ page, demo }) => {", "\tawait page.goto('/');", '});'];
    expect(applyEdits(writeSpec(tabs), [{ insertBefore: 0, id: 'intro' }]).text).toContain(
      "\n\tawait demo.scene('intro');\n",
    );
  });

  it('puts a marker above own-line comments that are directly attached to the statement', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await page.goto('/');",
      "  // await page.getByRole('button', { name: 'Old' }).click();",
      "  await page.getByRole('button', { name: 'One' }).click();",
      '',
      '  // unrelated note',
      '',
      "  await page.getByRole('button', { name: 'Two' }).click();",
      '});',
    ];
    const { text } = applyEdits(writeSpec(lines), [
      { insertBefore: 1, id: 'a' },
      { insertBefore: 2, id: 'b' },
    ]);
    expect(text).toBe(
      [
        IMPORT,
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.goto('/');",
        "  await demo.scene('a');",
        "  // await page.getByRole('button', { name: 'Old' }).click();",
        "  await page.getByRole('button', { name: 'One' }).click();",
        '',
        '  // unrelated note',
        '',
        "  await demo.scene('b');",
        "  await page.getByRole('button', { name: 'Two' }).click();",
        '});',
        '',
      ].join('\n'),
    );
  });

  it('resolves anchors, including the second occurrence of a repeated statement', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await page.getByRole('button', { name: 'Week' }).click();",
      "  await page.getByRole('button', { name: 'Day' }).click();",
      "  await page.getByRole('button', { name: 'Week' }).click();",
      '});',
    ];
    const file = writeSpec(lines);
    const { items } = outlineSpec(file);
    const { text } = applyEdits(file, [{ before: items[2].anchor, id: 'again' }]);
    expect(text.split('\n').slice(3, 7)).toEqual([
      "  await page.getByRole('button', { name: 'Week' }).click();",
      "  await page.getByRole('button', { name: 'Day' }).click();",
      "  await demo.scene('again');",
      "  await page.getByRole('button', { name: 'Week' }).click();",
    ]);
  });

  it('anchors keep working after earlier edits changed the file', () => {
    const file = writeSpec(RAW);
    const { items } = outlineSpec(file);
    applyEdits(file, [{ insertBefore: 0, id: 'intro' }]);
    const { text } = applyEdits(file, [{ before: items[2].anchor, id: 'later' }]);
    const lines = text.split('\n');
    const marker = lines.indexOf("  await demo.scene('later');");
    expect(lines[marker + 1]).toBe("  await page.getByRole('button', { name: 'Two' }).click();");
    expect(lines).toContain("  await demo.scene('intro');");
  });

  it('refuses an edit set that is based on an older version of the file', () => {
    const file = writeSpec(RAW);
    expect(() => applyEdits(file, [{ insertBefore: 0, id: 'a' }], { basedOn: 'deadbeef0000' })).toThrow(
      /changed since the outline/,
    );
    expect(fs.readFileSync(file, 'utf8')).toBe(RAW_TEXT);
    const ok = applyEdits(file, [{ insertBefore: 0, id: 'a' }], { basedOn: fileHash(RAW_TEXT), dryRun: true });
    expect(ok.inserted).toBe(1);
  });

  it('refuses to insert before a statement that shares its line with another statement', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await page.goto('/'); await page.click('x');",
      '});',
    ];
    expect(() => applyEdits(writeSpec(lines), [{ insertBefore: 1, id: 'a' }])).toThrow(/shares its line/);
  });

  it('keeps CRLF line endings', () => {
    const { text } = applyEdits(writeSpec(RAW, '\r\n'), [{ insertBefore: 0, id: 'x' }]);
    expect(text).toContain("  await demo.scene('x');\r\n");
    expect(/[^\r]\n/.test(text)).toBe(false);
  });
});
