import { describe, it, expect } from 'vitest';
import { deepMerge } from '../src/deep-merge';

describe('deepMerge', () => {
  it('merges nested objects and keeps untouched keys', () => {
    expect(deepMerge({ tts: { voice: 'a', speed: 1 }, padMs: 400 }, { tts: { voice: 'b' } })).toEqual({
      tts: { voice: 'b', speed: 1 },
      padMs: 400,
    });
  });

  it('replaces arrays instead of merging them', () => {
    expect(deepMerge({ list: [1, 2, 3] }, { list: [9] })).toEqual({ list: [9] });
  });

  it('ignores an undefined override', () => {
    expect(deepMerge({ a: 1 }, undefined)).toEqual({ a: 1 });
    expect(deepMerge({ a: 1 }, { a: undefined })).toEqual({ a: 1 });
  });

  it('lets a primitive override replace an object', () => {
    expect(deepMerge({ a: { b: 1 } }, { a: 5 })).toEqual({ a: 5 });
  });

  it('does not mutate its inputs', () => {
    const base = { a: { b: 1 } };
    const override = { a: { c: 2 } };
    deepMerge(base, override);
    expect(base).toEqual({ a: { b: 1 } });
    expect(override).toEqual({ a: { c: 2 } });
  });
});
