import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { findOverruns, formatRecordSummary } from '../src/stages/record';
import { TimelineFileSchema } from '../src/schemas/index';

const timeline = () => readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'timeline.json'), TimelineFileSchema);

describe('findOverruns', () => {
  it('reports nothing for the fixture timeline', () => {
    expect(findOverruns(timeline())).toEqual([]);
  });

  it('reports a scene whose audio ends after the scene ends', () => {
    const t = timeline();
    t.scenes[0].audioMs = 5000;
    expect(findOverruns(t)).toEqual(['load-data: audio ends 1760 ms after the scene ends']);
  });
});

describe('formatRecordSummary', () => {
  it('prints a header with scene count, preroll and the end time', () => {
    const lines = formatRecordSummary(timeline()).split('\n');
    expect(lines[0]).toBe('gsc-insight: 4 scenes, preroll 1200 ms, ends at 17190 ms');
    expect(lines).toHaveLength(5);
  });

  it('prints one line per scene with times and audio length', () => {
    const lines = formatRecordSummary(timeline()).split('\n');
    expect(lines[1]).toBe('  1. load-data  1200-4440 ms (audio 2840 ms)');
    expect(lines[4]).toBe('  4. outro  15190-17190 ms (audio 0 ms)');
  });
});
