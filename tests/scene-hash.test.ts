import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { sceneHash, speechText } from '../src/tts/scene-hash';
import { MockProvider } from '../src/tts/mock-provider';
import { synthesizeStage } from '../src/stages/synthesize';
import { DurationsFileSchema, NarrationFileSchema, resolveConfig } from '../src/schemas/index';

describe('scene-hash helpers', () => {
  it('speechText applies pronunciations and normalisation', () => {
    const c = resolveConfig({ pronunciations: { GSC: 'G S C' } });
    expect(speechText('Open  GSC\u2019s page', c)).toBe("Open G S C's page");
  });

  it('sceneHash has the sha256 format', () => {
    expect(sceneHash('Hello.', resolveConfig({}))).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('sceneHash changes with the voice and with the text', () => {
    const a = resolveConfig({});
    const b = resolveConfig({ tts: { voice: 'bf_emma' } });
    expect(sceneHash('Hello.', a)).not.toBe(sceneHash('Hello.', b));
    expect(sceneHash('Hello.', a)).not.toBe(sceneHash('Hello!', a));
  });

  it('matches the hash that synthesize stores', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-hash-'));
    const config = resolveConfig({ pronunciations: { GSC: 'G S C' } });
    writeJson(path.join(buildDir('demo-a', root), 'narration.json'), NarrationFileSchema, {
      version: 1,
      demo: 'demo-a',
      scenes: [
        { id: 'one', order: 0, narration: 'Open GSC.', caption: null, tts: null, padMs: null, offsetMs: 0 },
      ],
    });
    await synthesizeStage('demo-a', { root, config, provider: new MockProvider() });
    const d = readJson(path.join(buildDir('demo-a', root), 'durations.json'), DurationsFileSchema);
    expect(d.scenes.one.hash).toBe(sceneHash(speechText('Open GSC.', config), config));
  });
});
