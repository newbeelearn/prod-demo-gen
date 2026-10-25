import { describe, it, expect } from 'vitest';
import { findToneOnsetMs } from '../src/audio/onset';
import { formatSyncReport } from '../src/stages/verify-sync';

describe('findToneOnsetMs', () => {
  it('finds the first loud sample', () => {
    const pcm = Buffer.alloc(24000 * 2);
    for (let i = 12000; i < 24000; i++) pcm.writeInt16LE(5000, i * 2);
    expect(findToneOnsetMs(pcm, 24000, 500)).toBe(500);
  });

  it('returns null for silence', () => {
    expect(findToneOnsetMs(Buffer.alloc(4800), 24000, 500)).toBeNull();
  });
});

describe('formatSyncReport', () => {
  it('reports PASS inside the tolerance', () => {
    const text = formatSyncReport({ flashVideoMs: 1600, toneOnsetMs: 1580, deltaMs: -20 });
    expect(text).toContain('flash in video at 1600 ms, tone starts at 1580 ms');
    expect(text).toContain('-20 ms -> PASS');
  });

  it('reports WARN outside the tolerance', () => {
    expect(formatSyncReport({ flashVideoMs: 1600, toneOnsetMs: 1680, deltaMs: 80 })).toContain('80 ms -> WARN');
  });
});
