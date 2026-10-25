# prd-demo-gen — E5 Implementation Plan (Audio track & render)

**Scope:** `pdg audio <demo>` (build `narration.wav`: silence plus every clip at its recorded position), `pdg render <demo>` (burn captions, mux the audio, trim the video tail, encode `demo.mp4`; `--draft`, `--dry-run`), and `pdg verify-sync` (end-to-end check that the flash in the video and the beep in the audio line up).
**Exit criteria:** the sample demo renders to an mp4 with burned captions and voice that matches the on-screen actions; `pdg verify-sync` reports PASS.

## Design rules (already decided)

- **Placement:** a clip starts at `narrationStartMs + syncOffsetMs` (video time). Placement is sample-exact: the track is built in TypeScript from the 24 kHz mono 16-bit clips of E2 (no `adelay`/`amix`).
- **Length:** the track length is `max(last scene endMs + syncOffsetMs, end of the last clip)`. The video file has about 0.9 s of frozen frames after the recording stops, so render cuts everything at the audio track length (and never beyond the video length).
- **Loudness:** each clip is already normalised to `audio.loudnessLUFS` in E2, so no second normalisation pass over the whole track (deliberate deviation from the spec: a whole-track `loudnorm` could pump the level around silences).
- **Render:** H.264 `yuv420p` + AAC 48 kHz, `+faststart`, constant fps from the config, captions burned with the ffmpeg `subtitles` filter using `force_style` from the config and `original_size` set to the video size so `FontSize` means pixels. Draft mode: 640 px wide, `ultrafast`, high CRF, output `demo.draft.mp4`.
- ffmpeg runs with the demo's build folder as its working directory and plain relative file names, so no path escaping is needed.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any file from E0 to E4 unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, ffmpeg with libass.

Prompts must be run in order.

---

## Prompt 1: src/audio/wav.ts

**Context:** WAV reading and writing. `parseWav` walks the RIFF chunks (ffmpeg adds a `LIST` chunk, so the header is not always 44 bytes) and returns the format fields and the PCM bytes of the `data` chunk. Only PCM is supported. `encodeWav` writes a mono 16-bit PCM WAV.
**Target File:** `src/audio/wav.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface WavData {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  data: Buffer;
}

export function parseWav(buf: Buffer): WavData {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a WAV file');
  }
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let haveFormat = false;
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') {
      if (buf.readUInt16LE(body) !== 1) throw new Error('only PCM WAV files are supported');
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bitsPerSample = buf.readUInt16LE(body + 14);
      haveFormat = true;
    } else if (id === 'data') {
      if (!haveFormat) throw new Error('WAV data chunk found before the fmt chunk');
      return {
        sampleRate,
        channels,
        bitsPerSample,
        data: buf.subarray(body, Math.min(buf.length, body + size)),
      };
    }
    pos = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

export function encodeWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/audio-wav.test.ts

**Context:** Tests for `parseWav` and `encodeWav`.
**Target File:** `tests/audio-wav.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { encodeWav, parseWav } from '../src/audio/wav';
import { makeToneWav } from '../src/tts/wav';

const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

describe('parseWav', () => {
  it('reads the format and data of a tone wav', () => {
    const w = parseWav(makeToneWav(100));
    expect([w.sampleRate, w.channels, w.bitsPerSample]).toEqual([24000, 1, 16]);
    expect(w.data.length).toBe(4800);
  });

  it('skips extra chunks such as LIST', () => {
    const tone = makeToneWav(50);
    const list = Buffer.concat([Buffer.from('LIST', 'ascii'), u32(4), Buffer.from('abcd', 'ascii')]);
    const buf = Buffer.concat([tone.subarray(0, 36), list, tone.subarray(36)]);
    const w = parseWav(buf);
    expect(w.data.length).toBe(2400);
    expect(w.data.equals(tone.subarray(44))).toBe(true);
  });

  it('rejects data that is not a WAV file', () => {
    expect(() => parseWav(Buffer.from('hello world, this is not a wav'))).toThrow(/not a WAV/);
  });

  it('rejects non-PCM audio', () => {
    const t = Buffer.from(makeToneWav(10));
    t.writeUInt16LE(3, 20);
    expect(() => parseWav(t)).toThrow(/only PCM/);
  });
});

describe('encodeWav', () => {
  it('round-trips PCM data', () => {
    const pcm = parseWav(makeToneWav(20)).data;
    const parsed = parseWav(encodeWav(pcm, 24000));
    expect(parsed.sampleRate).toBe(24000);
    expect(parsed.data.equals(pcm)).toBe(true);
  });
});
```

**Verify:** `npx vitest run tests/audio-wav.test.ts` → `5 passed`.

---

## Prompt 3: src/audio/track.ts

**Context:** Builds the narration PCM track. `mixTrack` returns silence of `totalMs` with each clip added at its sample-exact position (`round(startMs * sampleRate / 1000)`). Clips are added sample by sample and clamped to 16 bits (clips normally do not overlap). Parts before 0 or after the end are dropped.
**Target File:** `src/audio/track.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface PlacedClip {
  startMs: number;
  pcm: Buffer;
}

export function mixTrack(clips: PlacedClip[], totalMs: number, sampleRate: number = 24000): Buffer {
  const total = Math.round((totalMs * sampleRate) / 1000);
  const out = Buffer.alloc(total * 2);
  for (const clip of clips) {
    const offset = Math.round((clip.startMs * sampleRate) / 1000);
    const count = Math.floor(clip.pcm.length / 2);
    for (let i = 0; i < count; i++) {
      const index = offset + i;
      if (index < 0 || index >= total) continue;
      const sum = out.readInt16LE(index * 2) + clip.pcm.readInt16LE(i * 2);
      out.writeInt16LE(Math.max(-32768, Math.min(32767, sum)), index * 2);
    }
  }
  return out;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: tests/audio-track.test.ts

**Context:** Tests for `mixTrack` with constant-value clips so every sample position can be checked exactly.
**Target File:** `tests/audio-track.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { mixTrack } from '../src/audio/track';

const constPcm = (samples: number, value: number): Buffer => {
  const b = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) b.writeInt16LE(value, i * 2);
  return b;
};
const at = (b: Buffer, sample: number): number => b.readInt16LE(sample * 2);

describe('mixTrack', () => {
  it('creates silence of the requested length', () => {
    const out = mixTrack([], 3000);
    expect(out.length).toBe(3 * 24000 * 2);
    expect(out.every((byte) => byte === 0)).toBe(true);
  });

  it('places a clip at the sample-exact position', () => {
    const out = mixTrack([{ startMs: 1234, pcm: constPcm(2400, 1000) }], 3000);
    const offset = 1234 * 24;
    expect(at(out, offset - 1)).toBe(0);
    expect(at(out, offset)).toBe(1000);
    expect(at(out, offset + 2399)).toBe(1000);
    expect(at(out, offset + 2400)).toBe(0);
  });

  it('adds overlapping clips and clamps to 16 bits', () => {
    const out = mixTrack(
      [
        { startMs: 0, pcm: constPcm(100, 30000) },
        { startMs: 0, pcm: constPcm(100, 30000) },
      ],
      1000,
    );
    expect(at(out, 0)).toBe(32767);
    expect(at(out, 100)).toBe(0);
  });

  it('truncates a clip that runs past the end', () => {
    const out = mixTrack([{ startMs: 2950, pcm: constPcm(2400, 1000) }], 3000);
    expect(out.length).toBe(3 * 24000 * 2);
    expect(at(out, 71999)).toBe(1000);
  });

  it('drops the part of a clip that starts before zero', () => {
    const out = mixTrack([{ startMs: -10, pcm: constPcm(2400, 1000) }], 3000);
    let nonZero = 0;
    for (let i = 0; i < 72000; i++) if (at(out, i) !== 0) nonZero++;
    expect(at(out, 0)).toBe(1000);
    expect(nonZero).toBe(2160);
  });
});
```

**Verify:** `npx vitest run tests/audio-track.test.ts` → `5 passed`.

---

## Prompt 5: src/stages/audio.ts

**Context:** The audio stage. Inputs: `timeline.json`, `durations.json` and the clip files. For each narrated scene (`narrationStartMs` not null and `audioMs > 0`): the durations entry must exist and its `durationMs` must equal the timeline's `audioMs` (otherwise the audio was re-synthesized after recording; the message says to record again); the clip must be 24 kHz mono 16-bit PCM; it is placed at `narrationStartMs + syncOffsetMs`. Output: `.build/<demo>/narration.wav`.
**Target File:** `src/stages/audio.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { encodeWav, parseWav } from '../audio/wav';
import { mixTrack, type PlacedClip } from '../audio/track';
import { DurationsFileSchema, TimelineFileSchema, type Config } from '../schemas/index';

const SAMPLE_RATE = 24000;

export interface AudioOptions {
  root?: string;
  config?: Config;
}

export interface AudioResult {
  file: string;
  totalMs: number;
  clips: number;
}

export function audioStage(demo: string, opts: AudioOptions = {}): AudioResult {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const timelinePath = path.join(dir, 'timeline.json');
  const durationsPath = path.join(dir, 'durations.json');
  if (!fs.existsSync(timelinePath)) throw new Error(`${timelinePath} not found; run "pdg record ${demo}" first`);
  if (!fs.existsSync(durationsPath)) throw new Error(`${durationsPath} not found; run "pdg synthesize ${demo}" first`);

  const timeline = readJson(timelinePath, TimelineFileSchema);
  const durations = readJson(durationsPath, DurationsFileSchema);
  const config = opts.config ?? loadConfig(root);
  if (timeline.scenes.length === 0) throw new Error('timeline has no scenes');

  let totalMs = timeline.scenes[timeline.scenes.length - 1].endMs + config.syncOffsetMs;
  const clips: PlacedClip[] = [];

  for (const scene of timeline.scenes) {
    if (scene.narrationStartMs === null || scene.audioMs <= 0) continue;
    const entry = durations.scenes[scene.id];
    if (entry === undefined) {
      throw new Error(`no audio entry for scene "${scene.id}"; run "pdg synthesize ${demo}" and "pdg record ${demo}"`);
    }
    if (entry.durationMs !== scene.audioMs) {
      throw new Error(
        `audio for scene "${scene.id}" changed since recording (${entry.durationMs} ms vs ${scene.audioMs} ms in the timeline); run "pdg record ${demo}" again`,
      );
    }
    const wav = parseWav(fs.readFileSync(path.join(dir, entry.file)));
    if (wav.sampleRate !== SAMPLE_RATE || wav.channels !== 1 || wav.bitsPerSample !== 16) {
      throw new Error(`clip ${entry.file} must be 24000 Hz, mono, 16-bit PCM`);
    }
    const startMs = scene.narrationStartMs + config.syncOffsetMs;
    clips.push({ startMs, pcm: wav.data });
    totalMs = Math.max(totalMs, startMs + (wav.data.length / 2 / SAMPLE_RATE) * 1000);
  }

  totalMs = Math.round(totalMs);
  const file = path.join(dir, 'narration.wav');
  fs.writeFileSync(file, encodeWav(mixTrack(clips, totalMs, SAMPLE_RATE), SAMPLE_RATE));
  return { file, totalMs, clips: clips.length };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/audio-stage.test.ts

**Context:** Tests for the audio stage using the fixture timeline and durations plus generated tone clips with exactly the fixture durations (2840, 4100 and 5200 ms). With `syncOffsetMs: 60` the clips start at 1260, 4500 and 9450 ms and the track is `17190 + 60 = 17250` ms long.
**Target File:** `tests/audio-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Verify:** `npx vitest run tests/audio-stage.test.ts` → `5 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 7: src/render/args.ts

**Context:** Pure functions that build the ffmpeg render command. `buildVideoFilter` = `fps=<fps>`, then (unless `subtitles` is null) `subtitles=<file>:original_size=<w>x<h>:force_style='...'`, then (draft only) `scale=640:-2`. `buildRenderArgs` produces the full argument list (output cut at `totalMs` with `-t`; video from input 0, audio from input 1). `formatCommand` prints a copy-pasteable shell command.
**Target File:** `src/render/args.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
export interface CaptionStyle {
  fontName: string;
  fontSize: number;
  primaryColour: string;
  outlineColour: string;
  borderStyle: number;
  marginV: number;
}

export interface RenderOptions {
  video: string;
  audio: string;
  subtitles: string | null;
  output: string;
  totalMs: number;
  fps: number;
  width: number;
  height: number;
  draft: boolean;
  style: CaptionStyle;
}

export function buildForceStyle(style: CaptionStyle): string {
  return [
    `FontName=${style.fontName}`,
    `FontSize=${style.fontSize}`,
    `PrimaryColour=${style.primaryColour}`,
    `OutlineColour=${style.outlineColour}`,
    `BorderStyle=${style.borderStyle}`,
    `MarginV=${style.marginV}`,
    'Alignment=2',
  ].join(',');
}

export function buildVideoFilter(o: RenderOptions): string {
  const parts = [`fps=${o.fps}`];
  if (o.subtitles !== null) {
    parts.push(`subtitles=${o.subtitles}:original_size=${o.width}x${o.height}:force_style='${buildForceStyle(o.style)}'`);
  }
  if (o.draft) parts.push('scale=640:-2');
  return parts.join(',');
}

export function buildRenderArgs(o: RenderOptions): string[] {
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    o.video,
    '-i',
    o.audio,
    '-vf',
    buildVideoFilter(o),
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-t',
    (o.totalMs / 1000).toFixed(3),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    o.draft ? 'ultrafast' : 'medium',
    '-crf',
    o.draft ? '32' : '20',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    o.output,
  ];
}

export function shellQuote(arg: string): string {
  return /^[A-Za-z0-9_\-./:=+,%@]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function formatCommand(args: string[]): string {
  return ['ffmpeg', ...args].map(shellQuote).join(' ');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: tests/render-args.test.ts

**Context:** Tests for the render argument builders.
**Target File:** `tests/render-args.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import {
  buildForceStyle,
  buildRenderArgs,
  buildVideoFilter,
  formatCommand,
  type RenderOptions,
} from '../src/render/args';

const style = {
  fontName: 'Arial',
  fontSize: 24,
  primaryColour: '&H00FFFFFF',
  outlineColour: '&H00000000',
  borderStyle: 1,
  marginV: 40,
};

const base: RenderOptions = {
  video: 'video.webm',
  audio: 'narration.wav',
  subtitles: 'captions.srt',
  output: 'demo.mp4',
  totalMs: 12340,
  fps: 30,
  width: 1280,
  height: 800,
  draft: false,
  style,
};

const valueOf = (args: string[], flag: string): string => args[args.indexOf(flag) + 1];
const STYLE =
  'FontName=Arial,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,MarginV=40,Alignment=2';

describe('video filter', () => {
  it('builds the force_style string', () => {
    expect(buildForceStyle(style)).toBe(STYLE);
  });

  it('chains fps and subtitles with the original size', () => {
    expect(buildVideoFilter(base)).toBe(
      `fps=30,subtitles=captions.srt:original_size=1280x800:force_style='${STYLE}'`,
    );
  });

  it('adds the scale step in draft mode', () => {
    expect(buildVideoFilter({ ...base, draft: true }).endsWith(',scale=640:-2')).toBe(true);
  });

  it('omits the subtitles filter when there are no captions', () => {
    expect(buildVideoFilter({ ...base, subtitles: null })).toBe('fps=30');
  });
});

describe('render args', () => {
  it('uses the inputs in order, maps video and audio, and cuts at the track length', () => {
    const args = buildRenderArgs(base);
    expect(args.slice(args.indexOf('-i'), args.indexOf('-i') + 4)).toEqual(['-i', 'video.webm', '-i', 'narration.wav']);
    expect(valueOf(args, '-t')).toBe('12.340');
    expect(args.join(' ')).toContain('-map 0:v:0 -map 1:a:0');
  });

  it('encodes H.264 yuv420p with AAC and faststart in normal mode', () => {
    const args = buildRenderArgs(base);
    expect(valueOf(args, '-c:v')).toBe('libx264');
    expect(valueOf(args, '-pix_fmt')).toBe('yuv420p');
    expect(valueOf(args, '-preset')).toBe('medium');
    expect(valueOf(args, '-crf')).toBe('20');
    expect(valueOf(args, '-c:a')).toBe('aac');
    expect(valueOf(args, '-movflags')).toBe('+faststart');
    expect(args[args.length - 1]).toBe('demo.mp4');
  });

  it('uses a fast preset and a high CRF in draft mode', () => {
    const args = buildRenderArgs({ ...base, draft: true, output: 'demo.draft.mp4' });
    expect(valueOf(args, '-preset')).toBe('ultrafast');
    expect(valueOf(args, '-crf')).toBe('32');
    expect(args[args.length - 1]).toBe('demo.draft.mp4');
  });
});

describe('formatCommand', () => {
  it('quotes only the arguments that need it', () => {
    expect(formatCommand(['-vf', 'a b', 'x'])).toBe("ffmpeg -vf 'a b' x");
    expect(formatCommand(["it's"])).toBe("ffmpeg 'it'\\''s'");
  });
});
```

**Verify:** `npx vitest run tests/render-args.test.ts` → `8 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 9: src/stages/render.ts

**Context:** The render stage. Needs `video.webm` (record), `narration.wav` (audio), `captions.srt` (captions) and `timeline.json` (for the video size) in `.build/<demo>/`; otherwise it names the stage to run. Output length = `narration.wav` length, but never longer than the video file (a warning is returned in that case). An empty `captions.srt` skips the subtitles filter. `dryRun` returns the command without running ffmpeg. The returned `command` starts with `cd <build dir> &&` so it can be pasted into a shell.
**Target File:** `src/stages/render.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { probeDurationMs } from '../audio/ffprobe';
import { buildRenderArgs, formatCommand, shellQuote } from '../render/args';
import { TimelineFileSchema, type Config } from '../schemas/index';

export interface RenderStageOptions {
  root?: string;
  config?: Config;
  draft?: boolean;
  dryRun?: boolean;
}

export interface RenderResult {
  command: string;
  file: string;
  totalMs: number;
  ran: boolean;
  warnings: string[];
}

const REQUIRED: [string, string][] = [
  ['video.webm', 'record'],
  ['narration.wav', 'audio'],
  ['captions.srt', 'captions'],
  ['timeline.json', 'record'],
];

export function renderStage(demo: string, opts: RenderStageOptions = {}): RenderResult {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  for (const [name, stage] of REQUIRED) {
    if (!fs.existsSync(path.join(dir, name))) {
      throw new Error(`${path.join(dir, name)} not found; run "pdg ${stage} ${demo}" first`);
    }
  }
  const config = opts.config ?? loadConfig(root);
  const timeline = readJson(path.join(dir, 'timeline.json'), TimelineFileSchema);
  const warnings: string[] = [];

  let totalMs = probeDurationMs(path.join(dir, 'narration.wav'));
  const videoMs = probeDurationMs(path.join(dir, 'video.webm'));
  if (totalMs > videoMs) {
    warnings.push(`narration track (${totalMs} ms) is longer than the video (${videoMs} ms); cutting at the video end`);
    totalMs = videoMs;
  }

  const draft = opts.draft ?? false;
  const output = draft ? 'demo.draft.mp4' : 'demo.mp4';
  const hasCaptions = fs.statSync(path.join(dir, 'captions.srt')).size > 0;
  const args = buildRenderArgs({
    video: 'video.webm',
    audio: 'narration.wav',
    subtitles: hasCaptions ? 'captions.srt' : null,
    output,
    totalMs,
    fps: config.video.fps,
    width: timeline.size.width,
    height: timeline.size.height,
    draft,
    style: config.captions,
  });
  const command = `cd ${shellQuote(dir)} && ${formatCommand(args)}`;
  const file = path.join(dir, output);

  if (opts.dryRun) return { command, file, totalMs, ran: false, warnings };
  fs.rmSync(file, { force: true });
  execFileSync('ffmpeg', args, { cwd: dir, stdio: 'inherit' });
  if (!fs.existsSync(file)) throw new Error('ffmpeg finished but the output file was not created');
  return { command, file, totalMs, ran: true, warnings };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: tests/render-stage.test.ts

**Context:** Tests for the render stage using the 20-second sample video from E0 (`fixtures/media/sample-20s.webm`, 1280x800) and generated tone tracks. Includes real (draft) ffmpeg encodes, which also proves that the `subtitles` filter works on this machine.
**Target File:** `tests/render-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, writeJson } from '../src/io';
import { probeDurationMs } from '../src/audio/ffprobe';
import { renderStage } from '../src/stages/render';
import { makeToneWav } from '../src/tts/wav';
import { TimelineFileSchema, resolveConfig } from '../src/schemas/index';

const config = resolveConfig({});
const SRT = '1\n00:00:00,500 --> 00:00:02,500\nHello there.\n';

function makeRoot(narrationMs: number, srt: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-render-'));
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), 'fixtures', 'media', 'sample-20s.webm'), path.join(dir, 'video.webm'));
  fs.writeFileSync(path.join(dir, 'narration.wav'), makeToneWav(narrationMs));
  fs.writeFileSync(path.join(dir, 'captions.srt'), srt);
  writeJson(path.join(dir, 'timeline.json'), TimelineFileSchema, {
    version: 1,
    demo: 'demo-a',
    video: 'video.webm',
    size: { width: 1280, height: 800 },
    preRollMs: 0,
    scenes: [
      { id: 'one', startMs: 0, narrationStartMs: null, audioMs: 0, endMs: 1000, caption: null, text: null },
    ],
  });
  return root;
}

describe('renderStage', () => {
  it('dry run returns the command and writes nothing', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, SRT), config, dryRun: true });
    expect(result.ran).toBe(false);
    expect(result.command).toContain('ffmpeg');
    expect(result.command).toContain('subtitles=captions.srt');
    expect(result.command).toContain('-t 6.000');
    expect(fs.existsSync(result.file)).toBe(false);
  });

  it('renders a draft mp4 cut at the narration length', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, SRT), config, draft: true });
    expect(result.ran).toBe(true);
    expect(path.basename(result.file)).toBe('demo.draft.mp4');
    const ms = probeDurationMs(result.file);
    expect(ms).toBeGreaterThan(5750);
    expect(ms).toBeLessThan(6300);
  });

  it('never cuts later than the end of the video and warns', () => {
    const result = renderStage('demo-a', { root: makeRoot(25000, SRT), config, dryRun: true });
    expect(result.warnings).toHaveLength(1);
    expect(result.totalMs).toBeGreaterThan(19800);
    expect(result.totalMs).toBeLessThan(20100);
  });

  it('names the stage to run when an input is missing', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-render-'));
    fs.mkdirSync(buildDir('demo-a', root), { recursive: true });
    expect(() => renderStage('demo-a', { root, config, dryRun: true })).toThrow(/pdg record/);
    fs.copyFileSync(
      path.join(process.cwd(), 'fixtures', 'media', 'sample-20s.webm'),
      path.join(buildDir('demo-a', root), 'video.webm'),
    );
    expect(() => renderStage('demo-a', { root, config, dryRun: true })).toThrow(/pdg audio/);
  });

  it('skips the subtitles filter when captions.srt is empty', () => {
    const result = renderStage('demo-a', { root: makeRoot(6000, ''), config, dryRun: true });
    expect(result.command).not.toContain('subtitles');
  });
});
```

**Verify:** `npx vitest run tests/render-stage.test.ts` → `5 passed` (the draft render takes a few seconds); `npx tsc --noEmit` → no output. If the draft render test fails, STOP and paste the ffmpeg error (it is the libass/subtitles checkpoint).

---

## Prompt 11: src/audio/onset.ts

**Context:** Finds where audible sound starts in a PCM track: the first sample whose absolute value is at least `threshold`. Used by `verify-sync`.
**Target File:** `src/audio/onset.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export function findToneOnsetMs(pcm: Buffer, sampleRate: number, threshold: number): number | null {
  const count = Math.floor(pcm.length / 2);
  for (let i = 0; i < count; i++) {
    if (Math.abs(pcm.readInt16LE(i * 2)) >= threshold) return (i * 1000) / sampleRate;
  }
  return null;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: demos/sync-check/sync-check.spec.ts

**Context:** Demo used by `pdg verify-sync`. The page animates (like a real demo). A silent settle scene, then a narrated scene whose narration starts exactly when the scene starts; the page flashes red immediately after the scene call. If video and audio are in sync, the flash appears in the video at the same time as the beep starts in `narration.wav`. In off mode it just passes.
**Target File:** `demos/sync-check/sync-check.spec.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import { test } from '../../src/demo-fixture';

const html =
  '<body style="margin:0;background:#fff"><style>@keyframes m{from{left:0}to{left:1100px}}' +
  '#b{position:absolute;top:300px;width:100px;height:40px;background:#06c;animation:m 2s linear infinite alternate}</style>' +
  '<div id="b"></div></body>';

test('sync-check', async ({ page, demo }) => {
  await page.setContent(html);
  await demo.scene('settle');
  await demo.wait(1500);
  await demo.scene('beep', 'Beep beep beep.');
  await page.evaluate(() => {
    document.body.style.background = '#f00';
  });
  await demo.wait(1200);
  await page.evaluate(() => {
    document.body.style.background = '#fff';
  });
  await demo.wait(500);
  await demo.scene('done');
  await demo.end();
});
```

**Verify:** `npx playwright test demos/sync-check/sync-check.spec.ts` → `1 passed`.

---

## Prompt 13: src/stages/verify-sync.ts

**Context:** Runs the whole chain for the `sync-check` demo with the offline mock TTS (a pure tone): collect, synthesize (mock), record (`slowMo` 0), audio. Then finds the first flash in `video.webm` (ffmpeg scene detection) and the tone onset in `narration.wav`. `deltaMs = toneOnsetMs - flashVideoMs`; the configured `syncOffsetMs` is what is being verified. PASS if `|delta| <= 50 ms` (about 1.5 frames at 30 fps).
**Target File:** `src/stages/verify-sync.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir } from '../io';
import { loadConfig } from '../config-loader';
import { detectFlashesMs } from '../calibration-detect';
import { parseWav } from '../audio/wav';
import { findToneOnsetMs } from '../audio/onset';
import { MockProvider } from '../tts/mock-provider';
import { audioStage } from './audio';
import { collectStage } from './collect';
import { runRecording } from './record';
import { synthesizeStage } from './synthesize';
import type { Config } from '../schemas/index';

export interface SyncCheckResult {
  flashVideoMs: number;
  toneOnsetMs: number;
  deltaMs: number;
}

export async function verifySyncStage(
  root: string = process.cwd(),
  config: Config = loadConfig(root),
): Promise<SyncCheckResult> {
  const demo = 'sync-check';
  const cfg = { ...config, slowMo: 0 };

  collectStage(demo, root);
  await synthesizeStage(demo, { root, config: cfg, provider: new MockProvider() });
  runRecording(demo, cfg, root, false, true);
  audioStage(demo, { root, config: cfg });

  const dir = buildDir(demo, root);
  const flashes = detectFlashesMs(path.join(dir, 'video.webm'));
  if (flashes.length === 0) throw new Error('verify-sync: no flash was detected in the video');
  const wav = parseWav(fs.readFileSync(path.join(dir, 'narration.wav')));
  const onset = findToneOnsetMs(wav.data, wav.sampleRate, 500);
  if (onset === null) throw new Error('verify-sync: no tone was found in narration.wav');

  const toneOnsetMs = Math.round(onset);
  return { flashVideoMs: flashes[0], toneOnsetMs, deltaMs: toneOnsetMs - flashes[0] };
}

export function formatSyncReport(result: SyncCheckResult, toleranceMs: number = 50): string {
  const verdict = Math.abs(result.deltaMs) <= toleranceMs ? 'PASS' : 'WARN';
  return [
    `sync check: flash in video at ${result.flashVideoMs} ms, tone starts at ${result.toneOnsetMs} ms`,
    `delta (tone - flash): ${result.deltaMs} ms -> ${verdict} (tolerance +-${toleranceMs} ms)`,
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 14: tests/audio-onset-sync.test.ts

**Context:** Tests for `findToneOnsetMs` and `formatSyncReport`.
**Target File:** `tests/audio-onset-sync.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { findToneOnsetMs } from '../src/audio/onset';
import { formatSyncReport } from '../src/stages/verify-sync';

describe('findToneOnsetMs', () => {
  it('finds the first loud sample', () => {
    const pcm = Buffer.alloc(24000 * 2);
    for (let i = 12000; i < 24000; i++) pcm.writeInt16LE(5000, i * 2);
    expect(findToneOnsetMs(pcm, 24000, 500)).toBe(500);
  });

  it('returns null for silence', () => {
    expect(findToneOnsetMs(Buffer.alloc(4800), 24000, 500)).toBeNull();
  });
});

describe('formatSyncReport', () => {
  it('reports PASS inside the tolerance', () => {
    const text = formatSyncReport({ flashVideoMs: 1600, toneOnsetMs: 1580, deltaMs: -20 });
    expect(text).toContain('flash in video at 1600 ms, tone starts at 1580 ms');
    expect(text).toContain('-20 ms -> PASS');
  });

  it('reports WARN outside the tolerance', () => {
    expect(formatSyncReport({ flashVideoMs: 1600, toneOnsetMs: 1680, deltaMs: 80 })).toContain('80 ms -> WARN');
  });
});
```

**Verify:** `npx vitest run tests/audio-onset-sync.test.ts` → `4 passed`.

---

## Prompt 15: src/cli.ts

**Context:** All stage placeholders are gone now, so replace the whole file with the final command set. The commands collect, synthesize, record, calibrate and captions are unchanged from the previous epics; new: `audio`, `render` (`--draft`, `--dry-run`) and `verify-sync`.
**Target File:** `src/cli.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { Command } from 'commander';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { resolveConfig } from './schemas/index';
import { collectStage, formatCollectSummary } from './stages/collect';
import { synthesizeStage, formatSynthesizeTable } from './stages/synthesize';
import { MockProvider } from './tts/mock-provider';
import { recordStage, formatRecordSummary, findOverruns } from './stages/record';
import { calibrateStage, formatCalibration } from './stages/calibrate';
import { captionsStage } from './stages/captions';
import { audioStage } from './stages/audio';
import { renderStage } from './stages/render';
import { verifySyncStage, formatSyncReport } from './stages/verify-sync';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

program
  .command('collect <demo>')
  .description('run the test fast and extract scenes and narration into narration.json')
  .action((demo: string) => {
    console.log(formatCollectSummary(collectStage(demo)));
  });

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

program
  .command('record <demo>')
  .description('record video.webm and timeline.json (needs collected narration and synthesized audio)')
  .option('--headed', 'show the browser window')
  .action((demo: string, options: { headed?: boolean }) => {
    const timeline = recordStage(demo, { headed: options.headed });
    console.log(formatRecordSummary(timeline));
    for (const warning of findOverruns(timeline)) console.warn(`warning: ${warning}`);
  });

program
  .command('calibrate')
  .description('measure the video/timeline sync offset and suggest syncOffsetMs')
  .option('--runs <n>', 'number of recordings', '3')
  .action((options: { runs: string }) => {
    const runs = Number.parseInt(options.runs, 10);
    if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
    console.log(formatCalibration(calibrateStage(runs)));
  });

program
  .command('captions <demo>')
  .description('build captions.srt from timeline.json')
  .action((demo: string) => {
    const result = captionsStage(demo);
    console.log(`${demo}: ${result.cues.length} cues -> ${result.file}`);
    if (result.cues.length === 0) console.warn('warning: no narrated scenes, captions.srt is empty');
  });

program
  .command('audio <demo>')
  .description('build narration.wav: the audio clips placed on the recorded timeline')
  .action((demo: string) => {
    const result = audioStage(demo);
    console.log(`${demo}: ${result.clips} clips -> ${result.file} (${result.totalMs} ms)`);
  });

program
  .command('render <demo>')
  .description('burn captions, add the narration and encode demo.mp4')
  .option('--draft', 'fast low-resolution preview (demo.draft.mp4)')
  .option('--dry-run', 'print the ffmpeg command without running it')
  .action((demo: string, options: { draft?: boolean; dryRun?: boolean }) => {
    const result = renderStage(demo, { draft: options.draft, dryRun: options.dryRun });
    for (const warning of result.warnings) console.warn(`warning: ${warning}`);
    if (result.ran) console.log(`${demo}: rendered ${result.file} (${result.totalMs} ms)`);
    else console.log(result.command);
  });

program
  .command('verify-sync')
  .description('record a flash+beep demo and check that video and narration audio line up')
  .action(async () => {
    console.log(formatSyncReport(await verifySyncStage()));
  });

program
  .command('doctor')
  .description('check the environment')
  .action(async () => {
    const config = resolveConfig({});
    const checks = [...runChecks(), await checkTts(config.tts.baseURL)];
    console.log(formatChecks(checks));
    process.exitCode = doctorExitCode(checks);
  });

program.parseAsync(process.argv).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js --help
node bin/pdg.js doctor
```
Expected: `tsc` no output; help lists collect, synthesize, record, calibrate, captions, audio, render, verify-sync, doctor; `doctor` behaves as before.

---

## Prompt 16: docs/render.md

**Context:** Documentation only.
**Target File:** `docs/render.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```markdown
# Audio track and render

Pipeline order for one demo:

```
node bin/pdg.js collect <demo>
node bin/pdg.js synthesize <demo>
node bin/pdg.js record <demo>
node bin/pdg.js captions <demo>
node bin/pdg.js audio <demo>
node bin/pdg.js render <demo>            # final: .build/<demo>/demo.mp4
node bin/pdg.js render <demo> --draft    # quick 640 px preview: demo.draft.mp4
node bin/pdg.js render <demo> --dry-run  # print the ffmpeg command only
```

- `audio` builds `narration.wav` (24 kHz mono): silence plus each clip at `narrationStartMs + syncOffsetMs`, sample-exact. If you re-synthesize after recording it stops and asks you to record again.
- `render` cuts the video at the end of the narration track (the recorded file has about 0.9 s of frozen frames at the end), burns `captions.srt`, adds the narration and encodes H.264 + AAC.
- Caption look: `captions.fontName`, `fontSize` (pixels at the video size), `primaryColour`, `outlineColour`, `borderStyle`, `marginV` in `pdg.config.ts`. Colours use the ASS format `&HAABBGGRR`.
- `node bin/pdg.js verify-sync` records a flash-and-beep demo with a synthetic tone and reports how far apart the flash (video) and the tone (audio) are. It should print PASS. If it does not, re-run `calibrate` and update `syncOffsetMs`.
```

**Verify:** none.

---

## Review gate E5 (human)

Run the whole chain on the sample demo (re-record first so every artifact matches):
```
npm test
npm run typecheck
node bin/pdg.js collect sample-site
node bin/pdg.js synthesize sample-site
node bin/pdg.js record sample-site
node bin/pdg.js captions sample-site
node bin/pdg.js audio sample-site
node bin/pdg.js render sample-site --dry-run
node bin/pdg.js render sample-site --draft
node bin/pdg.js render sample-site
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,r_frame_rate,sample_rate -of default=nw=1 .build/sample-site/demo.mp4
node bin/pdg.js verify-sync
```
Check:
1. `npm test`: 29 test files, 173 tests, all passed (141 from E0 to E4, plus 5 + 5 + 5 + 8 + 5 + 4 = 32).
2. `typecheck` is silent.
3. The dry run prints one `cd ... && ffmpeg ...` command containing `subtitles=captions.srt:original_size=1280x800:force_style=...`.
4. `ffprobe`: video `h264` 1280x800 at 30 fps, audio `aac` 48000 Hz, duration about the narration track length (last scene end plus `syncOffsetMs`, in the audio command output).
5. Watch `.build/sample-site/demo.mp4` with sound: the voice is not cut off, the cursor/actions match what the narration says, captions appear while the voice speaks, and the video ends right after the last scene (no frozen tail).
6. Caption size: if the text looks too small or too large, change `captions: { fontSize: 32 }` (or similar) in `pdg.config.ts`, re-run `render --draft` and tell me the value that looks right. `FontSize` is in pixels at 1280x800 because of `original_size`; if the size does not seem to change as expected, tell me, because that means the `original_size` assumption is wrong.
7. `verify-sync` prints `PASS`. Run it three times and paste the three `delta` values. If one is WARN, send the output.

If anything fails, send me the failing prompt number and the full output. Do not continue to E6 until E5 is green. Next is E6: orchestration (`pdg run` with stage skipping by input hashes), `pdg new` scaffolding, `lint` (narration length vs speech rate using your measured 54 ms per character, missing durations, duplicate ids), a static `preview` page, and the secrets/PII guidance.
