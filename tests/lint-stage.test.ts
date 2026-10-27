import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { formatLint, lintDemo } from '../src/stages/lint';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  TimelineFileSchema,
  resolveConfig,
} from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const config = resolveConfig({});

function makeRoot(withDurations: boolean): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-lint-'));
  const dir = buildDir('gsc-insight', root);
  writeJson(path.join(dir, 'narration.json'), NarrationFileSchema, readJson(fixture('narration.json'), NarrationFileSchema));
  writeJson(path.join(dir, 'timeline.json'), TimelineFileSchema, readJson(fixture('timeline.json'), TimelineFileSchema));
  if (withDurations) {
    writeJson(path.join(dir, 'durations.json'), DurationsFileSchema, readJson(fixture('durations.json'), DurationsFileSchema));
  }
  return root;
}

describe('lintDemo', () => {
  it('reports stale audio for the fixture durations (fake hashes)', () => {
    const issues = lintDemo('gsc-insight', { root: makeRoot(true), config });
    expect(issues.map((i) => [i.code, i.scene])).toEqual([
      ['stale-audio', 'load-data'],
      ['stale-audio', 'date-range'],
      ['stale-audio', 'page-filters'],
    ]);
  });

  it('skips the audio checks when durations.json does not exist', () => {
    expect(lintDemo('gsc-insight', { root: makeRoot(false), config })).toEqual([]);
  });

  it('textOnly ignores audio and recording files', () => {
    expect(lintDemo('gsc-insight', { root: makeRoot(true), config, textOnly: true })).toEqual([]);
  });

  it('fails clearly when narration.json is missing', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-lint-'));
    expect(() => lintDemo('gsc-insight', { root: empty, config })).toThrow(/pdg collect/);
  });
});

describe('formatLint', () => {
  it('says so when there are no issues', () => {
    expect(formatLint([])).toBe('lint: no issues');
  });

  it('prints one line per warning and a count', () => {
    expect(formatLint([{ code: 'acronym', scene: 'one', message: 'msg' }])).toBe(
      'warning [acronym] one: msg\nlint: 1 warning',
    );
  });
});
