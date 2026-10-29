# prd-demo-gen — E7-fixes-1 (gray margins in the recorded video)

**Root cause (measured with `scripts/probe-frame.ts`):** with a Playwright trace running (`trace: true`, the default in record mode), the browser delivers screencast frames capped at 800x500 (the viewport scaled to fit 800x800) even though the video canvas is 1280x800. The recorder pads the smaller frames with gray at the top-left, so the app appears to cover only part of the video (about 3/4 at 1280x800, less at 1920x1080). Without the trace, frames have the full size (probe variants `baseline`, `fps30`, `actions`).
A second cause is a viewport that differs from the video size (for example a leftover `test.use({ viewport: ... })` in the spec): the frame is the viewport scaled to fit inside the video size, so a 1920x1080 viewport in a 1280x800 video leaves a gray strip at the bottom.

**Changes**
1. `trace` defaults to `false` (the earlier decision to keep a trace in record mode is reversed; the AI phase can get its trace from a separate non-recording pass).
2. Record mode refuses to start when the page viewport differs from the video size.
3. Record mode checks the size of the first delivered frame and fails at the end (no timeline is written) if frames are smaller than the video size, so a gray-margin video is never produced silently.
4. Docs updated.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest.

Prompts must be run in order.

---

## Prompt 1: src/schemas/config.ts

**Context:** Flip the default of `trace`.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: the line `  trace: z.boolean().default(true),`
Instruction: replace it with:
```ts
  trace: z.boolean().default(false),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/config-trace.test.ts

**Context:** Pins the new default.
**Target File:** `tests/config-trace.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { resolveConfig } from '../src/schemas/index';

describe('trace option', () => {
  it('is off by default (it limits the screencast frame size)', () => {
    expect(resolveConfig({}).trace).toBe(false);
  });

  it('can be switched on explicitly', () => {
    expect(resolveConfig({ trace: true }).trace).toBe(true);
  });
});
```

**Verify:** `npx vitest run tests/config-trace.test.ts` → `2 passed`.

---

## Prompt 3: src/runtime/jpeg.ts

**Context:** Reads the width and height of a JPEG from its SOF marker (used to check the size of the first screencast frame).
**Target File:** `src/runtime/jpeg.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export function jpegSize(buf: Buffer): [number, number] | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: tests/jpeg.test.ts

**Context:** Tests for `jpegSize` with a hand-made minimal JPEG header.
**Target File:** `tests/jpeg.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { jpegSize } from '../src/runtime/jpeg';

const fakeJpeg = (width: number, height: number): Buffer =>
  Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 255, width >> 8, width & 255,
    3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
  ]);

describe('jpegSize', () => {
  it('reads width and height from the SOF marker', () => {
    expect(jpegSize(fakeJpeg(1280, 800))).toEqual([1280, 800]);
    expect(jpegSize(fakeJpeg(800, 500))).toEqual([800, 500]);
  });

  it('returns null when there is no SOF marker', () => {
    expect(jpegSize(Buffer.from('hello world, this is not a jpeg'))).toBeNull();
    expect(jpegSize(Buffer.alloc(4))).toBeNull();
  });
});
```

**Verify:** `npx vitest run tests/jpeg.test.ts` → `2 passed`.

---

## Prompt 5: src/runtime/record-demo.ts

**Context:** Same behaviour as before, plus two guards. In `start()`: if `page.viewportSize()` is not null and differs from the video size, throw a clear error (before anything is started). The screencast is started with an `onFrame` callback that remembers the size of the FIRST frame (`jpegSize`). In `finish(passed)`: after closing the last scene and stopping the screencast, if the first frame size is known and differs from the video size, throw (so no timeline is written).
**Target File:** `src/runtime/record-demo.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { readJson, writeJson } from '../io';
import { DurationsFileSchema, TimelineFileSchema, type DurationsFile, type Run } from '../schemas/index';
import { sceneHash, speechText } from '../tts/scene-hash';
import { SceneCollector } from './collector';
import { realClock, type Clock } from './clock';
import { jpegSize } from './jpeg';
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
  let firstFrame: [number, number] | null = null;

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
      const viewport = page.viewportSize();
      if (viewport !== null && (viewport.width !== size.width || viewport.height !== size.height)) {
        throw new Error(
          `record: the page viewport is ${viewport.width}x${viewport.height} but the video size is ${size.width}x${size.height}; ` +
            'the video would show gray margins. Remove test.use({ viewport: ... }) from the spec and set video.width and video.height in the config instead',
        );
      }
      fs.mkdirSync(run.outDir, { recursive: true });
      const durationsPath = path.join(run.outDir, 'durations.json');
      durations = fs.existsSync(durationsPath) ? readJson(durationsPath, DurationsFileSchema) : null;
      fs.rmSync(videoFile, { force: true });
      await page.screencast.start({
        path: videoFile,
        size,
        fps: run.config.video.fps,
        onFrame: ({ data }) => {
          if (firstFrame === null) firstFrame = jpegSize(data);
        },
      });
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
      const frame = firstFrame as [number, number] | null;
      if (frame !== null && (frame[0] !== size.width || frame[1] !== size.height)) {
        throw new Error(
          `record: the browser delivered ${frame[0]}x${frame[1]} frames for a ${size.width}x${size.height} video; ` +
            'the video would show gray margins (a Playwright trace in record mode is a known cause: keep trace: false)',
        );
      }
      writeJson(path.join(run.outDir, 'timeline.json'), TimelineFileSchema, builder.toFile(run.demo, 'video.webm', size));
    },
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/record-demo.test.ts

**Context:** The previous test file with three changes: the fake page now has `viewportSize()`, the first test uses `toMatchObject` (the start options now also contain the `onFrame` function), and four new tests cover the guards (viewport mismatch, page without viewport emulation, smaller frames, frames of the right size).
**Target File:** `tests/record-demo.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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

function fakePage(viewport: { width: number; height: number } | null = { width: 1280, height: 800 }) {
  const calls = { start: undefined as any, stopped: 0, actions: 0 };
  const page = {
    viewportSize: () => viewport,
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

const fakeJpeg = (width: number, height: number): Buffer =>
  Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 255, width >> 8, width & 255,
    3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
  ]);

const timelineOf = (run: Run) => readJson(path.join(run.outDir, 'timeline.json'), TimelineFileSchema);

describe('record demo', () => {
  it('starts the screencast with the configured path, size and fps', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    await createRecordDemo(run, page, fakeClock()).start();
    expect(calls.start).toMatchObject({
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

describe('record demo size guards', () => {
  it('refuses to record when the viewport differs from the video size', async () => {
    const { page, calls } = fakePage({ width: 1920, height: 1080 });
    const demo = createRecordDemo(makeRun(), page, fakeClock());
    await expect(demo.start()).rejects.toThrow(/viewport is 1920x1080 but the video size is 1280x800.*gray margins/);
    expect(calls.start).toBeUndefined();
  });

  it('accepts a page without viewport emulation', async () => {
    const { page, calls } = fakePage(null);
    await createRecordDemo(makeRun(), page, fakeClock()).start();
    expect(calls.start).toBeDefined();
  });

  it('fails at the end when the browser delivered smaller frames and writes no timeline', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    const demo = createRecordDemo(run, page, fakeClock());
    await demo.start();
    calls.start.onFrame({ data: fakeJpeg(800, 500) });
    await demo.scene('one');
    await expect(demo.finish(true)).rejects.toThrow(/delivered 800x500 frames/);
    expect(calls.stopped).toBe(1);
    expect(fs.existsSync(path.join(run.outDir, 'timeline.json'))).toBe(false);
  });

  it('accepts frames of the video size and only looks at the first frame', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    const demo = createRecordDemo(run, page, fakeClock());
    await demo.start();
    calls.start.onFrame({ data: fakeJpeg(1280, 800) });
    calls.start.onFrame({ data: fakeJpeg(800, 500) });
    await demo.scene('one');
    await demo.finish(true);
    expect(timelineOf(run).scenes).toHaveLength(1);
  });
});
```

**Verify:** `npx vitest run tests/record-demo.test.ts` → `14 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 7: docs/security.md

**Context:** The trace is now off by default. Two edits.
**Target File:** `docs/security.md` (edit)

**Change 1:**
Identifier: the bullet line that starts `- The **Playwright trace**`
Instruction: replace that whole line with:
```
- The **Playwright trace** (`.build/<demo>/test-results/**/trace.zip`) is off by default (`trace: false`) because it limits the screencast frame size. If you turn it on it contains DOM snapshots, screenshots, network requests with cookies and headers, and typed text. Never share or publish a trace.
```

**Change 2:**
Identifier: the numbered line that starts `5. If a recording must contain sensitive data`
Instruction: replace that whole line with:
```
5. Keep `trace` off (the default) for recordings that contain sensitive data.
```

**Verify:** `grep -n "trace" docs/security.md` shows the two new lines.

---

## Prompt 8: docs/runbook.md

**Context:** Replace the old trace row of the troubleshooting table with two rows for the new errors.
**Target File:** `docs/runbook.md` (edit)

**Change 1:**
Identifier: the table row that starts `| recording fails with a trace/screencast conflict`
Instruction: replace that whole line with these two lines.
```
| `record: the page viewport is WxH but the video size is ...` | the spec sets its own viewport (`test.use({ viewport })`) | remove it; set `video.width` and `video.height` in the config instead |
| `record: the browser delivered WxH frames for a ... video` | the screencast frames were scaled down (a trace in record mode does this) | keep `trace: false` (the default) |
```

**Verify:** `grep -n "viewport is" docs/runbook.md` shows the new row.

---

## Prompt 9: docs/sync.md

**Context:** Replace the old trace bullet.
**Target File:** `docs/sync.md` (edit)

**Change 1:**
Identifier: the bullet line that starts `- If recording fails with a trace or screencast conflict`
Instruction: replace that whole line with:
```
- `record: the browser delivered ... frames`: keep `trace: false` (the default). A Playwright trace caps the screencast frame size at about 800x500 and causes gray margins in the video.
```

**Verify:** `grep -n "trace" docs/sync.md` shows the new line.

---

## Review gate (human)

Run:
```
npm run check
node bin/pdg.js run sample-site --from record --draft
node bin/pdg.js run gsc-insight --from record --draft
```
Check:
1. `npm run check`: all tests pass. If you did NOT apply any E8 prompts, the totals are 39 test files and 229 tests (221 + 2 + 2 + 4 new in `record-demo`).
2. Watch `.build/sample-site/demo.draft.mp4` and the GSC draft: the app must fill the whole frame. No viewport/size errors.
3. If the GSC run fails with `record: the page viewport is ... but the video size is ...`, your spec (or `demo.config.ts`) still sets a viewport. Find it with `grep -n "viewport" demos/*/*.spec.ts demos/*/demo.config.ts pdg.config.ts` and remove the spec-level `test.use({ viewport })`; set `video: { width, height }` in the config instead. This is my best guess for the gray strip you still saw at the bottom with `trace: false` at 1280x800: a spec viewport of 1920x1080 inside a 1280x800 video leaves exactly such a strip, and 1920x1080 in the config matches it, which is why that size looked fine.
4. If the GSC run fails with `record: the browser delivered ... frames`, paste the full message and the output of `npx tsx scripts/probe-frame.ts`.
5. Delete the throwaway probes: `rm scripts/probe-frame.ts scripts/probe-layout.ts scripts/probe-screencast*.ts` (whichever exist).

Report back what you see. Then we continue with E8 v2.
