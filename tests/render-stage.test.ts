import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, writeJson } from '../src/io';
import { probeDurationMs } from '../src/audio/ffprobe';
import { renderStage } from '../src/stages/render';
import { makeToneWav } from '../src/tts/wav';
import { TimelineFileSchema, resolveConfig } from '../src/schemas/index';

const config = resolveConfig({});
const SRT = '1\n00:00:00,500 --> 00:00:02,500\nHello there.\n';

function makeRoot(narrationMs: number, srt: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-render-'));
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), 'fixtures', 'media', 'sample-20s.webm'), path.join(dir, 'video.webm'));
  fs.writeFileSync(path.join(dir, 'narration.wav'), makeToneWav(narrationMs));
  fs.writeFileSync(path.join(dir, 'captions.srt'), srt);
  writeJson(path.join(dir, 'timeline.json'), TimelineFileSchema, {
    version: 1,
    demo: 'demo-a',
    video: 'video.webm',
    size: { width: 1280, height: 800 },
    preRollMs: 0,
    scenes: [
      { id: 'one', startMs: 0, narrationStartMs: null, audioMs: 0, endMs: 1000, caption: null, text: null },
    ],
  });
  return root;
}

describe('renderStage', () => {
  it('dry run returns the command and writes nothing', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, SRT), config, dryRun: true });
    expect(result.ran).toBe(false);
    expect(result.command).toContain('ffmpeg');
    expect(result.command).toContain('subtitles=captions.srt');
    expect(result.command).toContain('-t 6.000');
    expect(fs.existsSync(result.file)).toBe(false);
  });

  it('renders a draft mp4 cut at the narration length', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, SRT), config, draft: true });
    expect(result.ran).toBe(true);
    expect(path.basename(result.file)).toBe('demo.draft.mp4');
    const ms = probeDurationMs(result.file);
    expect(ms).toBeGreaterThan(5750);
    expect(ms).toBeLessThan(6300);
  });

  it('never cuts later than the end of the video and warns', () => {
    const result = renderStage('demo-a', { root: makeRoot(25000, SRT), config, dryRun: true });
    expect(result.warnings).toHaveLength(1);
    expect(result.totalMs).toBeGreaterThan(19800);
    expect(result.totalMs).toBeLessThan(20100);
  });

  it('names the stage to run when an input is missing', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-render-'));
    fs.mkdirSync(buildDir('demo-a', root), { recursive: true });
    expect(() => renderStage('demo-a', { root, config, dryRun: true })).toThrow(/pdg record/);
    fs.copyFileSync(
      path.join(process.cwd(), 'fixtures', 'media', 'sample-20s.webm'),
      path.join(buildDir('demo-a', root), 'video.webm'),
    );
    expect(() => renderStage('demo-a', { root, config, dryRun: true })).toThrow(/pdg audio/);
  });

  it('skips the subtitles filter when captions.srt is empty', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, ''), config, dryRun: true });
    expect(result.command).not.toContain('subtitles');
  });

  it('keeps the previous video when ffmpeg fails', () => {
    const root = makeRoot(6000, SRT);
    const dir = buildDir('demo-a', root);
    fs.writeFileSync(path.join(dir, 'demo.mp4'), 'the last good video');
    const saved = process.env.PDG_FFMPEG;
    process.env.PDG_FFMPEG = 'false';
    try {
      expect(() => renderStage('demo-a', { root, config })).toThrow(/the previous demo\.mp4 is kept/);
    } finally {
      if (saved === undefined) delete process.env.PDG_FFMPEG;
      else process.env.PDG_FFMPEG = saved;
    }
    expect(fs.readFileSync(path.join(dir, 'demo.mp4'), 'utf8')).toBe('the last good video');
    expect(fs.existsSync(path.join(dir, 'demo.partial.mp4'))).toBe(false);
  });

  it('replaces the previous video when the render succeeds', () => {
    const root = makeRoot(3000, SRT);
    const dir = buildDir('demo-a', root);
    fs.writeFileSync(path.join(dir, 'demo.draft.mp4'), 'old');
    const result = renderStage('demo-a', { root, config, draft: true });
    expect(probeDurationMs(result.file)).toBeGreaterThan(2700);
    expect(fs.existsSync(path.join(dir, 'demo.draft.partial.mp4'))).toBe(false);
  });
});

describe('renderStage of another shape', () => {
  const format = (over: Record<string, unknown>) => resolveConfig({ outputs: { formats: [{ name: 'vertical', ...over }] } }).outputs.formats[0];

  it('crops the shape out of the recording, scales it and keeps the captions to its width', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, SRT), config, dryRun: true, format: format({}) });
    expect(path.relative(path.dirname(path.dirname(result.file)), result.file)).toBe(path.join('outputs', 'vertical.mp4'));
    expect(result.command).toContain('-i ../video.webm -i ../narration.wav');
    expect(result.command).toContain('crop=450:800,scale=720:1280:flags=lanczos,subtitles=../captions.srt:original_size=720x1280');
    expect(result.command).toContain('FontSize=8,');
    expect(result.command).toContain('vertical.partial.mp4');
  });

  it('puts the whole page on black for fit pad without a frame', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, SRT), config, dryRun: true, format: format({ name: 'square', aspect: '1:1', fit: 'pad' }) });
    expect(result.command).toContain('color=c=black:s=1280x1280');
    expect(result.command).toContain('[canvas][page]overlay=x=0:y=240:shortest=1,subtitles=');
    expect(result.command).not.toContain('-loop');
  });

  it('asks for the outputs stage when a format recorded again has no recording yet', () => {
    expect(() => renderStage('demo-a', { root: makeRoot(6000, SRT), config, dryRun: true, format: format({ mode: 'record' }) })).toThrow(
      /takes\/vertical\/video\.webm not found; run "pdg outputs demo-a"/,
    );
  });
});
