# prd-demo-gen — E3 Implementation Plan (Record & timeline)

**Scope:** record mode of the `demo` fixture (screencast owned by the fixture, `t0`, scene holds driven by the audio durations, stale-audio guard), `timeline.json` writer, `pdg record <demo>`, and `pdg calibrate` (measures the video/timeline sync offset).
**Exit criteria:** `pdg record sample-site` produces `video.webm` and a valid `timeline.json` in which every audio clip ends before its scene ends; `pdg calibrate` prints a stable suggested `syncOffsetMs`.

## Measured facts this plan is built on (from the probes on the target machine)

- `onFrame` timestamps are epoch milliseconds. The first frame arrives about 20 ms after `screencast.start()` resolves. The video file is constant frame rate (`fps` option: 25 default, 30 when set).
- `t0` = `Date.now()` right after `screencast.start()` resolves. Content appears in the video about +60 to +76 ms later than the timeline says while the page animates (about -47 ms on a static page). `syncOffsetMs` (video position = timeline time + `syncOffsetMs`) absorbs this; it is measured by `pdg calibrate` and used in E5.
- The video file continues about 0.9 s after `screencast.stop()` (frozen tail). The render stage (E5) trims at the last scene end, so nothing here depends on the file length.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any file from E0 to E2 unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, Playwright 1.64.1.
6. IMPORTANT: Prompts 3 to 12 change shared types step by step. `npx tsc --noEmit` is NOT expected to be green until Prompt 13 is done. Only run the commands a prompt lists.

Prompts must be run in order.

---

## Prompt 1: src/schemas/config.ts

**Context:** Add a `trace` option (default `true`). Playwright's trace in record mode might conflict with the screencast; this option is the escape hatch (set `trace: false` in `pdg.config.ts`).
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: inside `ConfigSchema`, the line `  slowMo: z.number().int().min(0).default(1000),`
Instruction: add this new line directly after it.
```ts
  trace: z.boolean().default(true),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: playwright.config.ts

**Context:** Use the new `trace` option: the trace is on only in record mode and only if `config.trace` is true.
**Target File:** `playwright.config.ts` (edit)

**Change 1:**
Identifier: the line `    trace: recording ? 'on' : 'off',`
Instruction: replace that line with:
```ts
    trace: recording && run !== null && run.config.trace ? 'on' : 'off',
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: src/runtime/types.ts

**Context:** Extend the helper types. `DemoHandle` gets `start()` (called by the fixture before the test body; starts the screencast in record mode) and `Demo` gets `elapsedMs()` (milliseconds since `t0` in record mode, `0` otherwise).
**Target File:** `src/runtime/types.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
export interface SceneOptions {
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
}

export interface Demo {
  scene(id: string, narration?: string | null, opts?: SceneOptions): Promise<void>;
  wait(ms: number): Promise<void>;
  end(): Promise<void>;
  elapsedMs(): number;
}

export interface DemoHandle extends Demo {
  start(): Promise<void>;
  finish(passed: boolean): Promise<void>;
}
```

**Verify:** none (type-check is not green until Prompt 13).

---

## Prompt 4: src/runtime/clock.ts

**Context:** An injectable clock so the record logic can be unit-tested with fake time.
**Target File:** `src/runtime/clock.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};
```

**Verify:** none.

---

## Prompt 5: src/runtime/pacing.ts

**Context:** The hold rule: at the end of a narrated scene, wait `max(0, offsetMs + audioMs + padMs - elapsedMs)`. If the actions took longer than the audio, there is no hold.
**Target File:** `src/runtime/pacing.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface HoldInput {
  offsetMs: number;
  audioMs: number;
  padMs: number;
  elapsedMs: number;
}

export function computeHoldMs(input: HoldInput): number {
  return Math.max(0, input.offsetMs + input.audioMs + input.padMs - input.elapsedMs);
}
```

**Verify:** none.

---

## Prompt 6: src/runtime/timeline-builder.ts

**Context:** Collects finished scenes into the `timeline.json` structure. One scene is open at a time. A scene that is still open when the file is built (test failed) is not included.
**Target File:** `src/runtime/timeline-builder.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { TimelineFile, TimelineScene } from '../schemas/index';

export type OpenScene = Omit<TimelineScene, 'endMs'>;

export class TimelineBuilder {
  private readonly scenes: TimelineScene[] = [];
  private current: OpenScene | null = null;

  open(scene: OpenScene): void {
    if (this.current !== null) throw new Error('internal: a scene is already open');
    this.current = scene;
  }

  close(endMs: number): void {
    if (this.current === null) return;
    this.scenes.push({ ...this.current, endMs: Math.max(endMs, this.current.startMs) });
    this.current = null;
  }

  toFile(demo: string, video: string, size: { width: number; height: number }): TimelineFile {
    return {
      version: 1,
      demo,
      video,
      size,
      preRollMs: this.scenes.length > 0 ? this.scenes[0].startMs : 0,
      scenes: this.scenes.map((s) => ({ ...s })),
    };
  }
}
```

**Verify:** none.

---

## Prompt 7: tests/pacing-timeline.test.ts

**Context:** Tests for `computeHoldMs` and `TimelineBuilder`.
**Target File:** `tests/pacing-timeline.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { computeHoldMs } from '../src/runtime/pacing';
import { TimelineBuilder } from '../src/runtime/timeline-builder';
import { TimelineFileSchema } from '../src/schemas/index';

describe('computeHoldMs', () => {
  it('holds for the remaining audio time plus padding', () => {
    expect(computeHoldMs({ offsetMs: 0, audioMs: 2000, padMs: 400, elapsedMs: 500 })).toBe(1900);
  });

  it('does not hold when the actions outlast the audio', () => {
    expect(computeHoldMs({ offsetMs: 0, audioMs: 2000, padMs: 400, elapsedMs: 5000 })).toBe(0);
  });

  it('counts the narration offset', () => {
    expect(computeHoldMs({ offsetMs: 250, audioMs: 1000, padMs: 100, elapsedMs: 0 })).toBe(1350);
  });
});

describe('TimelineBuilder', () => {
  const scene = (id: string, startMs: number) => ({
    id,
    startMs,
    narrationStartMs: null,
    audioMs: 0,
    caption: null,
    text: null,
  });

  it('builds a valid timeline with preRollMs from the first scene', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 300));
    b.close(900);
    b.open(scene('two', 900));
    b.close(1500);
    const file = b.toFile('demo-a', 'video.webm', { width: 1280, height: 800 });
    expect(file.preRollMs).toBe(300);
    expect(file.scenes.map((s) => s.endMs)).toEqual([900, 1500]);
    expect(TimelineFileSchema.safeParse(file).success).toBe(true);
  });

  it('leaves out a scene that was never closed', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 0));
    b.close(100);
    b.open(scene('two', 100));
    expect(b.toFile('d', 'video.webm', { width: 1, height: 1 }).scenes).toHaveLength(1);
  });

  it('rejects opening a second scene before closing the first', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 0));
    expect(() => b.open(scene('two', 1))).toThrow(/already open/);
  });

  it('never produces endMs before startMs', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 500));
    b.close(100);
    expect(b.toFile('d', 'video.webm', { width: 1, height: 1 }).scenes[0].endMs).toBe(500);
  });
});
```

**Verify:** `npx vitest run tests/pacing-timeline.test.ts` → `7 passed`.

---

## Prompt 8: src/tts/scene-hash.ts

**Context:** One shared definition of "the speech text of a scene" and "its audio hash", used by both `synthesize` (to store the hash) and `record` (to detect stale audio). Same inputs as the E2 cache key: normalised speech text, model, voice, speed, format, extra, audio processing settings.
**Target File:** `src/tts/scene-hash.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { Config } from '../schemas/index';
import { cacheKey } from './cache';
import { normalizeSpeech } from './normalize';

export function speechText(source: string, config: Config): string {
  return normalizeSpeech(source, config.pronunciations);
}

export function sceneHash(text: string, config: Config): string {
  return `sha256:${cacheKey({
    text,
    model: config.tts.model,
    voice: config.tts.voice,
    speed: config.tts.speed,
    format: config.tts.format,
    extra: config.tts.extra,
    processing: {
      trimSilence: config.audio.trimSilence,
      loudnessLUFS: config.audio.loudnessLUFS,
    },
  })}`;
}
```

**Verify:** none.

---

## Prompt 9: src/stages/synthesize.ts

**Context:** Make the synthesize stage use the shared helpers (no behaviour change). Three edits.
**Target File:** `src/stages/synthesize.ts` (edit)

**Change 1:**
Identifier: the two import lines `import { cacheKey } from '../tts/cache';` and `import { normalizeSpeech } from '../tts/normalize';`
Instruction: replace both lines with this single line.
```ts
import { sceneHash, speechText } from '../tts/scene-hash';
```

**Change 2:**
Identifier: inside the `for (const scene of narrated)` loop, the statement beginning `const text = normalizeSpeech(` (one line)
Instruction: replace that line with:
```ts
    const text = speechText(scene.tts ?? (scene.narration as string), config);
```

**Change 3:**
Identifier: the statement beginning `const hash = \`sha256:${cacheKey({` and ending with the line `    })}\`;` (it spans 9 lines: from `const hash` down to and including `processing,` and `})}\`;`)
Instruction: replace the whole multi-line statement with:
```ts
    const hash = sceneHash(text, config);
```
(Keep the earlier `const processing = { ... };` line near the top of the function: it is still used by `processClip`.)

**Verify:** `npx vitest run tests/synthesize.test.ts` → `9 passed`.

---

## Prompt 10: tests/scene-hash.test.ts

**Context:** Tests for the shared helpers, including a consistency check against what `synthesize` actually stores.
**Target File:** `tests/scene-hash.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Verify:** `npx vitest run tests/scene-hash.test.ts tests/synthesize.test.ts` → `13 passed`.

---

## Prompt 11: src/runtime/record-demo.ts

**Context:** The record-mode `demo`. Behaviour:
- `start()`: read `durations.json` from `run.outDir` if present, delete a stale `video.webm`, start the screencast (`path`, `size` and `fps` from the config), set `t0 = now` right after `start` resolves, then enable `showActions` with the cursor and the action title hidden.
- `scene(id, narration, opts)`: validate (same rules as collect), for narrated scenes require a `durations.json` entry whose hash equals the current scene hash (else fail with a message telling the user to run `pdg synthesize`), close the previous scene (holding if needed), then open the new one. Times are measured from `t0` after the previous hold.
- A scene's hold happens only for narrated scenes: `computeHoldMs(offsetMs, audioMs, padMs, elapsed)`. `padMs` defaults to the config `padMs`.
- `caption` in the timeline = `opts.caption ?? narration`; `text` = the speech text; silent scenes get `null` for both.
- `wait(ms)` sleeps. `end()` closes the last scene (with hold) and forbids further scenes. `elapsedMs()` is `now - t0`.
- `finish(passed)`: if passed, close the last scene (with hold); always stop the screencast; only if passed write `timeline.json`.
**Target File:** `src/runtime/record-demo.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { readJson, writeJson } from '../io';
import { DurationsFileSchema, TimelineFileSchema, type DurationsFile, type Run } from '../schemas/index';
import { sceneHash, speechText } from '../tts/scene-hash';
import { SceneCollector } from './collector';
import { realClock, type Clock } from './clock';
import { computeHoldMs } from './pacing';
import { TimelineBuilder } from './timeline-builder';
import type { DemoHandle } from './types';

interface CurrentScene {
  startAbs: number;
  offsetMs: number;
  audioMs: number;
  padMs: number;
  narrated: boolean;
}

export function createRecordDemo(run: Run, page: Page, clock: Clock = realClock): DemoHandle {
  const collector = new SceneCollector(run.demo);
  const builder = new TimelineBuilder();
  const videoFile = path.join(run.outDir, 'video.webm');
  const size = { width: run.config.video.width, height: run.config.video.height };
  let durations: DurationsFile | null = null;
  let t0 = 0;
  let current: CurrentScene | null = null;
  let ended = false;

  async function closeScene(): Promise<void> {
    if (current === null) return;
    const c = current;
    current = null;
    if (c.narrated) {
      const holdMs = computeHoldMs({
        offsetMs: c.offsetMs,
        audioMs: c.audioMs,
        padMs: c.padMs,
        elapsedMs: clock.now() - c.startAbs,
      });
      if (holdMs > 0) await clock.sleep(holdMs);
    }
    builder.close(clock.now() - t0);
  }

  return {
    async start() {
      fs.mkdirSync(run.outDir, { recursive: true });
      const durationsPath = path.join(run.outDir, 'durations.json');
      durations = fs.existsSync(durationsPath) ? readJson(durationsPath, DurationsFileSchema) : null;
      fs.rmSync(videoFile, { force: true });
      await page.screencast.start({ path: videoFile, size, fps: run.config.video.fps });
      t0 = clock.now();
      await page.screencast.showActions({ cursor: 'pointer', style: { title: 'display: none' } });
    },

    async scene(id, narration, opts) {
      if (ended) throw new Error('demo.scene: called after demo.end()');
      collector.add(id, narration, opts);

      let audioMs = 0;
      let text: string | null = null;
      let caption: string | null = null;
      if (narration !== undefined && narration !== null) {
        text = speechText(opts?.tts ?? narration, run.config);
        const entry = durations?.scenes[id];
        if (entry === undefined) {
          throw new Error(`record: no audio for scene "${id}"; run "pdg synthesize ${run.demo}" first`);
        }
        if (entry.hash !== sceneHash(text, run.config)) {
          throw new Error(
            `record: audio for scene "${id}" is out of date (text or settings changed); run "pdg synthesize ${run.demo}"`,
          );
        }
        audioMs = entry.durationMs;
        caption = opts?.caption ?? narration;
      }

      await closeScene();
      const startAbs = clock.now();
      const startMs = startAbs - t0;
      const offsetMs = opts?.offsetMs ?? 0;
      builder.open({
        id,
        startMs,
        narrationStartMs: text === null ? null : startMs + offsetMs,
        audioMs,
        caption,
        text,
      });
      current = {
        startAbs,
        offsetMs,
        audioMs,
        padMs: opts?.padMs ?? run.config.padMs,
        narrated: text !== null,
      };
    },

    async wait(ms) {
      await clock.sleep(ms);
    },

    async end() {
      await closeScene();
      ended = true;
    },

    elapsedMs() {
      return clock.now() - t0;
    },

    async finish(passed) {
      if (passed) await closeScene();
      await page.screencast.stop();
      if (!passed) return;
      writeJson(path.join(run.outDir, 'timeline.json'), TimelineFileSchema, builder.toFile(run.demo, 'video.webm', size));
    },
  };
}
```

**Verify:** none (type-check is not green until Prompt 13).

---

## Prompt 12: tests/record-demo.test.ts

**Context:** Unit tests for the record logic using a fake `page` (screencast stubs) and a fake clock that only moves when the test or `sleep` advances it, so every number is exact.
**Target File:** `tests/record-demo.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { readJson, writeJson } from '../src/io';
import { createRecordDemo } from '../src/runtime/record-demo';
import { sceneHash, speechText } from '../src/tts/scene-hash';
import { DurationsFileSchema, TimelineFileSchema, resolveConfig, type Run } from '../src/schemas/index';

const config = resolveConfig({});

function makeRun(): Run {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-rec-'));
  return { version: 1, mode: 'record', demo: 'demo-a', outDir, config };
}

function writeDurations(run: Run, entries: Record<string, { text: string; ms: number }>): void {
  const scenes: Record<string, { file: string; durationMs: number; hash: string }> = {};
  for (const [id, e] of Object.entries(entries)) {
    scenes[id] = {
      file: `audio/${id}.wav`,
      durationMs: e.ms,
      hash: sceneHash(speechText(e.text, run.config), run.config),
    };
  }
  writeJson(path.join(run.outDir, 'durations.json'), DurationsFileSchema, {
    version: 1,
    tts: { baseURL: 'http://x/v1', model: 'kokoro', voice: 'af_heart', speed: 1 },
    scenes,
  });
}

function fakePage() {
  const calls = { start: undefined as any, stopped: 0, actions: 0 };
  const page = {
    screencast: {
      start: async (options: unknown) => {
        calls.start = options;
        return {};
      },
      showActions: async () => {
        calls.actions += 1;
        return {};
      },
      stop: async () => {
        calls.stopped += 1;
      },
    },
  } as unknown as Page;
  return { page, calls };
}

function fakeClock(start = 1000) {
  const clock = {
    t: start,
    now: () => clock.t,
    sleep: async (ms: number) => {
      clock.t += ms;
    },
  };
  return clock;
}

const timelineOf = (run: Run) => readJson(path.join(run.outDir, 'timeline.json'), TimelineFileSchema);

describe('record demo', () => {
  it('starts the screencast with the configured path, size and fps', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    await createRecordDemo(run, page, fakeClock()).start();
    expect(calls.start).toEqual({
      path: path.join(run.outDir, 'video.webm'),
      size: { width: 1280, height: 800 },
      fps: 30,
    });
    expect(calls.actions).toBe(1);
  });

  it('holds a narrated scene until audio and padding are done and writes the timeline', async () => {
    const run = makeRun();
    writeDurations(run, { one: { text: 'Hello there.', ms: 2000 } });
    const { page, calls } = fakePage();
    const clock = fakeClock(1000);
    const demo = createRecordDemo(run, page, clock);
    await demo.start();
    clock.t += 300;
    await demo.scene('one', 'Hello there.');
    clock.t += 500;
    await demo.scene('two');
    clock.t += 700;
    await demo.end();
    await demo.finish(true);
    const tl = timelineOf(run);
    expect(tl.preRollMs).toBe(300);
    expect(tl.scenes).toEqual([
      { id: 'one', startMs: 300, narrationStartMs: 300, audioMs: 2000, endMs: 2700, caption: 'Hello there.', text: 'Hello there.' },
      { id: 'two', startMs: 2700, narrationStartMs: null, audioMs: 0, endMs: 3400, caption: null, text: null },
    ]);
    expect(calls.stopped).toBe(1);
  });

  it('does not hold when the actions outlast the audio', async () => {
    const run = makeRun();
    writeDurations(run, { one: { text: 'Hello there.', ms: 1000 } });
    const clock = fakeClock(1000);
    const demo = createRecordDemo(run, fakePage().page, clock);
    await demo.start();
    await demo.scene('one', 'Hello there.');
    clock.t += 2500;
    await demo.end();
    await demo.finish(true);
    expect(timelineOf(run).scenes[0].endMs).toBe(2500);
  });

  it('counts offsetMs and a padMs override in the hold', async () => {
    const run = makeRun();
    writeDurations(run, { one: { text: 'Hello there.', ms: 1000 } });
    const demo = createRecordDemo(run, fakePage().page, fakeClock(1000));
    await demo.start();
    await demo.scene('one', 'Hello there.', { offsetMs: 250, padMs: 100 });
    await demo.end();
    await demo.finish(true);
    const s = timelineOf(run).scenes[0];
    expect(s.narrationStartMs).toBe(250);
    expect(s.endMs).toBe(1350);
  });

  it('uses the caption override and the tts text', async () => {
    const run = makeRun();
    writeDurations(run, { one: { text: 'Spoken.', ms: 1000 } });
    const demo = createRecordDemo(run, fakePage().page, fakeClock());
    await demo.start();
    await demo.scene('one', 'Original.', { caption: 'Cap', tts: 'Spoken.' });
    await demo.end();
    await demo.finish(true);
    expect(timelineOf(run).scenes[0]).toMatchObject({ caption: 'Cap', text: 'Spoken.' });
  });

  it('fails when a narrated scene has no audio entry', async () => {
    const run = makeRun();
    writeDurations(run, {});
    const demo = createRecordDemo(run, fakePage().page, fakeClock());
    await demo.start();
    await expect(demo.scene('one', 'Hello there.')).rejects.toThrow(/pdg synthesize/);
  });

  it('fails when the audio is out of date', async () => {
    const run = makeRun();
    writeDurations(run, { one: { text: 'Old text.', ms: 1000 } });
    const demo = createRecordDemo(run, fakePage().page, fakeClock());
    await demo.start();
    await expect(demo.scene('one', 'New text.')).rejects.toThrow(/out of date/);
  });

  it('rejects a scene after demo.end()', async () => {
    const run = makeRun();
    const demo = createRecordDemo(run, fakePage().page, fakeClock());
    await demo.start();
    await demo.scene('one');
    await demo.end();
    await expect(demo.scene('two')).rejects.toThrow(/after demo\.end/);
  });

  it('stops the screencast but writes no timeline when the test failed', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    const demo = createRecordDemo(run, page, fakeClock());
    await demo.start();
    await demo.scene('one');
    await demo.finish(false);
    expect(calls.stopped).toBe(1);
    expect(fs.existsSync(path.join(run.outDir, 'timeline.json'))).toBe(false);
  });

  it('wait() advances time and elapsedMs() is relative to t0', async () => {
    const run = makeRun();
    const demo = createRecordDemo(run, fakePage().page, fakeClock(5000));
    await demo.start();
    await demo.wait(250);
    expect(demo.elapsedMs()).toBe(250);
  });
});
```

**Verify:** `npx vitest run tests/record-demo.test.ts` → `10 passed`.

---

## Prompt 13: src/runtime/demo.ts

**Context:** `createDemo` now takes an optional `page` and returns the real record demo for record mode (a page is required there). Off and collect demos get the new members `start` and `elapsedMs`.
**Target File:** `src/runtime/demo.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { writeJson } from '../io';
import { NarrationFileSchema, type Run } from '../schemas/index';
import { SceneCollector } from './collector';
import { createRecordDemo } from './record-demo';
import type { DemoHandle } from './types';

function offDemo(): DemoHandle {
  return {
    start: async () => {},
    scene: async () => {},
    wait: async () => {},
    end: async () => {},
    elapsedMs: () => 0,
    finish: async () => {},
  };
}

function collectDemo(run: Run): DemoHandle {
  const collector = new SceneCollector(run.demo);
  return {
    start: async () => {},
    scene: async (id, narration, opts) => {
      collector.add(id, narration, opts);
    },
    wait: async () => {},
    end: async () => {},
    elapsedMs: () => 0,
    finish: async (passed) => {
      if (!passed) return;
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}

export function createDemo(run: Run | null, page?: Page): DemoHandle {
  if (run === null) return offDemo();
  if (run.mode === 'record') {
    if (page === undefined) throw new Error('pdg: record mode needs a page');
    return createRecordDemo(run, page);
  }
  return collectDemo(run);
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in `tests/demo-runtime.test.ts` and `src/demo-fixture.ts` (fixed in Prompts 14 and 15). Errors in other files are not expected.

---

## Prompt 14: tests/demo-runtime.test.ts

**Context:** The old test asserted that record mode throws "not implemented". Replace it.
**Target File:** `tests/demo-runtime.test.ts` (edit)

**Change 1:**
Identifier: the whole test block that starts with `it('record mode is not implemented yet', () => {` and ends with its closing `});` (3 lines)
Instruction: replace that block with:
```ts
  it('record mode needs a page', () => {
    expect(() => createDemo(makeRun('record'))).toThrow(/needs a page/);
  });
```

**Verify:** `npx vitest run tests/demo-runtime.test.ts` → `7 passed`.

---

## Prompt 15: src/demo-fixture.ts

**Context:** The fixture now passes the `page` to `createDemo` and calls `start()` before the test body (this is where the screencast starts in record mode).
**Target File:** `src/demo-fixture.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { test as base, expect } from '@playwright/test';
import { loadRun } from './runtime/run-file';
import { createDemo } from './runtime/demo';
import type { DemoHandle } from './runtime/types';

export const test = base.extend<{ demo: DemoHandle }>({
  demo: async ({ page }, use, testInfo) => {
    const demo = createDemo(loadRun(), page);
    await demo.start();
    await use(demo);
    await demo.finish(testInfo.status === 'passed');
  },
});

export { expect };
export type { Demo, SceneOptions } from './runtime/types';
```

**Verify:**
```
npx tsc --noEmit
npx vitest run
npx playwright test demos/sample-site/sample-site.spec.ts
```
Expected: `tsc` no output; vitest all passed (about 18 test files so far, nothing failing); the plain Playwright run prints `1 passed` (off mode still works).

---

## Prompt 16: src/runner.ts

**Context:** `runPlaywright` must accept extra CLI arguments (needed for `--headed`).
**Target File:** `src/runner.ts` (edit)

**Change 1:**
Identifier: the whole function `export function runPlaywright(...) { ... }` (from its `export function` line to its closing `}`)
Instruction: replace the whole function with:
```ts
export function runPlaywright(
  specRelPath: string,
  runFile: string,
  root: string = process.cwd(),
  extraArgs: string[] = [],
): number {
  const result = spawnSync('npx', ['playwright', 'test', specRelPath, ...extraArgs], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, [RUN_ENV]: runFile },
  });
  return result.status ?? 1;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 17: src/stages/record.ts

**Context:** The record stage. `runRecording` does the work (also used by calibrate): checks the spec (and optionally `durations.json`), writes `run.json` in record mode, deletes stale `video.webm`/`timeline.json`, runs Playwright (optionally headed), then verifies both artifacts and validates the timeline. `findOverruns` reports scenes whose audio ends after the scene ends. `formatRecordSummary` prints the result.
**Target File:** `src/stages/record.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { runPlaywright, writeRunFile } from '../runner';
import { TimelineFileSchema, type Config, type TimelineFile } from '../schemas/index';

export interface RecordOptions {
  root?: string;
  headed?: boolean;
  config?: Config;
}

export function runRecording(
  demo: string,
  config: Config,
  root: string,
  headed: boolean,
  requireDurations: boolean,
): TimelineFile {
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const durationsPath = path.join(dir, 'durations.json');
  if (requireDurations && !fs.existsSync(durationsPath)) {
    throw new Error(`${durationsPath} not found; run "pdg collect ${demo}" and "pdg synthesize ${demo}" first`);
  }

  const runFile = writeRunFile('record', demo, config, root);
  const video = path.join(dir, 'video.webm');
  const timeline = path.join(dir, 'timeline.json');
  fs.rmSync(video, { force: true });
  fs.rmSync(timeline, { force: true });

  const status = runPlaywright(path.relative(root, spec), runFile, root, headed ? ['--headed'] : []);
  if (status !== 0) throw new Error(`playwright exited with status ${status}; no timeline written`);
  if (!fs.existsSync(video)) throw new Error('the test passed but video.webm was not written');
  if (!fs.existsSync(timeline)) {
    throw new Error('the test passed but timeline.json was not written (does the test use the "demo" fixture?)');
  }
  const file = readJson(timeline, TimelineFileSchema);
  if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
  return file;
}

export function recordStage(demo: string, opts: RecordOptions = {}): TimelineFile {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root);
  return runRecording(demo, config, root, opts.headed ?? false, true);
}

export function findOverruns(timeline: TimelineFile): string[] {
  const problems: string[] = [];
  for (const s of timeline.scenes) {
    if (s.narrationStartMs === null) continue;
    const over = s.narrationStartMs + s.audioMs - s.endMs;
    if (over > 0) problems.push(`${s.id}: audio ends ${over} ms after the scene ends`);
  }
  return problems;
}

export function formatRecordSummary(timeline: TimelineFile): string {
  const last = timeline.scenes[timeline.scenes.length - 1];
  const lines = timeline.scenes.map(
    (s, i) => `  ${i + 1}. ${s.id}  ${s.startMs}-${s.endMs} ms (audio ${s.audioMs} ms)`,
  );
  return [
    `${timeline.demo}: ${timeline.scenes.length} scenes, preroll ${timeline.preRollMs} ms, ends at ${last.endMs} ms`,
    ...lines,
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 18: tests/record-stage.test.ts

**Context:** Tests for the pure helpers `findOverruns` and `formatRecordSummary`, using the committed timeline fixture.
**Target File:** `tests/record-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { findOverruns, formatRecordSummary } from '../src/stages/record';
import { TimelineFileSchema } from '../src/schemas/index';

const timeline = () => readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'timeline.json'), TimelineFileSchema);

describe('findOverruns', () => {
  it('reports nothing for the fixture timeline', () => {
    expect(findOverruns(timeline())).toEqual([]);
  });

  it('reports a scene whose audio ends after the scene ends', () => {
    const t = timeline();
    t.scenes[0].audioMs = 5000;
    expect(findOverruns(t)).toEqual(['load-data: audio ends 1760 ms after the scene ends']);
  });
});

describe('formatRecordSummary', () => {
  it('prints a header with scene count, preroll and the end time', () => {
    const lines = formatRecordSummary(timeline()).split('\n');
    expect(lines[0]).toBe('gsc-insight: 4 scenes, preroll 1200 ms, ends at 17190 ms');
    expect(lines).toHaveLength(5);
  });

  it('prints one line per scene with times and audio length', () => {
    const lines = formatRecordSummary(timeline()).split('\n');
    expect(lines[1]).toBe('  1. load-data  1200-4440 ms (audio 2840 ms)');
    expect(lines[4]).toBe('  4. outro  15190-17190 ms (audio 0 ms)');
  });
});
```
(The first scene of the fixture has `narrationStartMs` 1200 and `endMs` 4440; with `audioMs` 5000 the overrun is 1200 + 5000 - 4440 = 1760 ms.)

**Verify:** `npx vitest run tests/record-stage.test.ts` → `4 passed`.

---

## Prompt 19: src/calibration-detect.ts

**Context:** Helpers for calibration: find scene changes (the red flash on/off) in a video with ffmpeg (`select='gt(scene,0.3)',showinfo`), parse the `pts_time` values into milliseconds, and a median helper.
**Target File:** `src/calibration-detect.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { spawnSync } from 'node:child_process';

export function parseScenePts(stderr: string): number[] {
  return [...stderr.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Math.round(Number(m[1]) * 1000));
}

export function detectFlashesMs(video: string): number[] {
  const result = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', video, '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  return parseScenePts(result.stderr ?? '');
}

export function median(values: number[]): number {
  if (values.length === 0) throw new Error('median of an empty list');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 20: demos/calibration/calibration.spec.ts

**Context:** The built-in calibration demo. An animated bar keeps the page "busy" (frames stream, like a real demo). After a silent settle scene, the page flashes red once. The spec stores the flash moment on the timeline clock (`demo.elapsedMs()` taken just before triggering the flash) in `.build/calibration/flash.json`. `pdg calibrate` compares it with where the flash appears in the video. In off mode it just passes.
**Target File:** `demos/calibration/calibration.spec.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from '../../src/demo-fixture';

const html =
  '<body style="margin:0;background:#fff"><style>@keyframes m{from{left:0}to{left:1100px}}' +
  '#b{position:absolute;top:300px;width:100px;height:40px;background:#06c;animation:m 2s linear infinite alternate}</style>' +
  '<div id="b"></div></body>';

test('calibration', async ({ page, demo }) => {
  await page.setContent(html);
  await demo.scene('settle');
  await demo.wait(1500);
  await demo.scene('flash');
  const flashMs = demo.elapsedMs();
  await page.evaluate(() => {
    document.body.style.background = '#f00';
  });
  await demo.wait(1000);
  await page.evaluate(() => {
    document.body.style.background = '#fff';
  });
  await demo.wait(500);
  await demo.scene('done');
  await demo.end();

  const dir = path.join(process.cwd(), '.build', 'calibration');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'flash.json'), JSON.stringify({ flashMs }));
});
```

**Verify:**
```
npx tsc --noEmit
npx playwright test demos/calibration/calibration.spec.ts
```
Expected: `tsc` no output; Playwright `1 passed` (off mode).

---

## Prompt 21: src/stages/calibrate.ts

**Context:** `calibrateOnce` records the calibration demo (with `slowMo` forced to 0 and `syncOffsetMs` 0), reads the flash time from `flash.json`, detects the first flash in the video, and returns `offset = videoFlashMs - timelineFlashMs` (positive means the video lags the timeline). `calibrateStage` repeats this and suggests the median.
**Target File:** `src/stages/calibrate.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir } from '../io';
import { loadConfig } from '../config-loader';
import { detectFlashesMs, median } from '../calibration-detect';
import { runRecording } from './record';
import type { Config } from '../schemas/index';

export interface CalibrationRun {
  flashTimelineMs: number;
  flashVideoMs: number;
  offsetMs: number;
}

export interface CalibrationResult {
  runs: CalibrationRun[];
  suggestedMs: number;
}

export function calibrateOnce(root: string, config: Config): CalibrationRun {
  const dir = buildDir('calibration', root);
  const flashFile = path.join(dir, 'flash.json');
  fs.rmSync(flashFile, { force: true });

  runRecording('calibration', { ...config, slowMo: 0, syncOffsetMs: 0 }, root, false, false);

  if (!fs.existsSync(flashFile)) throw new Error('calibration: flash.json was not written');
  const flash = JSON.parse(fs.readFileSync(flashFile, 'utf8')) as { flashMs?: unknown };
  if (typeof flash.flashMs !== 'number') throw new Error('calibration: flash.json has no flashMs number');

  const flashes = detectFlashesMs(path.join(dir, 'video.webm'));
  if (flashes.length === 0) throw new Error('calibration: no flash was detected in the video');
  return { flashTimelineMs: flash.flashMs, flashVideoMs: flashes[0], offsetMs: flashes[0] - flash.flashMs };
}

export function calibrateStage(
  runs: number,
  root: string = process.cwd(),
  config: Config = loadConfig(root),
): CalibrationResult {
  const results: CalibrationRun[] = [];
  for (let i = 0; i < runs; i++) results.push(calibrateOnce(root, config));
  return { runs: results, suggestedMs: median(results.map((r) => r.offsetMs)) };
}

export function formatCalibration(result: CalibrationResult): string {
  const lines = result.runs.map(
    (r, i) =>
      `  run ${i + 1}: flash at ${r.flashTimelineMs} ms (timeline), ${r.flashVideoMs} ms (video) -> offset ${r.offsetMs} ms`,
  );
  return [
    'calibration results:',
    ...lines,
    `suggested syncOffsetMs: ${result.suggestedMs}`,
    'set it in pdg.config.ts as: syncOffsetMs: <value>',
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 22: tests/calibrate.test.ts

**Context:** Tests for the pure calibration helpers.
**Target File:** `tests/calibrate.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { median, parseScenePts } from '../src/calibration-detect';
import { formatCalibration } from '../src/stages/calibrate';

describe('parseScenePts', () => {
  it('extracts pts_time values as milliseconds', () => {
    const stderr = [
      '[Parsed_showinfo_1 @ 0x1] n:   0 pts:  49 pts_time:1.96 duration: 1',
      'something else',
      '[Parsed_showinfo_1 @ 0x1] n:   1 pts:  74 pts_time:2.96 duration: 1',
    ].join('\n');
    expect(parseScenePts(stderr)).toEqual([1960, 2960]);
  });
});

describe('median', () => {
  it('handles odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
  });

  it('rejects an empty list', () => {
    expect(() => median([])).toThrow(/empty/);
  });
});

describe('formatCalibration', () => {
  it('lists every run and the suggested value', () => {
    const text = formatCalibration({
      runs: [
        { flashTimelineMs: 1500, flashVideoMs: 1573, offsetMs: 73 },
        { flashTimelineMs: 1502, flashVideoMs: 1567, offsetMs: 65 },
      ],
      suggestedMs: 69,
    });
    expect(text).toContain('run 1: flash at 1500 ms (timeline), 1573 ms (video) -> offset 73 ms');
    expect(text).toContain('run 2:');
    expect(text).toContain('suggested syncOffsetMs: 69');
  });
});
```

**Verify:** `npx vitest run tests/calibrate.test.ts` → `4 passed`.

---

## Prompt 23: src/cli.ts

**Context:** Replace the `record` placeholder with the real command and add `calibrate`. Three edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { MockProvider } from './tts/mock-provider';`
Instruction: add these two lines directly after it.
```ts
import { recordStage, formatRecordSummary, findOverruns } from './stages/record';
import { calibrateStage, formatCalibration } from './stages/calibrate';
```

**Change 2:**
Identifier: the line starting `const STAGES = [`
Instruction: replace that whole line with the following (`'record'` is removed).
```ts
const STAGES = ['captions', 'audio', 'render'] as const;
```

**Change 3:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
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
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js --help
```
Expected: `tsc` no output; help lists `record` and `calibrate`.

---

## Prompt 24: docs/sync.md

**Context:** Documentation only: how timing works and how to calibrate.
**Target File:** `docs/sync.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```markdown
# Timing and sync

- `t0` is `Date.now()` right after the fixture's `screencast.start()` resolves. Every time in `timeline.json` is milliseconds since `t0`.
- Audio drives pacing: a narrated scene is held until `offsetMs + audio length + padMs` has passed since the scene started. If the actions take longer than the audio, there is no hold.
- The video is a constant frame rate file (`video.fps`, default 30). What you see in the video is slightly later than the timeline says while the page is animating (about +60 to +75 ms on the reference machine). `syncOffsetMs` is that difference: video position = timeline time + `syncOffsetMs`. The audio stage places each clip at `startMs + offsetMs + syncOffsetMs`.
- The video file keeps about 0.9 s of frozen frames after the recording stops. The render stage cuts the video at the end of the last scene, so this does not matter.

## Calibrating

```
node bin/pdg.js calibrate --runs 5
```

It records a built-in animated page with one red flash, finds the flash in the video and prints the offset for each run plus a suggested median. Put the median into `pdg.config.ts`:

```ts
export default defineConfig({ syncOffsetMs: 70 });
```

Re-run calibration after changing the machine, the Playwright version, `video.fps` or the browser. Runs should agree within about one frame (33 ms at 30 fps).

## Common record errors

- `no audio for scene ... run "pdg synthesize"`: collect and synthesize first.
- `audio for scene ... is out of date`: the narration text, voice, pronunciations or audio settings changed after the last synthesize; run `pdg synthesize <demo>` again.
- If recording fails with a trace or screencast conflict, set `trace: false` in `pdg.config.ts`.
```

**Verify:** none.

---

## Review gate E3 (human)

Run:
```
npm test
npm run typecheck
node bin/pdg.js collect sample-site
node bin/pdg.js synthesize sample-site
node bin/pdg.js record sample-site
cat .build/sample-site/timeline.json
ffprobe -v error -show_entries format=duration -of csv=p=0 .build/sample-site/video.webm
node bin/pdg.js calibrate --runs 5
```
Check:
1. `npm test`: 20 test files, 116 tests, all passed (87 from E0 to E2, plus 7 pacing-timeline + 4 scene-hash + 10 record-demo + 4 record-stage + 4 calibrate = 29; the test edited in Prompt 14 keeps its count). If your total differs, send me the per-file summary instead of guessing.
2. `typecheck` is silent.
3. `record sample-site`: Playwright prints `1 passed`; the summary lists 3 scenes; no `warning:` lines. In `timeline.json`: each narrated scene satisfies `endMs - startMs >= audioMs + padMs` unless the actions were slower than the audio (then no hold).
4. The video duration is about the last `endMs` plus roughly 0.9 s.
5. Watch `.build/sample-site/video.webm`: the cursor is visible and moves, no action-title box, the page is 1280x800, nothing is cut off at the start.
6. `calibrate`: paste the full output. The five offsets should agree within about 35 ms of each other, around +60 to +80 ms. Then set the median in `pdg.config.ts` (`syncOffsetMs`).
7. Stale-audio check: change one narration string in `demos/sample-site/sample-site.spec.ts` without running `synthesize`, then run `node bin/pdg.js record sample-site`. It must fail with `out of date`. Revert the edit.
8. Failure handling: break a locator in the sample spec, run `record`; it must fail, and no new `timeline.json` is left behind. Revert.

If recording fails with a trace or screencast conflict, add `trace: false` to `defineConfig({...})` in `pdg.config.ts`, and tell me, because I want to know whether the spec's "keep the trace" idea needs adjusting.

If anything fails, send me the failing prompt number and the full output. Do not continue to E4 until E3 is green. Next is E4 (captions: chunking and SRT with golden tests), which is pure logic and fast.
