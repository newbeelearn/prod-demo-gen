import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatOutline, outlineSpec } from '../src/ast/outline';
import { buildDir, readJson, writeJson } from '../src/io';
import { lintDemo, specIssues } from '../src/stages/lint';
import { NarrationFileSchema, resolveConfig } from '../src/schemas/index';

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

const SPEC = [
  IMPORT,
  '',
  "test('t', async ({ page, demo }) => {",
  "  demo.scene('a', 'x');",
  "  await demo.scene('b');",
  '  demo.wait(100);',
  '  await demo.wait(5);',
  '  demo.end();',
  '});',
];

const MESSAGE = (name: string): string => `${name}() is not awaited; add "await" in front of it`;

function makeRoot(spec: string[] | null): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-await-'));
  if (spec !== null) {
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec.join('\n') + '\n');
  }
  return root;
}

const specPath = (root: string): string => path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');

describe('missing await detection', () => {
  it('the outline flags bare demo calls and only those', () => {
    const { items } = outlineSpec(specPath(makeRoot(SPEC)));
    expect(items.map((i) => i.warning)).toEqual([
      MESSAGE('demo.scene'),
      undefined,
      MESSAGE('demo.wait'),
      undefined,
      MESSAGE('demo.end'),
    ]);
    expect(items[0].kind).toBe('statement');
  });

  it('formatOutline appends the warning', () => {
    const lines = formatOutline(outlineSpec(specPath(makeRoot(SPEC))).items).split('\n');
    expect(lines[0]).toMatch(/!! demo\.scene\(\) is not awaited; add "await" in front of it$/);
    expect(lines[1]).not.toContain('!!');
  });

  it('specIssues reports one issue per bare call and nothing for a clean or missing spec', () => {
    const issues = specIssues('demo-a', makeRoot(SPEC));
    expect(issues.map((i) => [i.code, i.scene])).toEqual([
      ['missing-await', 'line 4'],
      ['missing-await', 'line 6'],
      ['missing-await', 'line 8'],
    ]);
    const clean = [IMPORT, '', "test('t', async ({ page, demo }) => {", "  await demo.scene('a', 'x');", '});'];
    expect(specIssues('demo-a', makeRoot(clean))).toEqual([]);
    expect(specIssues('demo-a', makeRoot(null))).toEqual([]);
  });

  it('lintDemo includes the issues even in text-only mode', () => {
    const root = makeRoot(SPEC);
    writeJson(
      path.join(buildDir('demo-a', root), 'narration.json'),
      NarrationFileSchema,
      readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'narration.json'), NarrationFileSchema),
    );
    const issues = lintDemo('demo-a', { root, config: resolveConfig({}), textOnly: true });
    expect(issues.filter((i) => i.code === 'missing-await')).toHaveLength(3);
  });
});
