import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { parseWav } from '../src/audio/wav';
import { audioStage } from '../src/stages/audio';
import { makeToneWav } from '../src/tts/wav';
import { DurationsFileSchema, TimelineFileSchema, resolveConfig } from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const config = resolveConfig({ syncOffsetMs: 60 });
const CLIPS: [string, number][] = [
  ['load-data', 2840],
  ['date-range', 4100],
  ['page-filters', 5200],
];

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-audio-stage-'));
  const dir = buildDir('gsc-insight', root);
  writeJson(path.join(dir, 'timeline.json'), TimelineFileSchema, readJson(fixture('timeline.json'), TimelineFileSchema));
  writeJson(path.join(dir, 'durations.json'), DurationsFileSchema, readJson(fixture('durations.json'), DurationsFileSchema));
  fs.mkdirSync(path.join(dir, 'audio'), { recursive: true });
  for (const [id, ms] of CLIPS) fs.writeFileSync(path.join(dir, 'audio', `${id}.wav`), makeToneWav(ms));
  return root;
}

describe('audioStage', () => {
  it('builds a track as long as the last scene end plus the sync offset', () => {
    const result = audioStage('gsc-insight', { root: makeRoot(), config });
    expect(result.totalMs).toBe(17250);
    expect(result.clips).toBe(3);
    const wav = parseWav(fs.readFileSync(result.file));
    expect(wav.sampleRate).toBe(24000);
    expect(wav.data.length).toBe(17250 * 24 * 2);
  });

  it('places every clip at narrationStartMs + syncOffsetMs, sample-exact', () => {
    const result = audioStage('gsc-insight', { root: makeRoot(), config });
    const out = parseWav(fs.readFileSync(result.file)).data;
    const starts: [number, number][] = [
      [1260, 2840],
      [4500, 4100],
      [9450, 5200],
    ];
    for (const [startMs, ms] of starts) {
      const clip = parseWav(makeToneWav(ms)).data;
      const from = startMs * 24 * 2;
      expect(out.subarray(from, from + clip.length).equals(clip)).toBe(true);
    }
  });

  it('is silent between clips', () => {
    const result = audioStage('gsc-insight', { root: makeRoot(), config });
    const out = parseWav(fs.readFileSync(result.file)).data;
    expect(out.subarray(4100 * 24 * 2, 4500 * 24 * 2).every((byte) => byte === 0)).toBe(true);
  });

  it('fails when the audio changed after recording', () => {
    const root = makeRoot();
    const file = path.join(buildDir('gsc-insight', root), 'durations.json');
    const d = readJson(file, DurationsFileSchema);
    d.scenes['date-range'].durationMs = 4000;
    writeJson(file, DurationsFileSchema, d);
    expect(() => audioStage('gsc-insight', { root, config })).toThrow(/changed since recording/);
  });

  it('fails clearly when the timeline or the durations are missing', () => {
    const noTimeline = makeRoot();
    fs.rmSync(path.join(buildDir('gsc-insight', noTimeline), 'timeline.json'));
    expect(() => audioStage('gsc-insight', { root: noTimeline, config })).toThrow(/pdg record/);
    const noDurations = makeRoot();
    fs.rmSync(path.join(buildDir('gsc-insight', noDurations), 'durations.json'));
    expect(() => audioStage('gsc-insight', { root: noDurations, config })).toThrow(/pdg synthesize/);
  });
});
