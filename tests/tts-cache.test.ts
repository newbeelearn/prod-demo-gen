import { describe, it, expect } from 'vitest';
import { cacheKey, stableStringify, type CacheInput } from '../src/tts/cache';

const base: CacheInput = {
  text: 'Hello.',
  model: 'kokoro',
  voice: 'af_heart',
  speed: 1,
  format: 'wav',
  extra: { a: 1, b: 2 },
  processing: { trimSilence: true, loudnessLUFS: -16 },
};

describe('cacheKey', () => {
  it('is a stable 64-char hex digest', () => {
    expect(cacheKey(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(cacheKey(base)).toBe(cacheKey({ ...base }));
  });

  it('changes when text, model, voice, speed, format or extra change', () => {
    const k = cacheKey(base);
    expect(cacheKey({ ...base, text: 'Hello!' })).not.toBe(k);
    expect(cacheKey({ ...base, model: 'other' })).not.toBe(k);
    expect(cacheKey({ ...base, voice: 'bf_emma' })).not.toBe(k);
    expect(cacheKey({ ...base, speed: 1.2 })).not.toBe(k);
    expect(cacheKey({ ...base, format: 'mp3' })).not.toBe(k);
    expect(cacheKey({ ...base, extra: { a: 1, b: 3 } })).not.toBe(k);
  });

  it('ignores the key order of extra', () => {
    expect(cacheKey({ ...base, extra: { b: 2, a: 1 } })).toBe(cacheKey(base));
  });

  it('includes the audio processing settings', () => {
    expect(cacheKey({ ...base, processing: { trimSilence: false, loudnessLUFS: -16 } })).not.toBe(cacheKey(base));
    expect(cacheKey({ ...base, processing: { trimSilence: true, loudnessLUFS: -14 } })).not.toBe(cacheKey(base));
  });
});

describe('stableStringify', () => {
  it('sorts keys at every level', () => {
    expect(stableStringify({ b: { d: 1, c: [2, { z: 1, y: 2 }] }, a: null })).toBe(
      '{"a":null,"b":{"c":[2,{"y":2,"z":1}],"d":1}}',
    );
  });
});