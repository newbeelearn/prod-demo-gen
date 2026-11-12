import { describe, it, expect } from 'vitest';
import { isGotoStatement, recordedStatements } from '../src/ast/recorded';

const RECORDED = [
  "import { test, expect } from '@playwright/test';",
  '',
  "test('test', async ({ page }) => {",
  "  await page.goto('http://x/');",
  '  await page',
  "    .getByRole('button', { name: 'Go' })",
  '    .click();',
  "  const popupPromise = page.waitForEvent('popup');",
  '});',
  '',
].join('\n');

describe('recordedStatements', () => {
  it('returns the statements of the test body as lines, keeping the relative indentation', () => {
    expect(recordedStatements(RECORDED, 'r.ts')).toEqual([
      ["await page.goto('http://x/');"],
      ['await page', "  .getByRole('button', { name: 'Go' })", '  .click();'],
      ["const popupPromise = page.waitForEvent('popup');"],
    ]);
  });

  it('explains a file without exactly one test', () => {
    expect(() => recordedStatements('const a = 1;', 'r.ts')).toThrow('r.ts: no test(...) call found');
    expect(() =>
      recordedStatements("test('a', async ({ page }) => {});\ntest('b', async ({ page }) => {});", 'r.ts'),
    ).toThrow('r.ts: expected exactly one test(), found 2');
  });

  it('recognises the page opening', () => {
    expect(isGotoStatement(["await page.goto('http://x/');"])).toBe(true);
    expect(isGotoStatement(["await page.getByRole('button').click();"])).toBe(false);
    expect(isGotoStatement([])).toBe(false);
  });
});
