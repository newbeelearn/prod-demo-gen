import { describe, it, expect } from 'vitest';
import { rowsFromBoxes } from '../src/runtime/observe-text';

const box = (text: string, top: number, left: number, height: number = 20) => ({ text, top, left, height });

describe('rowsFromBoxes', () => {
  it('joins boxes of one row from left to right', () => {
    expect(rowsFromBoxes([box('308,503', 101, 200), box('Blog', 100, 10), box('0', 102, 300)])).toBe('Blog | 308,503 | 0');
  });

  it('puts boxes of different rows on different lines, top to bottom', () => {
    expect(rowsFromBoxes([box('Tools', 130, 10), box('Blog', 100, 10), box('Total Clicks', 60, 10)])).toBe(
      'Total Clicks\nBlog\nTools',
    );
  });

  it('returns an empty string for no boxes', () => {
    expect(rowsFromBoxes([])).toBe('');
  });
});
