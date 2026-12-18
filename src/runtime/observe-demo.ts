import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { ffmpegBin } from '../media-tools';
import { writeJson } from '../io';
import {
  NarrationFileSchema,
  ObserveFileSchema,
  type ObserveScene,
  type ObserveState,
  type Run,
} from '../schemas/index';
import { SceneCollector, normalizeAi } from './collector';
import { FULL_TEXT_SCRIPT, VISIBLE_TEXT_SCRIPT, rowsFromBoxes, type TextBox } from './observe-text';
import type { DemoHandle } from './types';

export function tidyText(raw: string): string {
  return raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function resizeJpeg(input: string, output: string, width: number, quality: number): void {
  const qscale = Math.round(31 - (quality / 100) * 29);
  execFileSync(
    ffmpegBin(),
    ['-y', '-loglevel', 'error', '-i', input, '-vf', `scale='min(${width},iw)':-2`, '-q:v', String(qscale), output],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

async function captureState(page: Page, run: Run, index: number, label: string): Promise<ObserveState> {
  const dir = path.join(run.outDir, 'observe');
  fs.mkdirSync(dir, { recursive: true });
  const stem = `${String(index).padStart(2, '0')}-${label}`;
  const errors: string[] = [];
  const state: ObserveState = {
    index,
    label,
    url: '',
    title: '',
    screenshot: null,
    text: null,
    fullText: null,
    aria: null,
    textChars: 0,
    error: null,
  };

  try {
    state.url = page.url();
    state.title = await page.title();
  } catch (e) {
    errors.push(`page: ${(e as Error).message}`);
  }

  try {
    const full = path.join(dir, `${stem}.full.jpg`);
    fs.writeFileSync(full, await page.screenshot({ type: 'jpeg', quality: run.config.ai.observe.imageQuality }));
    resizeJpeg(full, path.join(dir, `${stem}.jpg`), run.config.ai.observe.imageWidth, run.config.ai.observe.imageQuality);
    fs.rmSync(full, { force: true });
    state.screenshot = `observe/${stem}.jpg`;
  } catch (e) {
    errors.push(`screenshot: ${(e as Error).message}`);
  }

  try {
    const frames = page.frames();
    const rowParts: string[] = [];
    const fullParts: string[] = [];
    for (let i = 0; i < frames.length; i++) {
      let boxes: TextBox[];
      let full: string;
      try {
        boxes = (await frames[i].evaluate(VISIBLE_TEXT_SCRIPT)) as TextBox[];
        full = (await frames[i].evaluate(FULL_TEXT_SCRIPT)) as string;
      } catch {
        continue;
      }
      const header = i === 0 ? '' : `--- frame ${frames[i].url()} ---\n`;
      rowParts.push(header + rowsFromBoxes(boxes));
      fullParts.push(header + tidyText(full));
    }
    const rows = rowParts.join('\n\n');
    fs.writeFileSync(path.join(dir, `${stem}.txt`), rows);
    fs.writeFileSync(path.join(dir, `${stem}.full.txt`), fullParts.join('\n\n'));
    state.text = `observe/${stem}.txt`;
    state.fullText = `observe/${stem}.full.txt`;
    state.textChars = rows.length;
  } catch (e) {
    errors.push(`text: ${(e as Error).message}`);
  }

  try {
    const aria: string = await (page as any).ariaSnapshot({ mode: 'ai' });
    fs.writeFileSync(path.join(dir, `${stem}.aria.txt`), aria);
    state.aria = `observe/${stem}.aria.txt`;
  } catch (e) {
    errors.push(`aria: ${(e as Error).message}`);
  }

  state.error = errors.length > 0 ? errors.join('; ') : null;
  return state;
}

export function createObserveDemo(run: Run, page: Page): DemoHandle {
  const collector = new SceneCollector(run.demo);
  const states: ObserveState[] = [];
  const scenes: ObserveScene[] = [];
  let ended = false;
  let endCaptured = false;

  async function captureEnd(): Promise<void> {
    if (endCaptured) return;
    endCaptured = true;
    states.push(await captureState(page, run, states.length, 'end'));
    const last = scenes[scenes.length - 1];
    if (last !== undefined) last.after = states.length - 1;
  }

  return {
    async start() {
      fs.rmSync(path.join(run.outDir, 'observe'), { recursive: true, force: true });
    },

    async scene(id, narration, opts) {
      if (ended) throw new Error('demo.scene: called after demo.end()');
      collector.add(id, narration, opts);
      const ai = normalizeAi(id, opts?.ai);
      const state = await captureState(page, run, states.length, id);
      states.push(state);
      const previous = scenes[scenes.length - 1];
      if (previous !== undefined) previous.after = state.index;
      scenes.push({
        id,
        order: scenes.length,
        narration: narration ?? null,
        caption: opts?.caption ?? null,
        ai,
        before: state.index,
        after: null,
      });
    },

    async wait() {},

    async end() {
      await captureEnd();
      ended = true;
    },

    focus: async () => {},

    elapsedMs: () => 0,

    async finish(passed) {
      if (!passed) return;
      if (scenes.length > 0) await captureEnd();
      writeJson(path.join(run.outDir, 'observe.json'), ObserveFileSchema, {
        version: 1,
        demo: run.demo,
        viewport: { width: run.config.video.width, height: run.config.video.height },
        states,
        scenes,
      });
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}
