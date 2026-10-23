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