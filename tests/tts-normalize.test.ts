import { describe, it, expect } from 'vitest';
import { applyPronunciations, normalizeSpeech } from '../src/tts/normalize';

describe('applyPronunciations', () => {
  it('replaces whole words only', () => {
    const dict = { GSC: 'G S C' };
    expect(applyPronunciations('Open GSC now. GSCx stays.', dict)).toBe('Open G S C now. GSCx stays.');
  });

  it('prefers the longest key', () => {
    const dict = { GSC: 'G S C', 'GSC Insight': 'G S C Insight' };
    expect(applyPronunciations('GSC Insight rocks', dict)).toBe('G S C Insight rocks');
  });

  it('treats $ in replacements literally', () => {
    expect(applyPronunciations('A b', { A: '$& x' })).toBe('$& x b');
  });

  it('leaves the text alone for an empty dictionary', () => {
    expect(applyPronunciations('Hello', {})).toBe('Hello');
  });
});

describe('normalizeSpeech', () => {
  it('converts smart quotes, dashes and ellipsis to ASCII', () => {
    expect(normalizeSpeech('\u201CHi\u201D \u2013 it\u2019s \u2014 ok\u2026')).toBe('"Hi" - it\'s - ok...');
  });

  it('collapses whitespace, trims, and applies pronunciations first', () => {
    expect(normalizeSpeech('  Open   GSC\u00A0now \n', { GSC: 'G S C' })).toBe('Open G S C now');
  });
});