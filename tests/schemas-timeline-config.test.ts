import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { TimelineFileSchema, ConfigSchema, resolveConfig } from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const timeline = () => readJson(fixture('timeline.json'), TimelineFileSchema);

describe('timeline schema', () => {
  it('accepts the fixture (including the silent scene)', () => {
    const t = timeline();
    expect(t.scenes).toHaveLength(4);
    expect(t.scenes[3].narrationStartMs).toBeNull();
  });

  it('rejects endMs < startMs', () => {
    const t = timeline();
    t.scenes[0].endMs = t.scenes[0].startMs - 1;
    expect(TimelineFileSchema.safeParse(t).success).toBe(false);
  });

  it('rejects overlapping scenes', () => {
    const t = timeline();
    t.scenes[1].startMs = t.scenes[0].endMs - 1;
    expect(TimelineFileSchema.safeParse(t).success).toBe(false);
  });

  it('rejects a zero video width', () => {
    const t = timeline();
    t.size.width = 0;
    expect(TimelineFileSchema.safeParse(t).success).toBe(false);
  });
});

describe('config schema', () => {
  it('fills every default from an empty object', () => {
    const c = resolveConfig({});
    expect(c.padMs).toBe(400);
    expect(c.slowMo).toBe(1000);
    expect(c.syncOffsetMs).toBe(0);
    expect(c.tts.model).toBe('kokoro');
    expect(c.tts.voice).toBe('af_heart');
    expect(c.tts.format).toBe('wav');
    expect(c.video).toEqual({ width: 1280, height: 800, fps: 30 });
    expect(c.captions.maxCharsPerLine).toBe(42);
    expect(c.captions.maxLines).toBe(2);
    expect(c.audio.loudnessLUFS).toBe(-16);
    expect(c.pronunciations).toEqual({});
  });

  it('keeps other defaults when one nested field is overridden', () => {
    const c = resolveConfig({ tts: { voice: 'bf_emma' } });
    expect(c.tts.voice).toBe('bf_emma');
    expect(c.tts.model).toBe('kokoro');
  });

  it('rejects a negative padMs', () => {
    expect(ConfigSchema.safeParse({ padMs: -1 }).success).toBe(false);
  });

  it('rejects tts.format other than wav', () => {
    expect(ConfigSchema.safeParse({ tts: { format: 'mp3' } }).success).toBe(false);
  });
});