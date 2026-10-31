import { describe, it, expect } from 'vitest';
import type { OutlineItem } from '../src/ast/outline';
import { scaffoldEdits } from '../src/ast/scaffold';

const item = (index: number, markerId: string | null = null): OutlineItem => ({
  index,
  line: index + 4,
  kind: markerId === null ? 'statement' : 'marker',
  markerId,
  text: 'x',
  summary: 'x',
  hash: 'a'.repeat(40),
  anchor: '1:aaaaaa',
});

describe('scaffoldEdits', () => {
  it('adds a marker before every Nth statement, starting with the first', () => {
    const items = [0, 1, 2, 3, 4].map((i) => item(i));
    expect(scaffoldEdits(items, 2)).toEqual([
      { insertBefore: 0, id: 'step-1' },
      { insertBefore: 2, id: 'step-2' },
      { insertBefore: 4, id: 'step-3' },
    ]);
  });

  it('an existing marker resets the count', () => {
    const items = [item(0), item(1), item(2, 'intro'), item(3), item(4)];
    expect(scaffoldEdits(items, 2)).toEqual([{ insertBefore: 0, id: 'step-1' }]);
  });

  it('does not add a first marker when the body starts with one', () => {
    expect(scaffoldEdits([item(0, 'intro'), item(1), item(2)], 5)).toEqual([]);
  });

  it('skips ids that already exist and rejects a bad --every', () => {
    expect(scaffoldEdits([item(0), item(1, 'step-1')], 3)).toEqual([{ insertBefore: 0, id: 'step-2' }]);
    expect(() => scaffoldEdits([item(0)], 0)).toThrow(/positive integer/);
  });
});
