# prd-demo-gen — E7-fixes-3 (`pdg tts-check`)

**Purpose:** try a TTS server or voice without running a pipeline. `pdg tts-check` synthesizes one sentence with the configured server, then reports what the server really returned (codec, sample rate, channels, duration), how long the request took, the duration after the pipeline's own post-processing (silence trim and loudness normalisation), the speaking rate in ms per character (compare it with `lint.msPerChar`), and writes the processed clip so you can listen to it.

```
node bin/pdg.js tts-check                                  # built-in sentence
node bin/pdg.js tts-check --text "Open the GSC report."    # your own sentence
node bin/pdg.js tts-check --voice bf_emma --speed 1.1      # try a voice or speed without editing the config
node bin/pdg.js tts-check --model other-model              # try another model name
node bin/pdg.js tts-check --demo my-demo                   # use the settings of one demo (demo.config.ts)
```

The sentence goes through the same pronunciation dictionary as real narration, so you hear what a scene would sound like. Output: `.build/tts-check/check.wav` (processed clip) and `.build/tts-check/raw.bin` (exactly what the server returned).

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, ffmpeg and ffprobe installed.

Prompts must be run in order.

---

## Prompt 1: src/audio/probe-audio.ts

**Context:** Reads codec, sample rate, channels and duration of an audio file with `ffprobe` (JSON output). Throws when the file has no audio stream or ffprobe cannot read it.
**Target File:** `src/audio/probe-audio.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { execFileSync } from 'node:child_process';

export interface AudioInfo {
  codec: string;
  sampleRate: number;
  channels: number;
  durationMs: number;
}

export function probeAudio(file: string): AudioInfo {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=codec_name,sample_rate,channels:format=duration',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const json = JSON.parse(out) as {
    streams?: { codec_name?: string; sample_rate?: string; channels?: number }[];
    format?: { duration?: string };
  };
  const stream = json.streams?.[0];
  if (stream === undefined) throw new Error(`no audio stream in ${file}`);
  return {
    codec: stream.codec_name ?? 'unknown',
    sampleRate: Number(stream.sample_rate ?? 0),
    channels: stream.channels ?? 0,
    durationMs: Math.round(Number(json.format?.duration ?? 0) * 1000),
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/stages/tts-check.ts

**Context:** The check itself. Settings come from the config; `voice`, `model` and `speed` can be overridden. The sentence is normalised with the pronunciation dictionary (`speechText`). The response bytes are written to `raw.bin`; if ffprobe cannot read them the error shows the first 80 bytes (servers often return a JSON error text). The processed clip uses the pipeline's `processClip`. `msPerChar` = processed duration divided by the number of characters. The provider can be injected (for tests).
**Target File:** `src/stages/tts-check.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir } from '../io';
import { loadConfig } from '../config-loader';
import { probeAudio, type AudioInfo } from '../audio/probe-audio';
import { probeDurationMs } from '../audio/ffprobe';
import { processClip } from '../audio/process';
import { OpenAiCompatibleProvider } from '../tts/openai-provider';
import type { TtsProvider } from '../tts/provider';
import { speechText } from '../tts/scene-hash';
import type { Config } from '../schemas/index';

export const DEFAULT_CHECK_TEXT =
  'This is a short test of the narration voice, so you can judge the sound and the speaking speed.';

export interface TtsCheckOptions {
  root?: string;
  config?: Config;
  text?: string;
  voice?: string;
  model?: string;
  speed?: number;
  provider?: TtsProvider;
}

export interface TtsCheckResult {
  baseURL: string;
  model: string;
  voice: string;
  speed: number;
  text: string;
  requestMs: number;
  raw: AudioInfo;
  processedMs: number;
  msPerChar: number;
  lintMsPerChar: number;
  file: string;
}

export async function ttsCheck(opts: TtsCheckOptions = {}): Promise<TtsCheckResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root);
  const model = opts.model ?? config.tts.model;
  const voice = opts.voice ?? config.tts.voice;
  const speed = opts.speed ?? config.tts.speed;
  const text = speechText(opts.text ?? DEFAULT_CHECK_TEXT, config);
  if (text === '') throw new Error('tts-check: the sentence is empty');

  const provider =
    opts.provider ?? new OpenAiCompatibleProvider({ baseURL: config.tts.baseURL, apiKey: config.tts.apiKey });
  const dir = buildDir('tts-check', root);
  fs.mkdirSync(dir, { recursive: true });

  const started = Date.now();
  const audio = await provider.synthesize({
    text,
    voice,
    model,
    format: config.tts.format,
    speed,
    extra: config.tts.extra,
  });
  const requestMs = Date.now() - started;

  const rawFile = path.join(dir, 'raw.bin');
  fs.writeFileSync(rawFile, audio);
  let raw: AudioInfo;
  try {
    raw = probeAudio(rawFile);
  } catch {
    throw new Error(
      `tts-check: the server response is not audio that ffprobe can read (${audio.length} bytes, starts with: ${JSON.stringify(
        audio.subarray(0, 80).toString('utf8'),
      )})`,
    );
  }

  const file = path.join(dir, 'check.wav');
  processClip(rawFile, file, {
    trimSilence: config.audio.trimSilence,
    loudnessLUFS: config.audio.loudnessLUFS,
  });
  const processedMs = probeDurationMs(file);

  return {
    baseURL: config.tts.baseURL,
    model,
    voice,
    speed,
    text,
    requestMs,
    raw,
    processedMs,
    msPerChar: Math.round(processedMs / text.length),
    lintMsPerChar: config.lint.msPerChar,
    file,
  };
}

export function formatTtsCheck(r: TtsCheckResult): string {
  return [
    'tts check',
    `  server:       ${r.baseURL}  model ${r.model}  voice ${r.voice}  speed ${r.speed}`,
    `  text:         "${r.text}" (${r.text.length} chars)`,
    `  request:      ${r.requestMs} ms`,
    `  raw audio:    ${r.raw.codec}, ${r.raw.sampleRate} Hz, ${r.raw.channels} ch, ${r.raw.durationMs} ms`,
    `  processed:    ${r.processedMs} ms -> ${r.file}`,
    `  speech rate:  ${r.msPerChar} ms per character (lint.msPerChar is ${r.lintMsPerChar})`,
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: tests/tts-check.test.ts

**Context:** Tests with the offline mock provider and a recording provider; real ffmpeg and ffprobe.
**Target File:** `tests/tts-check.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
      config: resolveConfig({ pronunciations: { GSC: 'G S C' } }),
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
```

**Verify:** `npx vitest run tests/tts-check.test.ts` → `6 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 4: src/cli.ts

**Context:** Add the `tts-check` command. Two edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { MockProvider } from './tts/mock-provider';`
Instruction: add this line directly after it.
```ts
import { DEFAULT_CHECK_TEXT, formatTtsCheck, ttsCheck } from './stages/tts-check';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('tts-check')
  .description('synthesize one sentence with the configured TTS server and report format, duration and speaking rate')
  .option('--text <sentence>', 'the sentence to speak', DEFAULT_CHECK_TEXT)
  .option('--voice <name>', 'voice to try instead of the configured one')
  .option('--model <name>', 'model to try instead of the configured one')
  .option('--speed <n>', 'speed to try instead of the configured one')
  .option('--demo <name>', 'use the settings of this demo (demo.config.ts)')
  .action(
    async (options: { text: string; voice?: string; model?: string; speed?: string; demo?: string }) => {
      const root = process.cwd();
      const speed = options.speed === undefined ? undefined : Number(options.speed);
      if (speed !== undefined && !(speed > 0)) throw new Error('--speed must be a positive number');
      const result = await ttsCheck({
        root,
        config: loadConfig(root, options.demo),
        text: options.text,
        voice: options.voice,
        model: options.model,
        speed,
      });
      console.log(formatTtsCheck(result));
    },
  );
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js tts-check
node bin/pdg.js tts-check --text "Open the G S C report, then export the data."
```
Expected: `tsc` no output; with the TTS server running, each command prints the `tts check` block (server line, text, request time, raw audio line, processed line with `.build/tts-check/check.wav`, speech rate). Without the server it prints `TTS request ... failed` and exits with code 1.

---

## Prompt 5: docs/runbook.md

**Context:** Add the command to the everyday table. One edit.
**Target File:** `docs/runbook.md` (edit)

**Change 1:**
Identifier: the table row that starts `| Check audio/video sync |`
Instruction: add this row directly after it.
```
| Try a TTS server, voice or sentence | `node bin/pdg.js tts-check --text "Your sentence."` (also `--voice`, `--model`, `--speed`); the clip is `.build/tts-check/check.wav` |
```

**Verify:** `grep -n "tts-check" docs/runbook.md` shows the new row.

---

## Review gate (human)

Run:
```
npm run check
node bin/pdg.js tts-check
node bin/pdg.js tts-check --text "Your own sentence here." --voice af_heart --speed 1.1
```
Check:
1. `npm run check` passes. If you applied E7-fixes-2 and no E8 prompts, the totals are 42 test files and 242 tests (236 + 6).
2. Listen to `.build/tts-check/check.wav` after each run.
3. The `speech rate` line: your earlier measurement was about 54 ms per character. If another server or voice differs a lot, adjust `lint.msPerChar` in the config.
4. Try a second server if you have one: change `tts.baseURL`, `tts.model` and `tts.voice` (config or the flags) and read the `raw audio` line. If it shows something other than 24000 Hz mono WAV that is fine (the pipeline converts it), but if the command fails with `not audio that ffprobe can read`, paste the message: it shows what the server answered.
