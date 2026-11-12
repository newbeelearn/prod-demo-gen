import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { applyEdits } from '../src/ast/apply';
import { EditSchema, markerStatement, validateEdits } from '../src/ast/edits';

describe('ai hint in edits', () => {
  it('writes a marker with only an ai hint, and with a narration', () => {
    expect(markerStatement({ insertBefore: 1, id: 'filter-pages', ai: 'Search the pages.' })).toBe(
      "await demo.scene('filter-pages', null, { ai: 'Search the pages.' });",
    );
    expect(markerStatement({ insertBefore: 1, id: 'x', narration: 'Hello there.', ai: 'hint' })).toBe(
      "await demo.scene('x', 'Hello there.', { ai: 'hint' });",
    );
  });

  it('writes the hint after the other options and escapes quotes', () => {
    expect(markerStatement({ insertBefore: 1, id: 'x', caption: 'Cap', ai: "It's a hint" })).toBe(
      "await demo.scene('x', null, { caption: 'Cap', ai: 'It\\'s a hint' });",
    );
  });

  it('accepts the field and rejects an empty hint', () => {
    expect(EditSchema.safeParse({ insertBefore: 0, id: 'a', ai: 'hint' }).success).toBe(true);
    expect(validateEdits([{ insertBefore: 0, id: 'a', ai: '  ' }], 3, [])).toEqual(['edit 1 ("a"): ai is empty']);
  });

  it('pdg apply inserts the marker before the statement', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-edits-ai-'));
    const file = path.join(dir, 'a.spec.ts');
    fs.writeFileSync(
      file,
      [
        "import { test } from '../../src/demo-fixture';",
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.goto('http://x/');",
        "  await page.getByRole('button', { name: 'Go' }).click();",
        '  await demo.end();',
        '});',
        '',
      ].join('\n'),
    );
    const result = applyEdits(file, [{ insertBefore: 1, id: 'pick', ai: 'Pick the dates.' }], { dryRun: true });
    const lines = result.text.split('\n');
    const marker = lines.indexOf("  await demo.scene('pick', null, { ai: 'Pick the dates.' });");
    expect(marker).toBeGreaterThan(-1);
    expect(lines[marker + 1]).toBe("  await page.getByRole('button', { name: 'Go' }).click();");
  });
});
