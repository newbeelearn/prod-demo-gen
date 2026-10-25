import { describe, it, expect } from 'vitest';
import {
  buildForceStyle,
  buildRenderArgs,
  buildVideoFilter,
  formatCommand,
  type RenderOptions,
} from '../src/render/args';

const style = {
  fontName: 'Arial',
  fontSize: 24,
  primaryColour: '&H00FFFFFF',
  outlineColour: '&H00000000',
  borderStyle: 1,
  marginV: 40,
};

const base: RenderOptions = {
  video: 'video.webm',
  audio: 'narration.wav',
  subtitles: 'captions.srt',
  output: 'demo.mp4',
  totalMs: 12340,
  fps: 30,
  width: 1280,
  height: 800,
  draft: false,
  style,
};

const valueOf = (args: string[], flag: string): string => args[args.indexOf(flag) + 1];
const STYLE =
  'FontName=Arial,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,MarginV=40,Alignment=2';

describe('video filter', () => {
  it('builds the force_style string', () => {
    expect(buildForceStyle(style)).toBe(STYLE);
  });

  it('chains fps and subtitles with the original size', () => {
    expect(buildVideoFilter(base)).toBe(
      `fps=30,subtitles=captions.srt:original_size=1280x800:force_style='${STYLE}'`,
    );
  });

  it('adds the scale step in draft mode', () => {
    expect(buildVideoFilter({ ...base, draft: true }).endsWith(',scale=640:-2')).toBe(true);
  });

  it('omits the subtitles filter when there are no captions', () => {
    expect(buildVideoFilter({ ...base, subtitles: null })).toBe('fps=30');
  });
});

describe('render args', () => {
  it('uses the inputs in order, maps video and audio, and cuts at the track length', () => {
    const args = buildRenderArgs(base);
    expect(args.slice(args.indexOf('-i'), args.indexOf('-i') + 4)).toEqual(['-i', 'video.webm', '-i', 'narration.wav']);
    expect(valueOf(args, '-t')).toBe('12.340');
    expect(args.join(' ')).toContain('-map 0:v:0 -map 1:a:0');
  });

  it('encodes H.264 yuv420p with AAC and faststart in normal mode', () => {
    const args = buildRenderArgs(base);
    expect(valueOf(args, '-c:v')).toBe('libx264');
    expect(valueOf(args, '-pix_fmt')).toBe('yuv420p');
    expect(valueOf(args, '-preset')).toBe('medium');
    expect(valueOf(args, '-crf')).toBe('20');
    expect(valueOf(args, '-c:a')).toBe('aac');
    expect(valueOf(args, '-movflags')).toBe('+faststart');
    expect(args[args.length - 1]).toBe('demo.mp4');
  });

  it('uses a fast preset and a high CRF in draft mode', () => {
    const args = buildRenderArgs({ ...base, draft: true, output: 'demo.draft.mp4' });
    expect(valueOf(args, '-preset')).toBe('ultrafast');
    expect(valueOf(args, '-crf')).toBe('32');
    expect(args[args.length - 1]).toBe('demo.draft.mp4');
  });
});

describe('formatCommand', () => {
  it('quotes only the arguments that need it', () => {
    expect(formatCommand(['-vf', 'a b', 'x'])).toBe("ffmpeg -vf 'a b' x");
    expect(formatCommand(["it's"])).toBe("ffmpeg 'it'\\''s'");
  });
});
