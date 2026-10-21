import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { NarrationFileSchema, DurationsFileSchema } from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const narration = () => readJson(fixture('narration.json'), NarrationFileSchema);
const durations = () => readJson(fixture('durations.json'), DurationsFileSchema);

describe('narration schema', () => {
  it('accepts the fixture', () => {
    expect(narration().scenes).toHaveLength(4);
  });

  it('allows null narration (silent scene)', () => {
    expect(narration().scenes[3].narration).toBeNull();
  });

  it('rejects a duplicate scene id', () => {
    const f = narration();
    f.scenes[1].id = f.scenes[0].id;
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a non-kebab-case id', () => {
    const f = narration();
    f.scenes[0].id = 'Load_Data';
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects an empty narration string', () => {
    const f = narration();
    f.scenes[0].narration = '';
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a negative offsetMs', () => {
    const f = narration();
    f.scenes[0].offsetMs = -1;
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a wrong version', () => {
    expect(NarrationFileSchema.safeParse({ ...narration(), version: 2 as unknown as 1 }).success).toBe(false);
  });
});

describe('durations schema', () => {
  it('accepts the fixture', () => {
    expect(Object.keys(durations().scenes)).toEqual(['load-data', 'date-range', 'page-filters']);
  });

  it('rejects a bad hash', () => {
    const f = durations();
    f.scenes['load-data'].hash = 'md5:abc';
    expect(DurationsFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects durationMs of 0', () => {
    const f = durations();
    f.scenes['load-data'].durationMs = 0;
    expect(DurationsFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a missing tts.voice', () => {
    const f = structuredClone(durations()) as Record<string, any>;
    delete f.tts.voice;
    expect(DurationsFileSchema.safeParse(f).success).toBe(false);
  });
});