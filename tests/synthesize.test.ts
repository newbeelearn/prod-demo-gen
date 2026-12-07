import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { MockProvider, mockDurationMs } from '../src/tts/mock-provider';
import type { TtsProvider, TtsRequest } from '../src/tts/provider';
import { formatSynthesizeTable, synthesizeStage } from '../src/stages/synthesize';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  resolveConfig,
  type NarrationScene,
} from '../src/schemas/index';

class CountingProvider implements TtsProvider {
  calls: string[] = [];
  private inner = new MockProvider();
  async synthesize(req: TtsRequest): Promise<Buffer> {
    this.calls.push(req.text);
    return this.inner.synthesize(req);
  }
}

const config = resolveConfig({});

function scene(id: string, order: number, narration: string | null, tts: string | null = null): NarrationScene {
  return { id, order, narration, caption: null, tts, padMs: null, offsetMs: 0 };
}

function writeNarration(root: string, scenes: NarrationScene[]): void {
  writeJson(path.join(buildDir('demo-a', root), 'narration.json'), NarrationFileSchema, {
    version: 1,
    demo: 'demo-a',
    scenes,
  });
}

function makeRoot(scenes: NarrationScene[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-synth-'));
  writeNarration(root, scenes);
  return root;
}

const standard = (): NarrationScene[] => [
  scene('one', 0, 'Hello there.'),
  scene('two', 1, 'Original text.', 'Spoken text.'),
  scene('three', 2, null),
];

describe('synthesizeStage', () => {
  it('synthesizes narrated scenes, skips silent ones, writes durations.json', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    const rows = await synthesizeStage('demo-a', { root, config, provider });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'new'], ['two', 'new']]);
    expect(provider.calls).toEqual(['Hello there.', 'Spoken text.']);
    const dir = buildDir('demo-a', root);
    expect(fs.existsSync(path.join(dir, 'audio', 'one.wav'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'audio', 'one.raw.wav'))).toBe(false);
    const d = readJson(path.join(dir, 'durations.json'), DurationsFileSchema);
    expect(Object.keys(d.scenes)).toEqual(['one', 'two']);
    expect(Math.abs(d.scenes.one.durationMs - mockDurationMs('Hello there.'))).toBeLessThan(100);
  });

  it('uses the cache on a second run', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const rows = await synthesizeStage('demo-a', { root, config, provider });
    expect(rows.map((r) => r.status)).toEqual(['cached', 'cached']);
    expect(provider.calls).toHaveLength(2);
  });

  it('re-synthesizes only the scene whose text changed', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const changed = standard();
    changed[0] = scene('one', 0, 'Hello again.');
    writeNarration(root, changed);
    const rows = await synthesizeStage('demo-a', { root, config, provider });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'new'], ['two', 'cached']]);
    expect(provider.calls).toHaveLength(3);
  });

  it('force re-synthesizes everything', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const rows = await synthesizeStage('demo-a', { root, config, provider, force: true });
    expect(rows.map((r) => r.status)).toEqual(['new', 'new']);
    expect(provider.calls).toHaveLength(4);
  });

  it('only re-synthesizes the requested scene and keeps the others untouched', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const changed = [scene('one', 0, 'Changed one.'), scene('two', 1, 'Changed two.'), scene('three', 2, null)];
    writeNarration(root, changed);
    const rows = await synthesizeStage('demo-a', { root, config, provider, only: 'one' });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'new'], ['two', 'cached']]);
    expect(provider.calls).toHaveLength(3);
  });

  it('applies pronunciations before synthesis', async () => {
    const root = makeRoot([scene('one', 0, 'Open GSC.')]);
    const provider = new CountingProvider();
    const cfg = resolveConfig({ pronunciations: { GSC: 'G S C' } });
    await synthesizeStage('demo-a', { root, config: cfg, provider });
    expect(provider.calls).toEqual(['Open G S C.']);
  });

  it('re-synthesizes when the audio processing settings change', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const cfg = resolveConfig({ audio: { trimSilence: false } });
    const rows = await synthesizeStage('demo-a', { root, config: cfg, provider });
    expect(rows.map((r) => r.status)).toEqual(['new', 'new']);
  });

  it('redo synthesizes the given scenes again and keeps the cache for the others', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const rows = await synthesizeStage('demo-a', { root, config, provider, redo: ['two'] });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'cached'], ['two', 'new']]);
    expect(provider.calls).toEqual(['Hello there.', 'Spoken text.', 'Spoken text.']);
    await expect(synthesizeStage('demo-a', { root, config, provider, redo: ['three'] })).rejects.toThrow(
      '--redo-audio: "three" is not a narrated scene (narrated: one, two)',
    );
  });

  it('fails clearly when narration.json is missing or --only is unknown', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-synth-'));
    await expect(synthesizeStage('demo-a', { root: empty, config })).rejects.toThrow(/pdg collect/);
    const root = makeRoot(standard());
    await expect(
      synthesizeStage('demo-a', { root, config, provider: new MockProvider(), only: 'three' }),
    ).rejects.toThrow(/not a narrated scene/);
  });
});

describe('formatSynthesizeTable', () => {
  it('prints a header and one aligned row per scene', () => {
    const table = formatSynthesizeTable([
      { id: 'load-data', chars: 47, durationMs: 2840, status: 'new' },
      { id: 'x', chars: 5, durationMs: 500, status: 'cached' },
    ]).split('\n');
    expect(table[0].split(/\s+/)).toEqual(['scene', 'chars', 'ms', 'status']);
    expect(table[1].split(/\s+/)).toEqual(['load-data', '47', '2840', 'new']);
    expect(table[2].split(/\s+/)).toEqual(['x', '5', '500', 'cached']);
  });
});