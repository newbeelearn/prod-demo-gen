import { describe, it, expect } from 'vitest';
import { outlineSource } from '../src/ast/outline';
import { realStatementCount, stitchChoices, stitchSource } from '../src/ast/stitch';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  "  await demo.scene('one', 'First.');",
  "  await page.getByRole('button', { name: 'A' }).click();",
  "  await demo.scene('two', 'Second.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  "  await page.getByRole('button', { name: 'C' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const ADJACENT = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  "  await demo.scene('a', 'A.');",
  "  await demo.scene('b', 'B.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const NO_GOTO = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const FILL = "await page.getByRole('textbox', { name: 'Q' }).fill('tool');";
const PRESS = "await page.getByRole('textbox', { name: 'Q' }).press('Enter');";
const RECORDED = [["await page.goto('http://x/');"], [FILL], [PRESS]];

describe('stitchSource', () => {
  it('append: before demo.end(), the recorded page.goto is left out', () => {
    const result = stitchSource(SPEC, RECORDED, { kind: 'append' }, 't.ts');
    expect(result).toMatchObject({ inserted: 2, removed: 0, droppedGoto: true });
    const lines = result.text.split('\n');
    const end = lines.indexOf('  await demo.end();');
    expect(lines.slice(end - 3, end)).toEqual([
      "  await page.getByRole('button', { name: 'C' }).click();",
      `  ${FILL}`,
      `  ${PRESS}`,
    ]);
  });

  it('after: at the end of the named scene', () => {
    const lines = stitchSource(SPEC, RECORDED, { kind: 'after', scene: 'one' }, 't.ts').text.split('\n');
    const two = lines.indexOf("  await demo.scene('two', 'Second.');");
    expect(lines.slice(two - 3, two)).toEqual([
      "  await page.getByRole('button', { name: 'A' }).click();",
      `  ${FILL}`,
      `  ${PRESS}`,
    ]);
  });

  it('replace: the statements of the scene are replaced, the marker and the rest stay', () => {
    const result = stitchSource(SPEC, RECORDED, { kind: 'replace', scene: 'two' }, 't.ts');
    expect(result).toMatchObject({ inserted: 2, removed: 2 });
    expect(result.text.split('\n').slice(6, 10)).toEqual([
      "  await demo.scene('two', 'Second.');",
      `  ${FILL}`,
      `  ${PRESS}`,
      '  await demo.end();',
    ]);
    expect(result.text).not.toContain("name: 'B'");
    expect(result.text).toContain("name: 'A'");
  });

  it('replace on a scene without statements only inserts', () => {
    const result = stitchSource(ADJACENT, RECORDED, { kind: 'replace', scene: 'a' }, 't.ts');
    expect(result.removed).toBe(0);
    expect(result.text.split('\n').slice(4, 8)).toEqual([
      "  await demo.scene('a', 'A.');",
      `  ${FILL}`,
      `  ${PRESS}`,
      "  await demo.scene('b', 'B.');",
    ]);
  });

  it('keeps the recorded page.goto when the spec does not open a page', () => {
    const result = stitchSource(NO_GOTO, RECORDED, { kind: 'append' }, 't.ts');
    expect(result.droppedGoto).toBe(false);
    expect(result.inserted).toBe(3);
    expect(result.text).toContain("  await page.goto('http://x/');");
  });

  it('explains an unknown scene and a recording without statements', () => {
    expect(() => stitchSource(SPEC, RECORDED, { kind: 'after', scene: 'nope' }, 't.ts')).toThrow(
      'scene "nope" not found (scenes: one, two)',
    );
    expect(() => stitchSource(SPEC, [["await page.goto('http://x/');"]], { kind: 'append' }, 't.ts')).toThrow(
      /nothing to insert/,
    );
  });

  it('indents the continuation lines of a multi-line statement relative to the first line', () => {
    const multi = [['await page', "  .getByRole('button')", '  .click();']];
    const lines = stitchSource(SPEC, multi, { kind: 'append' }, 't.ts').text.split('\n');
    const end = lines.indexOf('  await demo.end();');
    expect(lines.slice(end - 3, end)).toEqual(['  await page', "    .getByRole('button')", '    .click();']);
  });
});

describe('choices and counting', () => {
  it('lists the places and counts the real statements', () => {
    const items = outlineSource(SPEC, 't.ts').items;
    expect(realStatementCount(items)).toBe(3);
    expect(realStatementCount(outlineSource(NO_GOTO, 't.ts').items)).toBe(0);
    expect(stitchChoices(items).map((c) => c.label)).toEqual([
      'append before demo.end()',
      'after the scene "one"',
      'replace the statements of the scene "one"',
      'after the scene "two"',
      'replace the statements of the scene "two"',
    ]);
  });
});
