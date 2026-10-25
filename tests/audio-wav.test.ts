import { describe, it, expect } from 'vitest';
import { encodeWav, parseWav } from '../src/audio/wav';
import { makeToneWav } from '../src/tts/wav';

const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

describe('parseWav', () => {
  it('reads the format and data of a tone wav', () => {
    const w = parseWav(makeToneWav(100));
    expect([w.sampleRate, w.channels, w.bitsPerSample]).toEqual([24000, 1, 16]);
    expect(w.data.length).toBe(4800);
  });

  it('skips extra chunks such as LIST', () => {
    const tone = makeToneWav(50);
    const list = Buffer.concat([Buffer.from('LIST', 'ascii'), u32(4), Buffer.from('abcd', 'ascii')]);
    const buf = Buffer.concat([tone.subarray(0, 36), list, tone.subarray(36)]);
    const w = parseWav(buf);
    expect(w.data.length).toBe(2400);
    expect(w.data.equals(tone.subarray(44))).toBe(true);
  });

  it('rejects data that is not a WAV file', () => {
    expect(() => parseWav(Buffer.from('hello world, this is not a wav'))).toThrow(/not a WAV/);
  });

  it('rejects non-PCM audio', () => {
    const t = Buffer.from(makeToneWav(10));
    t.writeUInt16LE(3, 20);
    expect(() => parseWav(t)).toThrow(/only PCM/);
  });
});

describe('encodeWav', () => {
  it('round-trips PCM data', () => {
    const pcm = parseWav(makeToneWav(20)).data;
    const parsed = parseWav(encodeWav(pcm, 24000));
    expect(parsed.sampleRate).toBe(24000);
    expect(parsed.data.equals(pcm)).toBe(true);
  });
});
