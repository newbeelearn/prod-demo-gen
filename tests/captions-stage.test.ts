import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { captionsStage } from '../src/stages/captions';
import { TimelineFileSchema, resolveConfig } from '../src/schemas/index';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-cap-'));
  const timeline = readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'timeline.json'), TimelineFileSchema);
  writeJson(path.join(buildDir('gsc-insight', root), 'timeline.json'), TimelineFileSchema, timeline);
  return root;
}

const GOLDEN = [
  '1',
  '00:00:01,200 --> 00:00:04,040',
  'First, we load the four Search Console',
  'exports.',
  '',
  '2',
  '00:00:04,440 --> 00:00:08,540',
  'Choose a date range and compare it with',
  'the previous period.',
  '',
  '3',
  '00:00:09,390 --> 00:00:14,590',
  'Page filters let us focus on a group of',
  'pages, for example URLs containing "tool".',
  '',
].join('\n');

describe('captionsStage', () => {
  it('writes the golden SRT for the fixture timeline', () => {
    const root = makeRoot();
    const result = captionsStage('gsc-insight', { root, config: resolveConfig({}) });
    expect(result.cues).toHaveLength(3);
    expect(fs.readFileSync(result.file, 'utf8')).toBe(GOLDEN);
  });

  it('applies syncOffsetMs from the config', () => {
    const root = makeRoot();
    const result = captionsStage('gsc-insight', { root, config: resolveConfig({ syncOffsetMs: 100 }) });
    expect(fs.readFileSync(result.file, 'utf8').startsWith('1\n00:00:01,300 --> 00:00:04,140\n')).toBe(true);
  });

  it('fails clearly when timeline.json is missing', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-cap-'));
    expect(() => captionsStage('gsc-insight', { root: empty, config: resolveConfig({}) })).toThrow(/pdg record/);
  });
});
