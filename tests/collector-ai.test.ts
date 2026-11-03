import { describe, it, expect } from 'vitest';
import { SceneCollector, normalizeAi } from '../src/runtime/collector';

describe('normalizeAi', () => {
  it('returns null when absent and turns a string into a hint', () => {
    expect(normalizeAi('x', undefined)).toBeNull();
    expect(normalizeAi('x', '  Show the page  ')).toEqual({ hint: 'Show the page' });
  });

  it('keeps and trims the given fields of an object', () => {
    expect(normalizeAi('x', { hint: ' a ', context: 'b', instructions: 'c ' })).toEqual({
      hint: 'a',
      context: 'b',
      instructions: 'c',
    });
    expect(normalizeAi('x', { context: 'only context' })).toEqual({ context: 'only context' });
  });

  it('rejects empty text and an object without any field', () => {
    expect(() => normalizeAi('x', '  ')).toThrow(/ai\.hint must be non-empty/);
    expect(() => normalizeAi('x', { hint: '' })).toThrow(/ai\.hint must be non-empty/);
    expect(() => normalizeAi('x', {})).toThrow(/ai needs at least one of hint, context, instructions/);
  });
});

describe('SceneCollector with ai', () => {
  it('accepts a valid ai option, rejects an invalid one, and does not store it in the narration file', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', null, { ai: 'What this scene shows' });
    expect(() => c.add('two', null, { ai: {} })).toThrow(/ai needs at least one/);
    expect(c.toFile().scenes).toEqual([
      { id: 'one', order: 0, narration: null, caption: null, tts: null, padMs: null, offsetMs: 0 },
    ]);
  });
});
