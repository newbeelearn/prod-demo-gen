import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { assertDemoName, specFile } from '../src/project';
import { formatCollectSummary } from '../src/stages/collect';
import { NarrationFileSchema } from '../src/schemas/index';

describe('project layout', () => {
  it('accepts kebab-case demo names', () => {
    expect(() => assertDemoName('gsc-insight')).not.toThrow();
  });

  it('rejects bad demo names', () => {
    expect(() => assertDemoName('GSC_Insight')).toThrow(/invalid demo name/);
    expect(() => assertDemoName('../evil')).toThrow(/invalid demo name/);
  });

  it('builds the spec path', () => {
    expect(specFile('gsc-insight', '/r')).toBe(path.join('/r', 'demos', 'gsc-insight', 'gsc-insight.spec.ts'));
  });
});

describe('formatCollectSummary', () => {
  it('lists scenes with char counts and marks silent scenes', () => {
    const f = readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'narration.json'), NarrationFileSchema);
    const first = f.scenes[0].narration as string;
    const lines = formatCollectSummary(f).split('\n');
    expect(lines[0]).toBe('gsc-insight: 4 scenes');
    expect(lines[1]).toBe(`  1. load-data (${first.length} chars)`);
    expect(lines[4]).toBe('  4. outro (silent)');
  });
});