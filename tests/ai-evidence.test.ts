import { describe, it, expect } from 'vitest';
import { clipLine, diffText, trimText } from '../src/ai/evidence';

describe('diffText', () => {
  it('lists added and removed lines once each', () => {
    expect(diffText('A\nB\nC', 'A\nC\nD\nD', 20)).toEqual({ added: ['D'], removed: ['B'], truncated: false });
  });

  it('ignores whitespace and blank lines', () => {
    expect(diffText(' A \n\n B', 'A\nB', 20)).toEqual({ added: [], removed: [], truncated: false });
  });

  it('limits the lists and says when something was left out', () => {
    const after = Array.from({ length: 30 }, (_, i) => `new ${i}`).join('\n');
    const change = diffText('old 1\nold 2\nold 3', after, 5);
    expect(change.added).toHaveLength(5);
    expect(change.removed).toHaveLength(1);
    expect(change.truncated).toBe(true);
  });
});

describe('clipLine', () => {
  it('shortens long lines', () => {
    expect(clipLine('x'.repeat(130))).toBe('x'.repeat(117) + '...');
    expect(clipLine('short')).toBe('short');
  });
});

describe('trimText', () => {
  it('returns short text unchanged', () => {
    expect(trimText('abc', 10)).toBe('abc');
  });

  it('cuts at a line break when possible and marks the cut', () => {
    expect(trimText('line1\nline2\nline3', 14)).toBe('line1\nline2\n[...]');
    expect(trimText('x'.repeat(30), 10)).toBe('xxxxxxxxxx\n[...]');
  });
});
