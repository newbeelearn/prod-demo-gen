import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { probeAudio } from '../src/audio/probe-audio';
import { DEFAULT_CHECK_TEXT, formatTtsCheck, ttsCheck } from '../src/stages/tts-check';
import { MockProvider } from '../src/tts/mock-provider';
import type { TtsProvider, TtsRequest } from '../src/tts/provider';
import { makeToneWav } from '../src/tts/wav';
import { resolveConfig } from '../src/schemas/index';

const tmpRoot = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ttscheck-'));

class RecordingProvider implements TtsProvider {
  requests: TtsRequest[] = [];
  async synthesize(req: TtsRequest): Promise<Buffer> {
    this.requests.push(req);
    return makeToneWav(800);
  }
}

describe('probeAudio', () => {
  it('reads codec, sample rate, channels and duration', () => {
    const info = probeAudio(path.join(process.cwd(), 'fixtures', 'media', 'tone-2s.wav'));
    expect(info.codec).toBe('pcm_s16le');
    expect(info.sampleRate).toBe(24000);
    expect(info.channels).toBe(1);
    expect(info.durationMs).toBeGreaterThan(1990);
    expect(info.durationMs).toBeLessThan(2010);
  });
});

describe('ttsCheck', () => {
  it('reports the raw audio, the processed clip and the speaking rate', async () => {
    const root = tmpRoot();
    const result = await ttsCheck({
      root,
      config: resolveConfig({}),
      text: 'Hello world, this is a test.',
      provider: new MockProvider(),
    });
    expect(result.raw).toMatchObject({ codec: 'pcm_s16le', sampleRate: 24000, channels: 1 });
    expect(fs.existsSync(result.file)).toBe(true);
    expect(fs.existsSync(path.join(root, '.build', 'tts-check', 'raw.bin'))).toBe(true);
    expect(Math.abs(result.processedMs - 1680)).toBeLessThan(100);
    expect(result.msPerChar).toBeGreaterThan(55);
    expect(result.msPerChar).toBeLessThan(65);
    expect(result.lintMsPerChar).toBe(54);
  });

  it('applies pronunciations and the voice, model and speed overrides', async () => {
    const provider = new RecordingProvider();
    await ttsCheck({
      root: tmpRoot(),
      config: resolveConfig({ pronunciations: { GSC: 'G S C' }}),
      text: 'Open GSC.',
      voice: 'bf_emma',
      model: 'other-model',
      speed: 1.25,
      provider,
    });
    expect(provider.requests[0]).toMatchObject({
      text: 'Open G S C.',
      voice: 'bf_emma',
      model: 'other-model',
      speed: 1.25,
      format: 'wav',
    });
  });

  it('uses the built-in sentence when none is given', async () => {
    const provider = new RecordingProvider();
    await ttsCheck({ root: tmpRoot(), config: resolveConfig({}), provider });
    expect(provider.requests[0].text).toBe(DEFAULT_CHECK_TEXT);
  });

  it('shows the start of the response when it is not audio', async () => {
    const provider: TtsProvider = { synthesize: async () => Buffer.from('{"error":"no such voice"}') };
    await expect(ttsCheck({ root: tmpRoot(), config: resolveConfig({}), provider })).rejects.toThrow(
      /not audio that ffprobe can read[\s\S]*no such voice/,
    );
  });
});

describe('formatTtsCheck', () => {
  it('prints one line per fact', () => {
    const text = formatTtsCheck({
      baseURL: 'http://localhost:8880/v1',
      model: 'kokoro',
      voice: 'af_heart',
      speed: 1,
      text: 'Hello.',
      requestMs: 412,
      raw: { codec: 'pcm_s16le', sampleRate: 24000, channels: 1, durationMs: 700 },
      processedMs: 650,
      msPerChar: 108,
      lintMsPerChar: 54,
      file: '.build/tts-check/check.wav',
    });
    expect(text).toContain('model kokoro  voice af_heart  speed 1');
    expect(text).toContain('request:      412 ms');
    expect(text).toContain('pcm_s16le, 24000 Hz, 1 ch, 700 ms');
    expect(text).toContain('108 ms per character (lint.msPerChar is 54)');
  });
});
