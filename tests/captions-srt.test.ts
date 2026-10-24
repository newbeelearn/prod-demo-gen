import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { buildCues, formatSrt, formatSrtTime, type CueOptions } from '../src/captions/srt';
import { TimelineFileSchema, type TimelineFile } from '../src/schemas/index';

const o: CueOptions = { maxCharsPerLine: 42, maxLines: 2, minCueMs: 800, syncOffsetMs: 0 };

const fixtureTimeline = () =>
  readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'timeline.json'), TimelineFileSchema);

function timelineOf(
  scenes: { narrationStartMs: number | null; audioMs: number; caption: string | null }[],
): TimelineFile {
  return {
    version: 1,
    demo: 'd',
    video: 'video.webm',
    size: { width: 1280, height: 800 },
    preRollMs: 0,
    scenes: scenes.map((s, i) => ({
      id: `scene-${i + 1}`,
      startMs: 0,
      narrationStartMs: s.narrationStartMs,
      audioMs: s.audioMs,
      endMs: 100000,
      caption: s.caption,
      text: s.caption,
    })),
  };
}

describe('formatSrtTime', () => {
  it('formats hours, minutes, seconds and milliseconds, clamping negatives', () => {
    expect(formatSrtTime(0)).toBe('00:00:00,000');
    expect(formatSrtTime(3723004)).toBe('01:02:03,004');
    expect(formatSrtTime(-20)).toBe('00:00:00,000');
  });
});

describe('formatSrt', () => {
  it('produces numbered blocks separated by blank lines', () => {
    const srt = formatSrt([
      { startMs: 1000, endMs: 2200, text: 'Hello there.' },
      { startMs: 2200, endMs: 4000, text: 'How are you today?' },
    ]);
    expect(srt).toBe(
      '1\n00:00:01,000 --> 00:00:02,200\nHello there.\n\n2\n00:00:02,200 --> 00:00:04,000\nHow are you today?\n',
    );
  });

  it('returns an empty string for no cues', () => {
    expect(formatSrt([])).toBe('');
  });
});

describe('buildCues', () => {
  it('builds the golden cues for the fixture timeline', () => {
    expect(buildCues(fixtureTimeline(), o)).toEqual([
      { startMs: 1200, endMs: 4040, text: 'First, we load the four Search Console\nexports.' },
      { startMs: 4440, endMs: 8540, text: 'Choose a date range and compare it with\nthe previous period.' },
      { startMs: 9390, endMs: 14590, text: 'Page filters let us focus on a group of\npages, for example URLs containing "tool".'},
    ]);
  });

  it('shifts every cue by syncOffsetMs', () => {
    const cues = buildCues(fixtureTimeline(), { ...o, syncOffsetMs: 60 });
    expect(cues.map((c) => [c.startMs, c.endMs])).toEqual([
      [1260, 4100],
      [4500, 8600],
      [9450, 14650],
    ]);
  });

  it('splits sentences and distributes the audio duration by character count', () => {
    const t = timelineOf([{ narrationStartMs: 1000, audioMs: 3000, caption: 'Hello there. How are you today?' }]);
    expect(buildCues(t, o)).toEqual([
      { startMs: 1000, endMs: 2200, text: 'Hello there.' },
      { startMs: 2200, endMs: 4000, text: 'How are you today?' },
    ]);
  });

  it('merges cues shorter than minCueMs', () => {
    const t = timelineOf([
      { narrationStartMs: 0, audioMs: 6000, caption: 'Hi. Yes. Okay then, let us begin the tour now.' },
    ]);
    expect(buildCues(t, o)).toEqual([
      { startMs: 0, endMs: 1067, text: 'Hi. Yes.' },
      { startMs: 1067, endMs: 6000, text: 'Okay then, let us begin the tour now.' },
    ]);
  });

  it('clamps times at zero with a negative syncOffsetMs', () => {
    const t = timelineOf([{ narrationStartMs: 20, audioMs: 1000, caption: 'Hi.' }]);
    expect(buildCues(t, { ...o, syncOffsetMs: -50 })).toEqual([{ startMs: 0, endMs: 970, text: 'Hi.' }]);
  });

  it('removes overlaps between scenes by shortening the earlier cue', () => {
    const t = timelineOf([
      { narrationStartMs: 0, audioMs: 3000, caption: 'Hello.' },
      { narrationStartMs: 2000, audioMs: 1000, caption: 'World.' },
    ]);
    expect(buildCues(t, o).map((c) => [c.startMs, c.endMs])).toEqual([
      [0, 2000],
      [2000, 3000],
    ]);
  });

  it('skips silent scenes and scenes without audio', () => {
    const t = timelineOf([
      { narrationStartMs: null, audioMs: 0, caption: null },
      { narrationStartMs: 500, audioMs: 0, caption: 'Hello.' },
    ]);
    expect(buildCues(t, o)).toEqual([]);
  });
});
