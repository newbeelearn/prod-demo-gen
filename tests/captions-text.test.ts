import { describe, it, expect } from 'vitest';
import { mergeShortCues, splitIntoCues, wrapLines } from '../src/captions/text';

describe('wrapLines', () => {
  it('wraps greedily at the width', () => {
    expect(wrapLines('First, we load the four Search Console exports.', 42)).toEqual([
      'First, we load the four Search Console',
      'exports.',
    ]);
  });

  it('returns no lines for empty text', () => {
    expect(wrapLines('   ', 42)).toEqual([]);
  });

  it('puts a word longer than the width on its own line', () => {
    expect(wrapLines('a verylongwordhere b', 5)).toEqual(['a', 'verylongwordhere', 'b']);
  });
});

describe('splitIntoCues', () => {
  it('splits at sentence ends', () => {
    expect(splitIntoCues('Hello there. How are you today?', 42, 2)).toEqual([
      'Hello there.',
      'How are you today?',
    ]);
  });

  it('keeps a sentence that fits in the allowed lines as one cue', () => {
    expect(splitIntoCues('First, we load the four Search Console exports.', 42, 2)).toEqual([
      'First, we load the four Search Console exports.',
    ]);
  });

  it('splits a long sentence at clause boundaries', () => {
    expect(splitIntoCues('Open the menu, then pick the report, and export it.', 20, 1)).toEqual([
      'Open the menu,',
      'then pick the',
      'report,',
      'and export it.',
    ]);
  });

  it('falls back to splitting by words', () => {
    expect(splitIntoCues('one two three four five six', 10, 1)).toEqual(['one two', 'three four', 'five six']);
  });

  it('returns no cues for blank text', () => {
    expect(splitIntoCues('   ', 20, 2)).toEqual([]);
  });
});

describe('mergeShortCues', () => {
  const fitsAll = (t: string): boolean => t.length <= 84;

  it('merges a short first cue into the next one', () => {
    expect(
      mergeShortCues(['Hi.', 'Yes.', 'Okay then, let us begin the tour now.'], 6000, 800, fitsAll),
    ).toEqual(['Hi. Yes.', 'Okay then, let us begin the tour now.']);
  });

  it('prefers merging into the previous cue', () => {
    expect(mergeShortCues(['This is a long sentence.', 'Ok.'], 3000, 800, (t) => t.length <= 40)).toEqual([
      'This is a long sentence. Ok.',
    ]);
  });

  it('leaves a short cue alone when merging would not fit', () => {
    expect(mergeShortCues(['Hello there friend.', 'Ok.'], 2200, 800, (t) => t.length <= 20)).toEqual([
      'Hello there friend.',
      'Ok.',
    ]);
  });

  it('never merges a single cue', () => {
    expect(mergeShortCues(['Hi.'], 100, 800, fitsAll)).toEqual(['Hi.']);
  });
});
