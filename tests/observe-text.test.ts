import { describe, it, expect } from 'vitest';
import { rowsFromBoxes } from '../src/runtime/observe-text';

const box = (text: string, top: number, left: number, width: number = 50, height: number = 20) => ({
  text,
  top,
  left,
  width,
  height,
});

describe('rowsFromBoxes', () => {
  it('joins separate boxes of one row from left to right with a separator', () => {
    expect(rowsFromBoxes([box('308,503', 101, 200), box('Blog', 100, 10), box('0', 102, 300, 10)])).toBe(
      'Blog | 308,503 | 0',
    );
  });

  it('puts boxes of different rows on different lines, top to bottom', () => {
    expect(rowsFromBoxes([box('Tools', 130, 10), box('Blog', 100, 10), box('Total Clicks', 60, 10)])).toBe(
      'Total Clicks\nBlog\nTools',
    );
  });

  it('returns an empty string for no boxes', () => {
    expect(rowsFromBoxes([])).toBe('');
  });

  it('joins fragments that touch each other without a separator', () => {
    expect(rowsFromBoxes([box('3', 100, 100, 9), box('%', 100, 109, 12), box('Next', 100, 300, 30)])).toBe('3% | Next');
    expect(rowsFromBoxes([box('-19.1', 100, 200, 36), box('% vs previous', 100, 236.5, 90)])).toBe('-19.1% vs previous');
  });
});
