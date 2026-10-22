import { describe, it, expect } from 'vitest';
import { makeToneWav } from '../src/tts/wav';
import { MockProvider, mockDurationMs } from '../src/tts/mock-provider';

describe('makeToneWav', () => {
  it('writes a valid 24 kHz mono 16-bit PCM header and the right size', () => {
    const wav = makeToneWav(1000);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(48000);
    expect(wav.length).toBe(44 + 48000);
  });
});

describe('mock provider', () => {
  it('duration is 60 ms per character with a 500 ms floor', () => {
    expect(mockDurationMs('')).toBe(500);
    expect(mockDurationMs('a'.repeat(10))).toBe(600);
    expect(mockDurationMs('a'.repeat(100))).toBe(6000);
  });

  it('returns a wav of the matching size', async () => {
    const wav = await new MockProvider().synthesize({
      text: 'a'.repeat(20),
      voice: 'v',
      model: 'm',
      format: 'wav',
      speed: 1,
      extra: {},
    });
    expect(wav.length).toBe(44 + 2 * 24 * 1200);
  });
});