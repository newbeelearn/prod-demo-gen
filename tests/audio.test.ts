import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { probeDurationMs } from '../src/audio/ffprobe';
import { buildClipFilter, processClip } from '../src/audio/process';

const media = (name: string): string => path.join(process.cwd(), 'fixtures', 'media', name);
const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-audio-'));

describe('buildClipFilter', () => {
  it('trims silence at both ends, then normalises loudness and resamples', () => {
    const f = buildClipFilter({ trimSilence: true, loudnessLUFS: -16 });
    expect(f.split('silenceremove').length - 1).toBe(2);
    expect(f).toContain('loudnorm=I=-16');
    expect(f.endsWith('aresample=24000')).toBe(true);
  });

  it('skips trimming when disabled', () => {
    const f = buildClipFilter({ trimSilence: false, loudnessLUFS: -14 });
    expect(f).not.toContain('silenceremove');
    expect(f).toContain('loudnorm=I=-14');
  });
});

describe('ffprobe and processClip', () => {
  it('reads a duration in milliseconds', () => {
    const ms = probeDurationMs(media('tone-2s.wav'));
    expect(ms).toBeGreaterThan(1990);
    expect(ms).toBeLessThan(2010);
  });

  it('processes a clip and keeps roughly the same length', () => {
    const out = path.join(tmp(), 'out.wav');
    processClip(media('tone-1s.wav'), out, { trimSilence: true, loudnessLUFS: -16 });
    const ms = probeDurationMs(out);
    expect(ms).toBeGreaterThan(940);
    expect(ms).toBeLessThan(1060);
  });

  it('throws for a file that is not audio', () => {
    const bad = path.join(tmp(), 'bad.txt');
    fs.writeFileSync(bad, 'not audio');
    expect(() => probeDurationMs(bad)).toThrow();
  });
});