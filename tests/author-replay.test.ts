import { describe, it, expect } from 'vitest';
import { replayPlan } from '../src/author/replay';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  '  await page.goto("http://app.test/");',
  "  await demo.scene('open', 'We open it.');",
  "  await page.getByRole('button', { name: 'Open' }).click();",
  "  await demo.scene('filter', 'We filter.');",
  "  const box = page.getByRole('textbox') as any;",
  "  await box.fill('tool');",
  "  await demo.scene('wrap-up');",
  '  await demo.end();',
  '});',
  '',
].join('\n');

describe('replayPlan', () => {
  it('replays up to the start of the scene for replace, without the first page.goto', () => {
    const plan = replayPlan(SPEC, 'demo.spec.ts', { kind: 'replace', scene: 'filter' });
    expect(plan.point).toBe('the start of scene "filter"');
    expect(plan.statements).toBe(2);
    expect(plan.code).toBe("await demo.scene('open', 'We open it.');\nawait page.getByRole('button', { name: 'Open' }).click();");
  });

  it('replays to the end of the scene for after, with the TypeScript types taken out', () => {
    const plan = replayPlan(SPEC, 'demo.spec.ts', { kind: 'after', scene: 'filter' });
    expect(plan.point).toBe('the end of scene "filter"');
    expect(plan.statements).toBe(5);
    expect(plan.code).not.toContain(' as any');
    expect(plan.code).toContain("await box.fill('tool');");
  });

  it('replays everything before demo.end() for append', () => {
    const plan = replayPlan(SPEC, 'demo.spec.ts', { kind: 'append' });
    expect(plan.point).toBe('the end of the demo');
    expect(plan.statements).toBe(6);
    expect(plan.code).toContain("await demo.scene('wrap-up');");
    expect(plan.code).not.toContain('demo.end');
  });

  it('names the scenes when the scene does not exist', () => {
    expect(() => replayPlan(SPEC, 'demo.spec.ts', { kind: 'replace', scene: 'nope' })).toThrow(
      'scene "nope" not found (scenes: open, filter, wrap-up)',
    );
  });
});
