import { describe, it, expect } from 'vitest';
import { ffmpegBin, ffprobeBin } from '../src/media-tools';

describe('media tools', () => {
  it('uses the programs on PATH by default', () => {
    expect(ffmpegBin({})).toBe('ffmpeg');
    expect(ffprobeBin({ PDG_FFPROBE: ' ' })).toBe('ffprobe');
  });

  it('uses PDG_FFMPEG and PDG_FFPROBE when they are set', () => {
    expect(ffmpegBin({ PDG_FFMPEG: '/opt/ffmpeg/bin/ffmpeg' })).toBe('/opt/ffmpeg/bin/ffmpeg');
    expect(ffprobeBin({ PDG_FFPROBE: '/opt/ffmpeg/bin/ffprobe' })).toBe('/opt/ffmpeg/bin/ffprobe');
  });
});
