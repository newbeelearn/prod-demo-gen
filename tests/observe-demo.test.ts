import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { readJson } from '../src/io';
import { createObserveDemo, tidyText } from '../src/runtime/observe-demo';
import { NarrationFileSchema, ObserveFileSchema, resolveConfig, type Run } from '../src/schemas/index';

const JPEG = path.join(os.tmpdir(), 'pdg-observe-1280x800.jpg');

beforeAll(() => {
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=1280x800', '-frames:v', '1', JPEG],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
});

function makeRun(): Run {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-observe-'));
  return { version: 1, mode: 'observe', demo: 'demo-a', outDir, config: resolveConfig({}) };
}

function fakeFrame(url: string, boxes: unknown[], full: string) {
  return {
    url: () => url,
    evaluate: async (script: string) => (script.includes('createTreeWalker') ? boxes : full),
  };
}

function fakePage(failScreenshot: boolean = false): Page {
  const frames = [
    fakeFrame(
      'http://x/',
      [
        { text: 'Add', top: 50, left: 10, height: 20 },
        { text: 'Shop', top: 10, left: 10, height: 20 },
      ],
      'Shop\n\n\n\nAdd',
    ),
    fakeFrame('http://x/frame', [{ text: 'Inside the frame', top: 10, left: 10, height: 20 }], 'Inside the frame'),
  ];
  return {
    url: () => 'http://x/',
    title: async () => 'Shop',
    screenshot: async () => {
      if (failScreenshot) throw new Error('boom');
      return fs.readFileSync(JPEG);
    },
    frames: () => frames,
    ariaSnapshot: async () => '- heading "Shop"',
  } as unknown as Page;
}

const observed = (run: Run) => readJson(path.join(run.outDir, 'observe.json'), ObserveFileSchema);

describe('tidyText', () => {
  it('trims trailing spaces and collapses blank lines', () => {
    expect(tidyText('a  \n\n\n\nb \n')).toBe('a\n\nb');
  });
});

describe('observe demo', () => {
  it('captures a state at every scene call and at the end and links before and after', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one', 'Hello.');
    await demo.scene('two', null, { ai: { hint: ' Add an item ' } });
    await demo.end();
    await demo.finish(true);
    const file = observed(run);
    expect(file.states.map((s) => s.label)).toEqual(['one', 'two', 'end']);
    expect(file.scenes).toEqual([
      { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: null, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'Add an item' }, before: 1, after: 2 },
    ]);
    for (const name of ['00-one.jpg', '00-one.txt', '00-one.full.txt', '00-one.aria.txt', '02-end.jpg']) {
      expect(fs.existsSync(path.join(run.outDir, 'observe', name))).toBe(true);
    }
    expect(file.states[0]).toMatchObject({ url: 'http://x/', title: 'Shop', error: null });
  });

  it('stores the visible rows of every frame in reading order', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const text = fs.readFileSync(path.join(run.outDir, 'observe', '00-one.txt'), 'utf8');
    expect(text).toBe('Shop\nAdd\n\n--- frame http://x/frame ---\nInside the frame');
    expect(observed(run).states[0].textChars).toBe(text.length);
    expect(observed(run).states[0].text).toBe('observe/00-one.txt');
  });

  it('stores the full page text separately', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const full = fs.readFileSync(path.join(run.outDir, 'observe', '00-one.full.txt'), 'utf8');
    expect(full).toBe('Shop\n\nAdd\n\n--- frame http://x/frame ---\nInside the frame');
    expect(observed(run).states[0].fullText).toBe('observe/00-one.full.txt');
  });

  it('downscales screenshots to the configured width and never enlarges them', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const size = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', path.join(run.outDir, 'observe', '00-one.jpg')],
      { encoding: 'utf8' },
    ).trim();
    expect(size).toBe('768x480');
  });

  it('captures the end state once, also when end() was not called', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    expect(observed(run).states.map((s) => s.label)).toEqual(['one', 'end']);
    expect(observed(run).scenes[0].after).toBe(1);
  });

  it('writes nothing when the test failed', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(false);
    expect(fs.existsSync(path.join(run.outDir, 'observe.json'))).toBe(false);
  });

  it('keeps going when a capture fails and records the problem', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage(true));
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const state = observed(run).states[0];
    expect(state.screenshot).toBeNull();
    expect(state.error).toContain('screenshot: boom');
    expect(state.text).not.toBeNull();
  });

  it('rejects an invalid ai option', async () => {
    const demo = createObserveDemo(makeRun(), fakePage());
    await demo.start();
    await expect(demo.scene('one', null, { ai: {} })).rejects.toThrow(/ai needs at least one/);
  });

  it('also writes narration.json like collect', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one', 'Hello.');
    await demo.scene('two');
    await demo.finish(true);
    const narration = readJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema);
    expect(narration.scenes.map((s) => s.id)).toEqual(['one', 'two']);
  });
});
