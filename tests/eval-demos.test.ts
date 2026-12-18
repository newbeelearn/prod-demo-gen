import { describe, it, expect, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { evalDemos, listEvalDemos, renderDemoEvalReport, type DemoEvalRow } from '../src/stages/eval-demos';

const root = process.cwd();
const failDir = path.join(root, 'demos', 'eval-fail-check');

describe('pdg eval demos', () => {
  afterAll(() => {
    fs.rmSync(failDir, { recursive: true, force: true });
    fs.rmSync(path.join(root, '.build', 'eval-fail-check'), { recursive: true, force: true });
  });

  it('reads the list of evals/demos.txt without comments and empty lines', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-evals-'));
    expect(listEvalDemos(tmp)).toEqual([]);
    fs.mkdirSync(path.join(tmp, 'evals'));
    fs.writeFileSync(path.join(tmp, 'evals', 'demos.txt'), '# demos\n\nshop-search\n  checkout  \n');
    expect(listEvalDemos(tmp)).toEqual(['shop-search', 'checkout']);
    expect(listEvalDemos(root)).toContain('gsc-insight');
  });

  it('records each demo on its own, and reports passed, failed (with the error code) and skipped', () => {
    fs.mkdirSync(failDir, { recursive: true });
    fs.writeFileSync(
      path.join(failDir, 'eval-fail-check.spec.ts'),
      [
        "import { test } from '../../src/demo-fixture';",
        "test('eval-fail-check', async ({ page, demo }) => {",
        "  await page.goto('data:text/html,<h1>Shop</h1>');",
        "  await demo.scene('open', 'Open the shop.');",
        "  await page.getByRole('button', { name: 'Missing' }).click({ timeout: 1000 });",
        '  await demo.end();',
        '});',
        '',
      ].join('\n'),
    );
    const rows = evalDemos(['pipeline-check', 'eval-fail-check', 'no-such-demo', 'Bad Name'], { root, draft: true });
    expect(rows.map((r) => [r.demo, r.state, r.code])).toEqual([
      ['pipeline-check', 'passed', null],
      ['eval-fail-check', 'failed', 'test-failed'],
      ['no-such-demo', 'skipped', null],
      ['Bad Name', 'skipped', null],
    ]);
    expect(rows[0].scenes).toBe(2);
    expect(rows[0].files).toEqual(['.build/pipeline-check/demo.draft.mp4']);
    expect(rows[0].videoMs).toBeGreaterThan(1000);
    expect(rows[1].error).toMatch(/^playwright exited with status 1/);
    expect(rows[2].error).toBe('no spec at demos/no-such-demo/no-such-demo.spec.ts');
  }, 240_000);

  it('writes a markdown report', () => {
    const row = (over: Partial<DemoEvalRow>): DemoEvalRow => ({
      demo: 'a',
      state: 'passed',
      code: null,
      error: null,
      scenes: 3,
      videoMs: 12345,
      files: [],
      warnings: [],
      seconds: 40.2,
      ...over,
    });
    const text = renderDemoEvalReport(
      [row({ warnings: ['review: scene "x": no chart'] }), row({ demo: 'b', state: 'failed', code: 'test-failed', error: 'a | b', videoMs: null, seconds: 3 })],
      { date: '2026-12-18', mock: true, draft: false },
    );
    expect(text).toContain('2026-12-18; speech: mock; full render');
    expect(text).toContain('| a | passed | 3 | 12.3 s | 40.2 s | warning: review: scene "x": no chart |');
    expect(text).toContain('| b | failed | 3 |  | 3 s | `test-failed` a \\| b |');
  });
});
