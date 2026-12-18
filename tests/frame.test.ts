import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { displayUrl, frameImage, frameLayout, frameSvg, type FrameSettings } from '../src/render/frame';
import { buildFrameGraph, buildRenderArgs, type RenderOptions } from '../src/render/args';

const frame = (over: Partial<FrameSettings> = {}): FrameSettings => ({
  style: 'browser',
  preset: 'snow',
  padding: 48,
  radius: 14,
  shadow: true,
  ...over,
});

describe('frameLayout', () => {
  it('fits the page with its bar inside the padding, in even sizes', () => {
    expect(frameLayout(frame(), 1280, 800)).toEqual({
      width: 1280,
      height: 800,
      window: { x: 106, y: 48, width: 1068, height: 704 },
      bar: 36,
      content: { x: 106, y: 84, width: 1068, height: 668 },
    });
  });

  it('has no bar in the plain style', () => {
    const layout = frameLayout(frame({ style: 'plain', padding: 40 }), 1280, 800);
    expect(layout.bar).toBe(0);
    expect(layout.content).toEqual({ x: 64, y: 40, width: 1152, height: 720 });
  });

  it('refuses a padding that leaves no room', () => {
    expect(() => frameLayout(frame({ padding: 390 }), 1280, 800)).toThrow(/frame.padding 390/);
  });
});

describe('displayUrl', () => {
  it('shows host and path, a file by its name, nothing for a blank page', () => {
    expect(displayUrl('https://shop.test/cart/')).toBe('shop.test/cart/');
    expect(displayUrl('http://localhost:3000/')).toBe('localhost:3000');
    expect(displayUrl('file:///home/me/site/page.html')).toBe('page.html');
    expect(displayUrl('about:blank')).toBe('');
    expect(displayUrl(null)).toBe('');
  });
});

describe('frameSvg', () => {
  it('draws the background around a hole, the bar with the address and the shadow', () => {
    const svg = frameSvg(frame({ preset: 'ink' }), frameLayout(frame(), 1280, 800), 'https://shop.test/?a=1');
    expect(svg).toContain('stop-color="#0f172a"');
    expect(svg).toContain('clip-rule="evenodd"');
    expect(svg).toContain('fill="#1f2937"');
    expect(svg).toContain('>shop.test</text>');
    expect(svg).toContain('filter="url(#shadow)"');
  });

  it('uses frame.url and escapes it, or hides the address when it is empty', () => {
    const layout = frameLayout(frame(), 1280, 800);
    expect(frameSvg(frame({ url: 'a<b>&c' }), layout, null)).toContain('>a&lt;b&gt;&amp;c</text>');
    expect(frameSvg(frame({ url: '' }), layout, 'https://shop.test/')).not.toContain('<text');
    expect(frameSvg(frame({ background: '#123456', shadow: false }), layout, null)).toContain('fill="#123456"');
  });
});

describe('frame in the ffmpeg command', () => {
  const base: RenderOptions = {
    video: 'video.webm',
    audio: 'narration.wav',
    subtitles: 'captions.srt',
    output: 'demo.mp4',
    totalMs: 5000,
    fps: 30,
    width: 1280,
    height: 800,
    draft: false,
    style: { fontName: 'Arial', fontSize: 24, primaryColour: '&H00FFFFFF', outlineColour: '&H00000000', borderStyle: 1, marginV: 40 },
  };

  it('lays the page into the hole and draws the captions over everything', () => {
    const o = { ...base, camera: 'scale=w=1:h=1', frame: { image: 'frame-abc.png', content: { x: 115, y: 84, width: 1050, height: 656 } } };
    expect(buildFrameGraph(o)).toBe(
      "[0:v]fps=30,scale=w=1:h=1,scale=1050:656:flags=lanczos[page];color=c=black:s=1280x800:r=30[canvas];[canvas][page]overlay=x=115:y=84:shortest=1[under];[under][2:v]overlay=x=0:y=0:shortest=1,subtitles=captions.srt:original_size=1280x800:force_style='FontName=Arial,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,MarginV=40,Alignment=2'[v]",
    );
    const args = buildRenderArgs(o);
    expect(args.slice(args.indexOf('-loop'), args.indexOf('-loop') + 6)).toEqual(['-loop', '1', '-framerate', '30', '-i', 'frame-abc.png']);
    expect(args).toContain('[v]');
    expect(args).not.toContain('-vf');
  });

  it('keeps the plain command without a frame', () => {
    const args = buildRenderArgs(base);
    expect(args).toContain('-vf');
    expect(args).not.toContain('-filter_complex');
  });
});

describe('frameImage', () => {
  it('draws the picture once and reuses it while the SVG is the same', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-frame-'));
    const layout = frameLayout(frame(), 640, 400);
    const svg = frameSvg(frame(), layout, 'https://shop.test/');
    const name = frameImage(svg, 640, 400, dir);
    expect(name).toMatch(/^frame-[0-9a-f]{12}\.png$/);
    const png = fs.readFileSync(path.join(dir, name));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(640);
    const mtime = fs.statSync(path.join(dir, name)).mtimeMs;
    expect(frameImage(svg, 640, 400, dir)).toBe(name);
    expect(fs.statSync(path.join(dir, name)).mtimeMs).toBe(mtime);
    const other = frameImage(frameSvg(frame({ preset: 'ink' }), layout, null), 640, 400, dir);
    expect(fs.readdirSync(dir)).toEqual([other]);
  }, 60_000);
});
