import { describe, it, expect } from 'vitest';
import { matchScore, resolveTarget, suggestNames } from '../src/author/resolve';
import { parseSnapshot } from '../src/author/snapshot';

const viewport = { width: 1280, height: 800 };
const entries = parseSnapshot(
  [
    '- button "Last 30 Days" [ref=e1]',
    '- button "Apply" [ref=e2]',
    '- textbox "Search Pages..." [ref=e3]',
    '- textbox "Queries Search..." [ref=e4]',
    '- checkbox "Compare previous" [ref=e5]',
    '- combobox "Month" [ref=e6]',
    '- button "Apply" [ref=e7]',
    '- button "Go" [ref=e8]',
  ].join('\n'),
);
const ref = (action: 'click' | 'fill' | 'check', target: string): string | null =>
  resolveTarget(entries, action, target, viewport)?.entry.ref ?? null;

describe('matchScore', () => {
  it('scores exact, partial and unrelated names', () => {
    const [apply] = parseSnapshot('- button "Apply" [ref=e1]');
    expect(matchScore(apply, 'apply')).toBe(100);
    expect(matchScore(apply, 'Apply button')).toBeGreaterThan(40);
    expect(matchScore(apply, 'Download report')).toBe(0);
    const [go, search] = parseSnapshot('- button "Go" [ref=e1]\n- textbox "Search Pages..." [ref=e2]');
    expect(matchScore(go, 'go')).toBe(100);
    expect(matchScore(search, 'Search Pages')).toBe(100);
  });
});

describe('resolveTarget', () => {
  it('finds the element by its name, also when the plan adds words like box or checkbox', () => {
    expect(ref('fill', 'Search Pages')).toBe('e3');
    expect(ref('fill', 'Search Pages box')).toBe('e3');
    expect(ref('check', 'the Compare previous checkbox')).toBe('e5');
    expect(ref('click', 'Last 30 Days')).toBe('e1');
  });

  it('only considers elements the action fits, and gives up on weak matches', () => {
    expect(ref('fill', 'Apply')).toBeNull();
    expect(ref('click', 'Download report')).toBeNull();
    expect(ref('click', 'Search Pages')).toBe('e3');
  });

  it('uses the first of several equal matches and says so', () => {
    const result = resolveTarget(entries, 'click', 'Apply', viewport);
    expect(result?.entry.ref).toBe('e2');
    expect(result?.ambiguous).toBe(true);
    expect(resolveTarget(entries, 'click', 'Last 30 Days', viewport)?.ambiguous).toBe(false);
  });
});

describe('suggestNames', () => {
  it('lists the closest names the action can use, without duplicates', () => {
    expect(suggestNames(entries, 'fill', 'search', 2)).toEqual(['Search Pages...', 'Queries Search...']);
    expect(suggestNames(entries, 'click', 'apply', 3)[0]).toBe('Apply');
    expect(suggestNames(entries, 'click', 'apply', 10).filter((n) => n === 'Apply')).toHaveLength(1);
  });
});
