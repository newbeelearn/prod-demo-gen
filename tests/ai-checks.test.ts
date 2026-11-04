import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { contentWords, hardProblems, jaccard, narrationProblems, softProblems } from '../src/ai/checks';

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: 'GSC Insight',
  description: 'A tool for Search Console exports.',
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Custom Range..."', 'click button "Apply"'],
  ai: { hint: 'Pick the date range' },
  textAfter: 'Report\nSeptember 2026',
  change: { added: ['September 2026'], removed: ['Last 30 days'], truncated: false },
  facts: null,
  images: null,
  previous: [{ id: 'intro', narration: 'Welcome to the tool, where we explore Search Console data.' }],
};

const GOOD = 'We choose a custom date range and apply it, so the report covers September 2026.';

describe('hardProblems', () => {
  it('accepts a clean narration', () => {
    expect(hardProblems(GOOD, brief)).toEqual([]);
  });

  it('reports each violated rule', () => {
    const cases: [string, string][] = [
      ['Too short.', 'too short'],
      ['x'.repeat(230), 'too long'],
      ['First line of the narration here.\nSecond line of the narration.', 'one paragraph'],
      ['We pick the **date range** and apply it to the whole report.', 'markdown'],
      ['We pick the date range and apply it to the whole report \u{1F389}', 'emoji'],
      ['"We pick the date range and apply it to the whole report."', 'quotation marks'],
      ['We pick the date range, TODO: finish this sentence later on.', 'placeholders'],
      ['We click the locator for the date range button and apply it.', 'selectors'],
      ['We open .btn-ghost and then apply the date range to the report.', 'selectors'],
    ];
    for (const [text, expected] of cases) {
      expect(hardProblems(text, brief).join(' | '), text).toContain(expected);
    }
  });
});

describe('softProblems', () => {
  it('accepts a grounded narration', () => {
    expect(softProblems(GOOD, brief)).toEqual([]);
  });

  it('flags a narration that is not about the scene and numbers that are not in the scene information', () => {
    const off = softProblems('Everything here is calm and tidy, with 12 reports ready to read.', brief);
    expect(off).toContain('does not refer to anything from this scene');
    expect(off).toContain('mentions the number 12, which is not in the scene information');
  });

  it('flags a narration that repeats the previous one', () => {
    const same = softProblems('Welcome to the tool, where we explore Search Console range data.', brief);
    expect(same).toContain('starts like the previous narration');
    expect(same).toContain('is very similar to the previous narration');
  });
});

describe('helpers', () => {
  it('contentWords drops stop words, short words and numbers; jaccard compares sets', () => {
    expect(contentWords('The 12 date ranges and an ox')).toEqual(['date', 'ranges']);
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3);
    expect(jaccard(new Set(), new Set())).toBe(0);
    expect(narrationProblems(GOOD, brief)).toEqual({ hard: [], soft: [] });
  });
});
