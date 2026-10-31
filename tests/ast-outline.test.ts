import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compactText, formatOutline, outlineSpec, summarize } from '../src/ast/outline';
import { fileHash, hashText, parseSpec } from '../src/ast/source';

function writeSpec(lines: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ast-'));
  const file = path.join(dir, 'spec.ts');
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

const SPEC = [
  IMPORT,
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/');",
  "  await demo.scene('intro', 'Hello.');",
  "  await page.getByRole('button', { name: 'Refresh' }).click();",
  "  await page.getByRole('textbox', { name: 'Value' }).fill('tool');",
  '});',
];

const parse = (lines: string[]) => parseSpec(lines.join('\n') + '\n', 'spec.ts');

describe('outlineSpec', () => {
  it('lists the statements with index, line, kind, marker id, summary and anchor', () => {
    const { items } = outlineSpec(writeSpec(SPEC));
    expect(items.map((i) => [i.index, i.line, i.kind, i.markerId])).toEqual([
      [0, 4, 'statement', null],
      [1, 5, 'marker', 'intro'],
      [2, 6, 'statement', null],
      [3, 7, 'statement', null],
    ]);
    expect(items.map((i) => i.summary)).toEqual([
      'open "http://localhost/"',
      'marker "intro"',
      'click button "Refresh"',
      'fill textbox "Value" with "tool"',
    ]);
    for (const item of items) expect(item.anchor).toMatch(/^1:[0-9a-f]{6}$/);
  });

  it('formats one line per item', () => {
    const lines = formatOutline(outlineSpec(writeSpec(SPEC)).items).split('\n');
    expect(lines[0]).toMatch(/^\[0\] 1:[0-9a-f]{6} L4 open "http:\/\/localhost\/"$/);
    expect(lines[1]).toMatch(/^\[1\] 1:[0-9a-f]{6} L5 marker "intro"$/);
    expect(lines).toHaveLength(4);
  });

  it('gives repeated statements the same hash and increasing occurrence numbers', () => {
    const { items } = outlineSpec(
      writeSpec([
        IMPORT,
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.getByRole('button', { name: 'Week' }).click();",
        "  await page.getByRole('button', { name: 'Day' }).click();",
        "  await page.getByRole('button', { name: 'Week' }).click();",
        '});',
      ]),
    );
    expect(items[0].hash).toBe(items[2].hash);
    expect(items[0].hash).not.toBe(items[1].hash);
    expect(items[0].anchor.startsWith('1:')).toBe(true);
    expect(items[2].anchor.startsWith('2:')).toBe(true);
    expect(items[2].anchor.slice(2)).toBe(items[0].anchor.slice(2));
    expect(items[1].anchor.startsWith('1:')).toBe(true);
  });

  it('hashes ignore whitespace differences and the file hash follows the content', () => {
    expect(hashText('await  a(\n 1 );')).toBe(hashText('await a( 1 );'));
    expect(hashText('await a();')).not.toBe(hashText('await b();'));
    expect(fileHash('a')).not.toBe(fileHash('b'));
    expect(fileHash('a')).toHaveLength(12);
  });
});

describe('summarize', () => {
  it('describes common Playwright statements', () => {
    const cases: [string, string][] = [
      [
        "await page.locator('iframe[title=\"EZ GSC Insight\"]').contentFrame().getByRole('button', { name: 'Refresh' }).click();",
        'click button "Refresh"',
      ],
      [
        "await page.locator('iframe').contentFrame().getByRole('combobox').nth(1).selectOption('LIKE');",
        'select "LIKE" in combobox',
      ],
      ["await app.getByRole('checkbox', { name: 'Compare previous' }).check();", 'check checkbox "Compare previous"'],
      ["await page.locator('canvas').first().click({ position: { x: 177, y: 15 } });", 'click element "canvas"'],
      ["await page.getByLabel('Email').fill('a@b.c');", 'fill field "Email" with "a@b.c"'],
      [
        "await page.locator('input[type=\"file\"]').setInputFiles(['a.csv']);",
        'upload files to element "input[type=\\"file\\"]"',
      ],
    ];
    for (const [statement, expected] of cases) expect(summarize(statement)).toBe(expected);
  });

  it('falls back to the shortened source text for other statements', () => {
    expect(summarize("await expect(page.locator('#count')).toHaveText('Count: 1');")).toBe(
      "await expect(page.locator('#count')).toHaveText('Count: 1');",
    );
  });
});

describe('compactText', () => {
  it('collapses whitespace and truncates long text', () => {
    expect(compactText('a \n  b')).toBe('a b');
    expect(compactText('x'.repeat(30), 10)).toBe('xxxxxxx...');
  });
});

describe('parseSpec errors', () => {
  it('rejects a file without a test call', () => {
    expect(() => parse([IMPORT, 'const a = 1;'])).toThrow(/no test\(\.\.\.\) call/);
  });

  it('rejects a file with two tests', () => {
    expect(() =>
      parse([IMPORT, "test('a', async ({ page, demo }) => {});", "test('b', async ({ page, demo }) => {});"]),
    ).toThrow(/exactly one test\(\)/);
  });

  it('rejects a spec that does not import the demo fixture', () => {
    expect(() => parse(["import { test } from '@playwright/test';", "test('a', async ({ page }) => {});"])).toThrow(
      /demo fixture/,
    );
  });

  it('rejects a callback without a block body', () => {
    expect(() => parse([IMPORT, "test('a', async ({ page, demo }) => expect(1).toBe(1));"])).toThrow(/block body/);
  });

  it('rejects a file with a syntax error', () => {
    expect(() => parse([IMPORT, 'const = ;'])).toThrow(/cannot parse/);
  });
});
