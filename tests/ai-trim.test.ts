import { describe, it, expect } from 'vitest';
import { hardProblems, trimToSentences } from '../src/ai/checks';

const A = 'We open the date picker and choose a custom range for September.';
const B =
  'This lets us compare how the metrics changed against the previous period, spot SEO trends early, and decide which pages deserve new content or a quick refresh before the next reporting cycle.';

describe('trimToSentences', () => {
  it('keeps whole sentences that fit, and gives up when none fits or nothing is too long', () => {
    expect(trimToSentences(`${A} ${B}`, 100, 30)).toBe(A);
    expect(trimToSentences(`${A} ${B}`, 300, 30)).toBeNull();
    expect(trimToSentences(`${A} ${B}`, 60, 30)).toBeNull();
    expect(trimToSentences(B, 100, 30)).toBeNull();
    expect(trimToSentences(`${A} ${B}`, 100, 80)).toBeNull();
    expect(trimToSentences('Version 2.5% is up. And that is good for everyone watching this demo today.', 30, 10)).toBe(
      'Version 2.5% is up.',
    );
  });
});

describe('code rule', () => {
  const rules = { minChars: 30, maxChars: 220 };

  it('allows the plain word selector but still flags code talk', () => {
    expect(hardProblems('We open the date selector to define a timeframe for the report.', rules)).toEqual([]);
    for (const bad of [
      'We click the CSS selector for the button and apply it.',
      'We click the locator for the date range button and apply it.',
      'We open .btn-ghost and then apply the date range to the report.',
    ]) {
      expect(hardProblems(bad, rules).join(' ')).toContain('must not mention code');
    }
  });
});
