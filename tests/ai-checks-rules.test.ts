import { describe, it, expect } from 'vitest';
import { hardProblems } from '../src/ai/checks';

const rules = { minChars: 30, maxChars: 220 };

describe('end of the narration', () => {
  it('flags text that stops in the middle of a sentence', () => {
    const cut = 'You see the data grouped by weeks, which helps you compare it with the noise of daily spikes. It';
    expect(hardProblems(cut, rules)).toContain('must end with a complete sentence (it ends without . ! or ?)');
  });

  it('accepts a sentence that ends with . ! ? or a closing quote', () => {
    for (const ok of [
      'We open the report and look at the numbers.',
      'We open the report and look at the numbers!',
      'Why does the number change when we group by week?',
      'We call this view "the weekly report."',
    ]) {
      expect(hardProblems(ok, rules)).toEqual([]);
    }
  });
});

describe('scripts', () => {
  it('flags English mixed with characters of another script', () => {
    const mixed = 'You see the filter appear, giving you a new way to sort by every\u5355\u4e00 region.';
    expect(hardProblems(mixed, rules)).toContain('mixes English with characters of another script');
    const cyrillic = 'You see the filter appear and the \u0444\u0438\u043b\u044c\u0442\u0440 narrows the table.';
    expect(hardProblems(cyrillic, rules)).toContain('mixes English with characters of another script');
  });

  it('does not flag English or text without any Latin letters', () => {
    expect(hardProblems('We open the report and look at the numbers.', rules).join(' ')).not.toContain('mixes');
    expect(hardProblems('\u6211\u4eec\u770b\u5230\u65e5\u671f\u8303\u56f4\u5df2\u7ecf\u66f4\u65b0\u3002', rules).join(' ')).not.toContain('mixes');
  });
});
