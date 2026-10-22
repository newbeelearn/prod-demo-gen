# prd-demo-gen — E2 Implementation Plan (TTS & synthesize)

**Scope:** TTS provider interface, OpenAI-compatible provider (Kokoro-FastAPI), offline mock provider, speech-text normalisation + pronunciations, cache key, ffprobe duration, per-clip silence trim + loudness normalisation, the `synthesize` stage and the real `pdg synthesize <demo>` command, Kokoro server setup doc.
**Exit criteria:** every narrated scene gets a playable `audio/<id>.wav` and an entry in `durations.json`; changing one narration line re-synthesises only that scene.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any file from E0/E1 unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, ffmpeg/ffprobe installed.

Prompts must be run in order. A human can start the Kokoro server (Prompt 1) in parallel; it is only needed for the final real run in the review gate. All tests use the mock provider or a local fake HTTP server, never the real Kokoro.

---

## Prompt 1: docs/kokoro-setup.md

**Context:** Documentation only. It records how to run the TTS server and how to smoke-test it. The Docker image name, port and endpoints below come from memory of the Kokoro-FastAPI project and have NOT been verified: if something differs, only `baseURL`, `model` and `voice` in `pdg.config.ts` change.
**Target File:** `docs/kokoro-setup.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# Kokoro TTS server (CPU, Docker)

The pipeline talks to any OpenAI-compatible `POST {baseURL}/audio/speech` server.
Default config: `baseURL = http://localhost:8880/v1`, `model = kokoro`, `voice = af_heart`.

## Start

```
docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
docker logs -f kokoro      # wait until the server reports it is ready (first start downloads the model)
```

Stop / start later: `docker stop kokoro` / `docker start kokoro`.
(The `-cpu` image is the right one for a machine without an NVIDIA GPU.)

## Smoke test

```
curl -s http://localhost:8880/v1/audio/speech \
  -H 'Content-Type: application/json' \
  -d '{"model":"kokoro","input":"Hello from the demo pipeline.","voice":"af_heart","response_format":"wav"}' \
  -o /tmp/kokoro-test.wav
ffprobe -v error -show_entries stream=codec_name,sample_rate,channels -of default=nw=1 /tmp/kokoro-test.wav
ffprobe -v error -show_entries format=duration -of csv=p=0 /tmp/kokoro-test.wav
```

Expected: a WAV file (`pcm_s16le`, usually 24000 Hz, 1 channel) with a duration of about 2 to 3 seconds. Play it once to hear the voice.

## Changing voice, speed or pronunciations

Edit `pdg.config.ts`:

```ts
import { defineConfig } from './src/schemas/index';

export default defineConfig({
  tts: { voice: 'af_heart', speed: 1 },
  pronunciations: { GSC: 'G S C' },
});
```

Changing any of these (or the audio settings) automatically re-synthesises the affected scenes.

## Use

```
node bin/pdg.js collect <demo>
node bin/pdg.js synthesize <demo>              # real TTS server
node bin/pdg.js synthesize <demo> --mock       # offline test tones, no server
node bin/pdg.js synthesize <demo> --only <id>  # re-synthesise one scene
node bin/pdg.js synthesize <demo> --force      # re-synthesise everything
```

Output: `.build/<demo>/audio/<id>.wav` and `.build/<demo>/durations.json`.
````

**Verify:** none.

---

## Prompt 2: src/tts/provider.ts

**Context:** The TTS provider interface. Any TTS backend implements `synthesize` and returns the bytes of a WAV file.
**Target File:** `src/tts/provider.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
export interface TtsRequest {
  text: string;
  voice: string;
  model: string;
  format: 'wav';
  speed: number;
  extra: Record<string, unknown>;
}

export interface TtsProvider {
  synthesize(req: TtsRequest): Promise<Buffer>;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: src/tts/wav.ts

**Context:** Builds a valid mono 16-bit PCM WAV file containing a sine tone. Used by the mock provider and tests. Default sample rate 24000 Hz (Kokoro's rate).
**Target File:** `src/tts/wav.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export function makeToneWav(durationMs: number, freq: number = 440, sampleRate: number = 24000): Buffer {
  const samples = Math.round((durationMs / 1000) * sampleRate);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i++) {
    const value = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 12000);
    buf.writeInt16LE(value, 44 + i * 2);
  }
  return buf;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: src/tts/mock-provider.ts

**Context:** Offline provider for tests and for `pdg synthesize --mock`. Returns a tone whose length is proportional to the text: 60 ms per character, minimum 500 ms.
**Target File:** `src/tts/mock-provider.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { TtsProvider, TtsRequest } from './provider';
import { makeToneWav } from './wav';

export function mockDurationMs(text: string): number {
  return Math.max(500, text.length * 60);
}

export class MockProvider implements TtsProvider {
  async synthesize(req: TtsRequest): Promise<Buffer> {
    return makeToneWav(mockDurationMs(req.text));
  }
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 5: tests/tts-mock.test.ts

**Context:** Tests for the WAV builder and the mock provider.
**Target File:** `tests/tts-mock.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { makeToneWav } from '../src/tts/wav';
import { MockProvider, mockDurationMs } from '../src/tts/mock-provider';

describe('makeToneWav', () => {
  it('writes a valid 24 kHz mono 16-bit PCM header and the right size', () => {
    const wav = makeToneWav(1000);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(48000);
    expect(wav.length).toBe(44 + 48000);
  });
});

describe('mock provider', () => {
  it('duration is 60 ms per character with a 500 ms floor', () => {
    expect(mockDurationMs('')).toBe(500);
    expect(mockDurationMs('a'.repeat(10))).toBe(600);
    expect(mockDurationMs('a'.repeat(100))).toBe(6000);
  });

  it('returns a wav of the matching size', async () => {
    const wav = await new MockProvider().synthesize({
      text: 'a'.repeat(20),
      voice: 'v',
      model: 'm',
      format: 'wav',
      speed: 1,
      extra: {},
    });
    expect(wav.length).toBe(44 + 2 * 24 * 1200);
  });
});
```

**Verify:** `npx vitest run tests/tts-mock.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 6: src/tts/openai-provider.ts

**Context:** Provider for any OpenAI-compatible server: `POST {baseURL}/audio/speech` with JSON `{ model, input, voice, response_format, speed, ...extra }`. Retries (with exponential backoff) on network errors and HTTP 5xx; does not retry HTTP 4xx. Has a per-request timeout. Errors are clear. `baseURL` trailing slashes are removed. Defaults: timeout 60 s, 2 retries, 500 ms base backoff.
**Target File:** `src/tts/openai-provider.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { TtsProvider, TtsRequest } from './provider';

export interface OpenAiOptions {
  baseURL: string;
  apiKey?: string;
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
}

export class OpenAiCompatibleProvider implements TtsProvider {
  private readonly baseURL: string;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly backoffMs: number;

  constructor(options: OpenAiOptions) {
    this.baseURL = options.baseURL.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.retries = options.retries ?? 2;
    this.backoffMs = options.backoffMs ?? 500;
  }

  async synthesize(req: TtsRequest): Promise<Buffer> {
    const url = `${this.baseURL}/audio/speech`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers['Authorization'] = `Bearer ${this.apiKey}`;
    const body = JSON.stringify({
      model: req.model,
      input: req.text,
      voice: req.voice,
      response_format: req.format,
      speed: req.speed,
      ...req.extra,
    });

    let lastError: Error = new Error('TTS request failed');
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.backoffMs * 2 ** (attempt - 1)));
      }
      let retryable = true;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.ok) return Buffer.from(await res.arrayBuffer());
        const detail = (await res.text()).slice(0, 200);
        lastError = new Error(`TTS request to ${url} failed: HTTP ${res.status} ${detail}`);
        retryable = res.status >= 500;
      } catch (e) {
        lastError = new Error(`TTS request to ${url} failed: ${(e as Error).message}`);
      }
      if (!retryable) break;
    }
    throw lastError;
  }
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 7: tests/tts-openai.test.ts

**Context:** Tests the OpenAI-compatible provider against a real local fake HTTP server (no mocking of `fetch`).
**Target File:** `tests/tts-openai.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { OpenAiCompatibleProvider } from '../src/tts/openai-provider';
import { makeToneWav } from '../src/tts/wav';

interface Seen {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}
type Handler = (count: number, res: http.ServerResponse) => void;

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function startServer(handler: Handler): Promise<{ baseURL: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      seen.push({ url: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : null });
      handler(seen.length, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { baseURL: `http://127.0.0.1:${port}/v1`, seen };
}

function ok(res: http.ServerResponse): void {
  res.writeHead(200, { 'Content-Type': 'audio/wav' });
  res.end(makeToneWav(200));
}

function fail(res: http.ServerResponse, status: number): void {
  res.writeHead(status);
  res.end('boom');
}

const request = {
  text: 'Hello',
  voice: 'af_heart',
  model: 'kokoro',
  format: 'wav' as const,
  speed: 1.1,
  extra: { lang: 'en' },
};

describe('OpenAiCompatibleProvider', () => {
  it('posts the expected JSON and returns the audio bytes', async () => {
    const { baseURL, seen } = await startServer((_n, res) => ok(res));
    const provider = new OpenAiCompatibleProvider({ baseURL: baseURL + '/', apiKey: 'k' });
    const audio = await provider.synthesize(request);
    expect(audio.length).toBe(makeToneWav(200).length);
    expect(seen[0].url).toBe('/v1/audio/speech');
    expect(seen[0].headers.authorization).toBe('Bearer k');
    expect(seen[0].body).toEqual({
      model: 'kokoro',
      input: 'Hello',
      voice: 'af_heart',
      response_format: 'wav',
      speed: 1.1,
      lang: 'en',
    });
  });

  it('retries a 5xx response and then succeeds', async () => {
    const { baseURL, seen } = await startServer((n, res) => (n === 1 ? fail(res, 500) : ok(res)));
    const provider = new OpenAiCompatibleProvider({ baseURL, retries: 2, backoffMs: 1 });
    await provider.synthesize(request);
    expect(seen).toHaveLength(2);
  });

  it('does not retry a 4xx response', async () => {
    const { baseURL, seen } = await startServer((_n, res) => fail(res, 400));
    const provider = new OpenAiCompatibleProvider({ baseURL, retries: 2, backoffMs: 1 });
    await expect(provider.synthesize(request)).rejects.toThrow(/HTTP 400/);
    expect(seen).toHaveLength(1);
  });

  it('gives up after the configured retries', async () => {
    const { baseURL, seen } = await startServer((_n, res) => fail(res, 500));
    const provider = new OpenAiCompatibleProvider({ baseURL, retries: 1, backoffMs: 1 });
    await expect(provider.synthesize(request)).rejects.toThrow(/HTTP 500/);
    expect(seen).toHaveLength(2);
  });

  it('reports an unreachable server clearly', async () => {
    const provider = new OpenAiCompatibleProvider({ baseURL: 'http://127.0.0.1:1/v1', retries: 0 });
    await expect(provider.synthesize(request)).rejects.toThrow(/failed/);
  });
});
```

**Verify:** `npx vitest run tests/tts-openai.test.ts` → `5 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 8: src/tts/normalize.ts

**Context:** Prepares the text that is sent to the TTS server. Order: (1) apply the pronunciation dictionary (whole words only, case-sensitive, longest key wins, single pass so replacements are never re-replaced, `$` in replacements is literal), (2) light normalisation: smart quotes and dashes become ASCII, ellipsis becomes `...`, non-breaking spaces become spaces, whitespace is collapsed and trimmed.
**Target File:** `src/tts/normalize.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyPronunciations(text: string, dict: Record<string, string>): string {
  const keys = Object.keys(dict)
    .filter((k) => k.length > 0)
    .sort((a, b) => b.length - a.length);
  if (keys.length === 0) return text;
  const pattern = new RegExp(`(?<![A-Za-z0-9])(?:${keys.map(escapeRegExp).join('|')})(?![A-Za-z0-9])`, 'g');
  return text.replace(pattern, (match) => dict[match]);
}

export function normalizeSpeech(text: string, dict: Record<string, string> = {}): string {
  return applyPronunciations(text, dict)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: tests/tts-normalize.test.ts

**Context:** Tests for `normalizeSpeech` and `applyPronunciations`.
**Target File:** `tests/tts-normalize.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { applyPronunciations, normalizeSpeech } from '../src/tts/normalize';

describe('applyPronunciations', () => {
  it('replaces whole words only', () => {
    const dict = { GSC: 'G S C' };
    expect(applyPronunciations('Open GSC now. GSCx stays.', dict)).toBe('Open G S C now. GSCx stays.');
  });

  it('prefers the longest key', () => {
    const dict = { GSC: 'G S C', 'GSC Insight': 'G S C Insight' };
    expect(applyPronunciations('GSC Insight rocks', dict)).toBe('G S C Insight rocks');
  });

  it('treats $ in replacements literally', () => {
    expect(applyPronunciations('A b', { A: '$& x' })).toBe('$& x b');
  });

  it('leaves the text alone for an empty dictionary', () => {
    expect(applyPronunciations('Hello', {})).toBe('Hello');
  });
});

describe('normalizeSpeech', () => {
  it('converts smart quotes, dashes and ellipsis to ASCII', () => {
    expect(normalizeSpeech('\u201CHi\u201D \u2013 it\u2019s \u2014 ok\u2026')).toBe('"Hi" - it\'s - ok...');
  });

  it('collapses whitespace, trims, and applies pronunciations first', () => {
    expect(normalizeSpeech('  Open   GSC\u00A0now \n', { GSC: 'G S C' })).toBe('Open G S C now');
  });
});
```

**Verify:** `npx vitest run tests/tts-normalize.test.ts` → `6 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 10: src/tts/cache.ts

**Context:** The cache key decides whether a scene's audio must be re-synthesised. It is the sha256 of: speech text, model, voice, speed, format, `extra` (key order does not matter) and the audio processing settings (a deliberate addition to the original spec: changing trim/loudness settings must also refresh the clips).
**Target File:** `src/tts/cache.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { createHash } from 'node:crypto';

export interface CacheInput {
  text: string;
  model: string;
  voice: string;
  speed: number;
  format: string;
  extra: Record<string, unknown>;
  processing?: { trimSilence: boolean; loudnessLUFS: number };
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const body = Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',');
  return `{${body}}`;
}

export function cacheKey(input: CacheInput): string {
  const payload = stableStringify([
    input.text,
    input.model,
    input.voice,
    input.speed,
    input.format,
    input.extra,
    input.processing ?? null,
  ]);
  return createHash('sha256').update(payload).digest('hex');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 11: tests/tts-cache.test.ts

**Context:** Tests for the cache key.
**Target File:** `tests/tts-cache.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { cacheKey, stableStringify, type CacheInput } from '../src/tts/cache';

const base: CacheInput = {
  text: 'Hello.',
  model: 'kokoro',
  voice: 'af_heart',
  speed: 1,
  format: 'wav',
  extra: { a: 1, b: 2 },
  processing: { trimSilence: true, loudnessLUFS: -16 },
};

describe('cacheKey', () => {
  it('is a stable 64-char hex digest', () => {
    expect(cacheKey(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(cacheKey(base)).toBe(cacheKey({ ...base }));
  });

  it('changes when text, model, voice, speed, format or extra change', () => {
    const k = cacheKey(base);
    expect(cacheKey({ ...base, text: 'Hello!' })).not.toBe(k);
    expect(cacheKey({ ...base, model: 'other' })).not.toBe(k);
    expect(cacheKey({ ...base, voice: 'bf_emma' })).not.toBe(k);
    expect(cacheKey({ ...base, speed: 1.2 })).not.toBe(k);
    expect(cacheKey({ ...base, format: 'mp3' })).not.toBe(k);
    expect(cacheKey({ ...base, extra: { a: 1, b: 3 } })).not.toBe(k);
  });

  it('ignores the key order of extra', () => {
    expect(cacheKey({ ...base, extra: { b: 2, a: 1 } })).toBe(cacheKey(base));
  });

  it('includes the audio processing settings', () => {
    expect(cacheKey({ ...base, processing: { trimSilence: false, loudnessLUFS: -16 } })).not.toBe(cacheKey(base));
    expect(cacheKey({ ...base, processing: { trimSilence: true, loudnessLUFS: -14 } })).not.toBe(cacheKey(base));
  });
});

describe('stableStringify', () => {
  it('sorts keys at every level', () => {
    expect(stableStringify({ b: { d: 1, c: [2, { z: 1, y: 2 }] }, a: null })).toBe(
      '{"a":null,"b":{"c":[2,{"y":2,"z":1}],"d":1}}',
    );
  });
});
```

**Verify:** `npx vitest run tests/tts-cache.test.ts` → `5 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 12: src/audio/ffprobe.ts

**Context:** Reads the duration of an audio/video file with `ffprobe`, as integer milliseconds.
**Target File:** `src/audio/ffprobe.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import { execFileSync } from 'node:child_process';

export function probeDurationMs(file: string): number {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  ).trim();
  const seconds = Number.parseFloat(out);
  if (!Number.isFinite(seconds)) {
    throw new Error(`ffprobe could not read the duration of ${file}`);
  }
  return Math.round(seconds * 1000);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 13: src/audio/process.ts

**Context:** Post-processes each synthesized clip: optional trim of leading and trailing silence (the standard `silenceremove` + `areverse` idiom), loudness normalisation with `loudnorm` (single pass), resample back to 24 kHz (loudnorm upsamples), mono 16-bit PCM WAV output.
**Target File:** `src/audio/process.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { execFileSync } from 'node:child_process';

export interface ClipProcessing {
  trimSilence: boolean;
  loudnessLUFS: number;
}

export function buildClipFilter(p: ClipProcessing): string {
  const parts: string[] = [];
  if (p.trimSilence) {
    const trim = 'silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB';
    parts.push(trim, 'areverse', trim, 'areverse');
  }
  parts.push(`loudnorm=I=${p.loudnessLUFS}:TP=-1.5:LRA=11`, 'aresample=24000');
  return parts.join(',');
}

export function processClip(input: string, output: string, p: ClipProcessing): void {
  try {
    execFileSync(
      'ffmpeg',
      ['-y', '-loglevel', 'error', '-i', input, '-af', buildClipFilter(p), '-ac', '1', '-c:a', 'pcm_s16le', output],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (e) {
    const stderr = String((e as { stderr?: Buffer }).stderr ?? '').trim();
    throw new Error(`ffmpeg failed processing ${input}: ${stderr || (e as Error).message}`);
  }
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 14: tests/audio.test.ts

**Context:** Tests for `buildClipFilter`, `probeDurationMs`, `processClip`. They use the media fixtures from E0 (`fixtures/media/tone-1s.wav`, `tone-2s.wav`) and real ffmpeg.
**Target File:** `tests/audio.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { probeDurationMs } from '../src/audio/ffprobe';
import { buildClipFilter, processClip } from '../src/audio/process';

const media = (name: string): string => path.join(process.cwd(), 'fixtures', 'media', name);
const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-audio-'));

describe('buildClipFilter', () => {
  it('trims silence at both ends, then normalises loudness and resamples', () => {
    const f = buildClipFilter({ trimSilence: true, loudnessLUFS: -16 });
    expect(f.split('silenceremove').length - 1).toBe(2);
    expect(f).toContain('loudnorm=I=-16');
    expect(f.endsWith('aresample=24000')).toBe(true);
  });

  it('skips trimming when disabled', () => {
    const f = buildClipFilter({ trimSilence: false, loudnessLUFS: -14 });
    expect(f).not.toContain('silenceremove');
    expect(f).toContain('loudnorm=I=-14');
  });
});

describe('ffprobe and processClip', () => {
  it('reads a duration in milliseconds', () => {
    const ms = probeDurationMs(media('tone-2s.wav'));
    expect(ms).toBeGreaterThan(1990);
    expect(ms).toBeLessThan(2010);
  });

  it('processes a clip and keeps roughly the same length', () => {
    const out = path.join(tmp(), 'out.wav');
    processClip(media('tone-1s.wav'), out, { trimSilence: true, loudnessLUFS: -16 });
    const ms = probeDurationMs(out);
    expect(ms).toBeGreaterThan(940);
    expect(ms).toBeLessThan(1060);
  });

  it('throws for a file that is not audio', () => {
    const bad = path.join(tmp(), 'bad.txt');
    fs.writeFileSync(bad, 'not audio');
    expect(() => probeDurationMs(bad)).toThrow();
  });
});
```

**Verify:** `npx vitest run tests/audio.test.ts` → `5 passed`; `npx tsc --noEmit` → no output. If the process test fails on length, STOP and paste the output.

---

## Prompt 15: src/stages/synthesize.ts

**Context:** The `synthesize` stage. For each narrated scene of `.build/<demo>/narration.json`: speech text = `tts ?? narration`, normalised with the pronunciations; cache hash = `sha256:` + cacheKey. A scene is cached (skipped) when `durations.json` already has an entry with the same hash and the wav file exists, unless `force`. New clips are written to `audio/<id>.raw.wav`, post-processed to `audio/<id>.wav`, the raw file is deleted, and the duration is measured with ffprobe. `only`: re-synthesise just that scene; other scenes keep their existing entries unchanged. Silent scenes get no entry. Output: `durations.json`.
**Target File:** `src/stages/synthesize.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../io';
import { loadConfig } from '../config-loader';
import { probeDurationMs } from '../audio/ffprobe';
import { processClip } from '../audio/process';
import { cacheKey } from '../tts/cache';
import { normalizeSpeech } from '../tts/normalize';
import { OpenAiCompatibleProvider } from '../tts/openai-provider';
import type { TtsProvider } from '../tts/provider';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  type Config,
  type DurationEntry,
  type DurationsFile,
} from '../schemas/index';

export interface SynthesizeOptions {
  root?: string;
  config?: Config;
  provider?: TtsProvider;
  force?: boolean;
  only?: string;
}

export interface SynthRow {
  id: string;
  chars: number;
  durationMs: number;
  status: 'new' | 'cached';
}

export async function synthesizeStage(demo: string, opts: SynthesizeOptions = {}): Promise<SynthRow[]> {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const narrationFile = path.join(dir, 'narration.json');
  if (!fs.existsSync(narrationFile)) {
    throw new Error(`${narrationFile} not found; run "pdg collect ${demo}" first`);
  }
  const narration = readJson(narrationFile, NarrationFileSchema);
  const config = opts.config ?? loadConfig(root);
  const provider =
    opts.provider ?? new OpenAiCompatibleProvider({ baseURL: config.tts.baseURL, apiKey: config.tts.apiKey });

  const narrated = narration.scenes.filter((s) => s.narration !== null);
  if (opts.only !== undefined && !narrated.some((s) => s.id === opts.only)) {
    throw new Error(`--only: "${opts.only}" is not a narrated scene`);
  }

  const durationsFile = path.join(dir, 'durations.json');
  const previous = fs.existsSync(durationsFile) ? readJson(durationsFile, DurationsFileSchema) : null;
  const audioDir = path.join(dir, 'audio');
  fs.mkdirSync(audioDir, { recursive: true });
  const processing = { trimSilence: config.audio.trimSilence, loudnessLUFS: config.audio.loudnessLUFS };

  const scenes: Record<string, DurationEntry> = {};
  const rows: SynthRow[] = [];

  for (const scene of narrated) {
    const text = normalizeSpeech(scene.tts ?? (scene.narration as string), config.pronunciations);
    const hash = `sha256:${cacheKey({
      text,
      model: config.tts.model,
      voice: config.tts.voice,
      speed: config.tts.speed,
      format: config.tts.format,
      extra: config.tts.extra,
      processing,
    })}`;
    const relFile = `audio/${scene.id}.wav`;
    const absFile = path.join(dir, relFile);
    const old = previous?.scenes[scene.id];
    const haveOld = old !== undefined && fs.existsSync(absFile);

    if (opts.only !== undefined && opts.only !== scene.id) {
      if (old !== undefined && haveOld) {
        scenes[scene.id] = old;
        rows.push({ id: scene.id, chars: text.length, durationMs: old.durationMs, status: 'cached' });
      }
      continue;
    }

    if (old !== undefined && haveOld && !opts.force && old.hash === hash) {
      scenes[scene.id] = old;
      rows.push({ id: scene.id, chars: text.length, durationMs: old.durationMs, status: 'cached' });
      continue;
    }

    const audio = await provider.synthesize({
      text,
      voice: config.tts.voice,
      model: config.tts.model,
      format: config.tts.format,
      speed: config.tts.speed,
      extra: config.tts.extra,
    });
    const rawFile = path.join(audioDir, `${scene.id}.raw.wav`);
    fs.writeFileSync(rawFile, audio);
    try {
      processClip(rawFile, absFile, processing);
    } finally {
      fs.rmSync(rawFile, { force: true });
    }
    const durationMs = probeDurationMs(absFile);
    scenes[scene.id] = { file: relFile, durationMs, hash };
    rows.push({ id: scene.id, chars: text.length, durationMs, status: 'new' });
  }

  const out: DurationsFile = {
    version: 1,
    tts: {
      baseURL: config.tts.baseURL,
      model: config.tts.model,
      voice: config.tts.voice,
      speed: config.tts.speed,
    },
    scenes,
  };
  writeJson(durationsFile, DurationsFileSchema, out);
  return rows;
}

export function formatSynthesizeTable(rows: SynthRow[]): string {
  const width = Math.max(5, ...rows.map((r) => r.id.length));
  const line = (a: string, b: string, c: string, d: string): string =>
    `${a.padEnd(width)}  ${b.padStart(5)}  ${c.padStart(7)}  ${d}`;
  return [
    line('scene', 'chars', 'ms', 'status'),
    ...rows.map((r) => line(r.id, String(r.chars), String(r.durationMs), r.status)),
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 16: tests/synthesize.test.ts

**Context:** Tests for the synthesize stage with the mock provider (wrapped in a call counter), real ffmpeg/ffprobe, and a temporary project root. `loadConfig` is bypassed by passing `config`.
**Target File:** `tests/synthesize.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Verify:** `npx vitest run tests/synthesize.test.ts` → `9 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 17: src/cli.ts

**Context:** Replace the `synthesize` placeholder with the real command. Three edits in the same file. After this, `STAGES` holds only the stages that are still placeholders.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { collectStage, formatCollectSummary } from './stages/collect';`
Instruction: add these two lines directly after it.
```ts
import { synthesizeStage, formatSynthesizeTable } from './stages/synthesize';
import { MockProvider } from './tts/mock-provider';
```

**Change 2:**
Identifier: the line starting `const STAGES = [`
Instruction: replace that whole line with the following (`'synthesize'` is removed).
```ts
const STAGES = ['record', 'captions', 'audio', 'render'] as const;
```

**Change 3:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('synthesize <demo>')
  .description('turn narration.json into audio clips and durations.json (cached)')
  .option('--force', 're-synthesize every scene')
  .option('--only <id>', 're-synthesize one scene')
  .option('--mock', 'use the offline mock TTS (test tones, no server)')
  .action(async (demo: string, options: { force?: boolean; only?: string; mock?: boolean }) => {
    const rows = await synthesizeStage(demo, {
      force: options.force,
      only: options.only,
      provider: options.mock ? new MockProvider() : undefined,
    });
    console.log(formatSynthesizeTable(rows));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js collect sample-site
node bin/pdg.js synthesize sample-site --mock
node bin/pdg.js synthesize sample-site --mock
node bin/pdg.js synthesize sample-site --mock --only open-page
ls .build/sample-site/audio
```
Expected: `tsc` no output. The first synthesize prints a table with `open-page` and `framed-widget`, both `new`. The second prints both `cached`. The third (`--only open-page`) prints `open-page` as `new` and `framed-widget` as `cached`. `ls` shows `framed-widget.wav` and `open-page.wav` (and no `.raw.wav` files).

---

## Review gate E2 (human)

1. Start the Kokoro server and run the smoke test from `docs/kokoro-setup.md`. Tell me if the image name, port or endpoint differs from the doc.
2. Run:
```
npm test
npm run typecheck
node bin/pdg.js collect sample-site
node bin/pdg.js synthesize sample-site --force
cat .build/sample-site/durations.json
```
3. Check:
   - `npm test`: 15 test files, 87 tests, all passed (54 from E0+E1, plus 3 + 5 + 6 + 5 + 5 + 9).
   - `typecheck` is silent.
   - Listen to `.build/sample-site/audio/open-page.wav` and `framed-widget.wav` (any audio player, e.g. `ffplay -autoexit <file>` if installed). Judge: the voice is clear, no clipped start or end, volume similar in both clips.
   - `durations.json` has 2 entries with plausible durations (about 3 to 5 seconds each) and `sha256:` hashes.
4. Cache check: run `synthesize sample-site` again. Both scenes must be `cached`. Then edit ONE narration string in `demos/sample-site/sample-site.spec.ts`, run `collect` then `synthesize`: only that scene may be `new`. Revert the edit.
5. Pronunciation check (optional): add `pronunciations: { Increment: 'In crement' }` to `pdg.config.ts`, run `synthesize` (the scene containing "Increment" would re-synthesise; the sample narration does not contain that word, so add it temporarily to a narration string to hear the effect). Revert afterwards.
6. Tell me the real measured numbers from the synthesize table (chars and ms per scene). I will use them to set the narration-length lint threshold in E6.

If anything fails, send me the failing prompt number and the full output. Do not continue to E3 until E2 is green. E3 (record mode, holds and sync calibration) is the riskiest epic; I will look at the real `screencast` behaviour before writing it, so expect questions about your machine's recording results.
