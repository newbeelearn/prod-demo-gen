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

// A recording is written next to the last good one and replaces it only when the whole test passed (see runRecording).
export const TAKE_VIDEO = 'video.new.webm';
export const TAKE_TIMELINE = 'timeline.new.json';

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
  const videoFile = path.join(run.outDir, TAKE_VIDEO);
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
        if (entry.hash !== sceneHash(text, run.config, opts?.voice ?? run.config.tts.voice)) {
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
      writeJson(path.join(run.outDir, TAKE_TIMELINE), TimelineFileSchema, builder.toFile(run.demo, 'video.webm', size));
    },
  };
}
