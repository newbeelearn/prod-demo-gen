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
  const calls = { start: undefined as any, stopped: 0, actions: 0, scripts: 0, binding: undefined as any };
  const mainFrame = {};
  const page = {
    viewportSize: () => viewport,
    url: () => 'https://shop.test/start?token=1',
    mainFrame: () => mainFrame,
    exposeBinding: async (_name: string, fn: unknown) => {
      calls.binding = fn;
    },
    addInitScript: async () => {
      calls.scripts += 1;
    },
    evaluate: async () => undefined,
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

const timelineOf = (run: Run) => readJson(path.join(run.outDir, 'timeline.new.json'), TimelineFileSchema);

describe('record demo', () => {
  it('starts the screencast with the configured path, size and fps', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    await createRecordDemo(run, page, fakeClock()).start();
    expect(calls.start).toMatchObject({
      path: path.join(run.outDir, 'video.new.webm'),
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
    expect(fs.existsSync(path.join(run.outDir, 'timeline.new.json'))).toBe(false);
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
    expect(fs.existsSync(path.join(run.outDir, 'timeline.new.json'))).toBe(false);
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

  it('keeps the actions of the page with their scene, a focus shot and the page address', async () => {
    const run = makeRun();
    const { page, calls } = fakePage();
    const clock = fakeClock(1000);
    const demo = createRecordDemo(run, page, clock);
    await demo.start();
    expect(calls.scripts).toBe(1);
    clock.t += 200;
    await demo.scene('one', null, { zoom: false });
    clock.t += 300;
    await calls.binding({ frame: (page as any).mainFrame() }, { kind: 'click', x: 10, y: 20, box: { x: 5, y: 15, width: 10, height: 10 } });
    await calls.binding({ frame: (page as any).mainFrame() }, { kind: 'nonsense' });
    await demo.scene('two');
    const target = {
      scrollIntoViewIfNeeded: async () => {},
      boundingBox: async () => ({ x: 100, y: 50, width: 200, height: 40 }),
    };
    await demo.focus(target, { pause: 700 });
    await demo.end();
    await demo.finish(true);
    const tl = timelineOf(run);
    expect(tl.pageUrl).toBe('https://shop.test/start');
    expect(tl.scenes.map((s) => s.zoom)).toEqual([false, undefined]);
    expect(tl.actions).toEqual([
      { atMs: 500, kind: 'click', scene: 'one', x: 10, y: 20, box: { x: 5, y: 15, width: 10, height: 10 } },
      { atMs: 500, kind: 'focus', scene: 'two', x: 200, y: 70, box: { x: 100, y: 50, width: 200, height: 40 }, pauseMs: 700 },
    ]);
    expect(tl.scenes[1].endMs).toBe(1200);
  });

  it('demo.focus fails for an element that is not visible', async () => {
    const run = makeRun();
    const { page } = fakePage();
    const demo = createRecordDemo(run, page, fakeClock());
    await demo.start();
    const hidden = { scrollIntoViewIfNeeded: async () => {}, boundingBox: async () => null };
    await expect(demo.focus(hidden)).rejects.toThrow('demo.focus: the element is not visible');
  });
});
