import { describe, it, expect } from 'vitest';
import { median, parseScenePts } from '../src/calibration-detect';
import { formatCalibration } from '../src/stages/calibrate';

describe('parseScenePts', () => {
  it('extracts pts_time values as milliseconds', () => {
    const stderr = [
      '[Parsed_showinfo_1 @ 0x1] n:   0 pts:  49 pts_time:1.96 duration: 1',
      'something else',
      '[Parsed_showinfo_1 @ 0x1] n:   1 pts:  74 pts_time:2.96 duration: 1',
    ].join('\n');
    expect(parseScenePts(stderr)).toEqual([1960, 2960]);
  });
});

describe('median', () => {
  it('handles odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
  });

  it('rejects an empty list', () => {
    expect(() => median([])).toThrow(/empty/);
  });
});

describe('formatCalibration', () => {
  it('lists every run and the suggested value', () => {
    const text = formatCalibration({
      runs: [
        { flashTimelineMs: 1500, flashVideoMs: 1573, offsetMs: 73 },
        { flashTimelineMs: 1502, flashVideoMs: 1567, offsetMs: 65 },
      ],
      suggestedMs: 69,
    });
    expect(text).toContain('run 1: flash at 1500 ms (timeline), 1573 ms (video) -> offset 73 ms');
    expect(text).toContain('run 2:');
    expect(text).toContain('suggested syncOffsetMs: 69');
  });
});
