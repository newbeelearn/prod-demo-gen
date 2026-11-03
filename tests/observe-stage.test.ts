import { describe, it, expect } from 'vitest';
import { formatObserveSummary } from '../src/stages/observe';
import type { ObserveFile } from '../src/schemas/index';

const state = (index: number, label: string, textChars: number, error: string | null = null) => ({
  index,
  label,
  url: 'http://x/',
  title: 'T',
  screenshot: `observe/0${index}-${label}.jpg`,
  text: `observe/0${index}-${label}.txt`,
  aria: null,
  textChars,
  error,
});

describe('formatObserveSummary', () => {
  it('prints one line per scene with ai, narration and text size change', () => {
    const file: ObserveFile = {
      version: 1,
      demo: 'demo-a',
      viewport: { width: 1280, height: 800 },
      states: [state(0, 'one', 100), state(1, 'two', 250, 'screenshot: boom'), state(2, 'end', 300)],
      scenes: [
        { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: null, before: 0, after: 1 },
        { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'x' }, before: 1, after: 2 },
      ],
    };
    const lines = formatObserveSummary(file).split('\n');
    expect(lines[0]).toBe('demo-a: 2 scenes, 3 states captured');
    expect(lines[1]).toBe('  1. one  ai no  narration yes  page text 100 -> 250 chars  (capture problems, see observe.json)');
    expect(lines[2]).toBe('  2. two  ai yes  narration no  page text 250 -> 300 chars  (capture problems, see observe.json)');
  });
});
