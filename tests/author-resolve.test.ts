import { describe, it, expect } from 'vitest';
import { isRoleWord, matchOption, matchScore, parseTarget, resolveTarget, suggestNames } from '../src/author/resolve';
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

describe('targets copied from the list', () => {
  it('takes the name out of a copied line and remembers the role', () => {
    expect(parseTarget('checkbox "Compare previous"')).toEqual({ name: 'Compare previous', roles: ['checkbox', 'switch'] });
    expect(parseTarget(`"checkbox 'Compare previous'"`)).toEqual({ name: 'Compare previous', roles: ['checkbox', 'switch'] });
    expect(parseTarget('input "Start Date"')).toEqual({ name: 'Start Date', roles: ['textbox', 'searchbox', 'spinbutton'] });
    expect(parseTarget('Search Pages...')).toEqual({ name: 'Search Pages...', roles: null });
    expect(parseTarget('"Apply"')).toEqual({ name: 'Apply', roles: null });
    expect(parseTarget('Save "now"')).toEqual({ name: 'Save "now"', roles: null });
  });

  it('resolves a copied line, prefers the named role, and falls back when that role has no match', () => {
    expect(ref('check', 'checkbox "Compare previous"')).toBe('e5');
    expect(ref('click', 'button "Apply"')).toBe('e2');
    expect(ref('click', 'textbox "Last 30 Days"')).toBe('e1');
  });
});


describe('matchOption', () => {
  const months = ['January', 'February', 'September', 'October'];

  it('finds an option by its name, ignoring case, or by a unique prefix in either direction', () => {
    expect(matchOption(months, 'september')).toBe('September');
    expect(matchOption(months, 'Sep')).toBe('September');
    expect(matchOption(['Sep', 'Oct'], 'September')).toBe('Sep');
    expect(matchOption(months, 'Smarch')).toBeNull();
    expect(matchOption(['Jun', 'July'], 'Ju')).toBeNull();
    expect(matchOption(['Jul', 'July'], 'Jul')).toBe('Jul');
    expect(matchOption(months, '  ')).toBeNull();
  });

  it('knows a bare role word', () => {
    expect(isRoleWord('textbox')).toBe(true);
    expect(isRoleWord(' Button ')).toBe(true);
    expect(isRoleWord('Search Pages')).toBe(false);
  });
});

describe('numbers', () => {
  it('a number matches only the element with exactly that number', () => {
    const days = parseSnapshot(['- button "3" [ref=e1]', '- button "30" [ref=e2]', '- button "Last 30 Days" [ref=e3]'].join('\n'));
    const which = (target: string): string | null => resolveTarget(days, 'click', target, viewport)?.entry.ref ?? null;
    expect(which('30')).toBe('e2');
    expect(which('3')).toBe('e1');
    expect(which('button "30"')).toBe('e2');
    expect(which('Last 30 Days')).toBe('e3');
  });
});
