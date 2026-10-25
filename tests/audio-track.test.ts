import { describe, it, expect } from 'vitest';
import { mixTrack } from '../src/audio/track';

const constPcm = (samples: number, value: number): Buffer => {
  const b = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) b.writeInt16LE(value, i * 2);
  return b;
};
const at = (b: Buffer, sample: number): number => b.readInt16LE(sample * 2);

describe('mixTrack', () => {
  it('creates silence of the requested length', () => {
    const out = mixTrack([], 3000);
    expect(out.length).toBe(3 * 24000 * 2);
    expect(out.every((byte) => byte === 0)).toBe(true);
  });

  it('places a clip at the sample-exact position', () => {
    const out = mixTrack([{ startMs: 1234, pcm: constPcm(2400, 1000) }], 3000);
    const offset = 1234 * 24;
    expect(at(out, offset - 1)).toBe(0);
    expect(at(out, offset)).toBe(1000);
    expect(at(out, offset + 2399)).toBe(1000);
    expect(at(out, offset + 2400)).toBe(0);
  });

  it('adds overlapping clips and clamps to 16 bits', () => {
    const out = mixTrack(
      [
        { startMs: 0, pcm: constPcm(100, 30000) },
        { startMs: 0, pcm: constPcm(100, 30000) },
      ],
      1000,
    );
    expect(at(out, 0)).toBe(32767);
    expect(at(out, 100)).toBe(0);
  });

  it('truncates a clip that runs past the end', () => {
    const out = mixTrack([{ startMs: 2950, pcm: constPcm(2400, 1000) }], 3000);
    expect(out.length).toBe(3 * 24000 * 2);
    expect(at(out, 71999)).toBe(1000);
  });

  it('drops the part of a clip that starts before zero', () => {
    const out = mixTrack([{ startMs: -10, pcm: constPcm(2400, 1000) }], 3000);
    let nonZero = 0;
    for (let i = 0; i < 72000; i++) if (at(out, i) !== 0) nonZero++;
    expect(at(out, 0)).toBe(1000);
    expect(nonZero).toBe(2160);
  });
});
