import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { updateScene } from '../src/ast/scene-edit';
import { buildDir, writeJson } from '../src/io';
import { SceneCollector } from '../src/runtime/collector';
import { NarrationFileSchema, resolveConfig, type NarrationScene } from '../src/schemas/index';
import { sceneChangeFromFlags } from '../src/stages/spec-tools';
import { synthesizeStage } from '../src/stages/synthesize';
import { MockProvider } from '../src/tts/mock-provider';
import type { TtsProvider, TtsRequest } from '../src/tts/provider';
import { sceneHash } from '../src/tts/scene-hash';
import { sceneArgv } from '../src/ui/commands';

class VoiceProvider implements TtsProvider {
  calls: string[] = [];
  private inner = new MockProvider();
  async synthesize(req: TtsRequest): Promise<Buffer> {
    this.calls.push(`${req.voice}: ${req.text}`);
    return this.inner.synthesize(req);
  }
}

const config = resolveConfig({ tts: { voice: 'af_heart' } });

function writeNarration(root: string, scenes: NarrationScene[]): void {
  writeJson(path.join(buildDir('demo-a', root), 'narration.json'), NarrationFileSchema, { version: 1, demo: 'demo-a', scenes });
}

const scene = (id: string, order: number, narration: string, voice?: string): NarrationScene => ({
  id,
  order,
  narration,
  caption: null,
  tts: null,
  padMs: null,
  offsetMs: 0,
  ...(voice !== undefined ? { voice } : {}),
});

describe('a voice for one scene', () => {
  it('is kept by the collector only when it is given', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.', { voice: 'bf_emma' });
    c.add('two', 'World.');
    expect(c.toFile().scenes.map((s) => s.voice)).toEqual(['bf_emma', undefined]);
    expect(() => c.add('three', 'x', { voice: ' ' })).toThrow('voice must be non-empty text');
  });

  it('is used for that scene, and changing it re-synthesizes only that scene', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-voice-'));
    const provider = new VoiceProvider();
    writeNarration(root, [scene('one', 0, 'Hello.'), scene('two', 1, 'World.', 'bf_emma')]);
    await synthesizeStage('demo-a', { root, config, provider });
    expect(provider.calls).toEqual(['af_heart: Hello.', 'bf_emma: World.']);

    writeNarration(root, [scene('one', 0, 'Hello.'), scene('two', 1, 'World.', 'am_adam')]);
    const rows = await synthesizeStage('demo-a', { root, config, provider });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'cached'], ['two', 'new']]);
    expect(provider.calls[2]).toBe('am_adam: World.');
    expect(sceneHash('Hello.', config)).toBe(sceneHash('Hello.', config, 'af_heart'));
  });

  it('is an option of the marker that pdg scene sets and clears', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-voice-')), 'd.spec.ts');
    fs.writeFileSync(file, ["import { test } from '../../src/demo-fixture';", "test('t', async ({ page, demo }) => {", "  await demo.scene('intro', 'Hi.', { padMs: 300 });", '});', ''].join('\n'));
    updateScene(file, 'intro', sceneChangeFromFlags({ voice: 'bf_emma' }));
    expect(fs.readFileSync(file, 'utf8')).toContain("await demo.scene('intro', 'Hi.', { voice: 'bf_emma', padMs: 300 });");
    updateScene(file, 'intro', sceneChangeFromFlags({ clear: 'voice' }));
    expect(fs.readFileSync(file, 'utf8')).toContain("await demo.scene('intro', 'Hi.', { padMs: 300 });");
    expect(sceneArgv('d', 'intro', { voice: 'bf_emma', clear: ['caption'] })).toEqual(['scene', 'd', 'intro', '--voice=bf_emma', '--clear=caption']);
  });
});
