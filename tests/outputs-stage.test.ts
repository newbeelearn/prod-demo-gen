import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, LlmClient } from '../src/ai/llm';
import { reviewMessages } from '../src/ai/review';
import { buildDir, outputsDir, writeJson } from '../src/io';
import { gifRange, outputsStage, posterTime, readOutputs, reviewTimes, wantsOutputs } from '../src/stages/outputs';
import { renderStage } from '../src/stages/render';
import { makeToneWav } from '../src/tts/wav';
import { NarrationFileSchema, TimelineFileSchema, resolveConfig, type TimelineFile } from '../src/schemas/index';

const SRT = '1\n00:00:00,500 --> 00:00:02,500\nHello there.\n';
const timeline: TimelineFile = {
  version: 1,
  demo: 'demo-a',
  video: 'video.webm',
  size: { width: 1280, height: 800 },
  preRollMs: 0,
  scenes: [
    { id: 'one', startMs: 0, narrationStartMs: 0, audioMs: 1000, endMs: 2000, caption: 'Open the shop.', text: 'Open the shop.' },
    { id: 'two', startMs: 2000, narrationStartMs: 2000, audioMs: 1000, endMs: 4000, caption: 'Pay.', text: 'Pay.' },
  ],
  actions: [{ atMs: 1000, kind: 'click', scene: 'one', x: 1000, y: 300, box: null }],
};

// a demo whose main draft video is rendered, from the sample recording
function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-outputs-'));
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), 'fixtures', 'media', 'sample-20s.webm'), path.join(dir, 'video.webm'));
  fs.writeFileSync(path.join(dir, 'narration.wav'), makeToneWav(4000));
  fs.writeFileSync(path.join(dir, 'captions.srt'), SRT);
  writeJson(path.join(dir, 'timeline.json'), TimelineFileSchema, timeline);
  writeJson(path.join(dir, 'narration.json'), NarrationFileSchema, {
    version: 1,
    demo: 'demo-a',
    scenes: [
      { id: 'one', order: 0, narration: 'Open the shop.', caption: null, tts: null, padMs: null, offsetMs: 0 },
      { id: 'two', order: 1, narration: 'Pay.', caption: null, tts: null, padMs: null, offsetMs: 0 },
    ],
  });
  renderStage('demo-a', { root, config: resolveConfig({}), draft: true });
  return root;
}

function fakeVision(answer: (text: string) => { fits: boolean; problem: string }): LlmClient & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    calls,
    async chat(req) {
      calls.push(req);
      const user = req.messages[1].content as { type: string; text?: string }[];
      return { content: JSON.stringify(answer(user[0].text ?? '')) };
    },
  };
}

const size = (file: string): string =>
  spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim();

describe('the moments of the outputs', () => {
  const config = resolveConfig({});
  it('takes the poster at atMs, at the end of a scene, or at the end of the last scene with an action', () => {
    expect(posterTime(resolveConfig({ outputs: { poster: { atMs: 1234 } } }), timeline, 4000)).toBe(1234);
    expect(posterTime(resolveConfig({ outputs: { poster: { scene: 'two' } } }), timeline, 4000)).toBe(3700);
    expect(posterTime(config, timeline, 4000)).toBe(1700);
    expect(posterTime(config, { ...timeline, actions: [] }, 4000)).toBe(2000);
    expect(() => posterTime(resolveConfig({ outputs: { poster: { scene: 'nope' } } }), timeline, 4000)).toThrow(/no scene "nope"/);
  });

  it('makes the GIF of one scene, or of the start, up to maxSeconds', () => {
    expect(gifRange(resolveConfig({ outputs: { gif: { scene: 'two' } } }), timeline, 4000)).toEqual({ startMs: 2000, durationMs: 2000 });
    expect(gifRange(resolveConfig({ outputs: { gif: { maxSeconds: 1.5 } } }), timeline, 4000)).toEqual({ startMs: 0, durationMs: 1500 });
  });

  it('shows each scene shortly before it ends', () => {
    expect(reviewTimes(timeline, 0, 4000)).toEqual([
      { scene: 'one', atMs: 1700 },
      { scene: 'two', atMs: 3700 },
    ]);
    expect(reviewTimes(timeline, 200, 3800)).toEqual([
      { scene: 'one', atMs: 1900 },
      { scene: 'two', atMs: 3700 },
    ]);
  });

  it('asks the vision model with the narration and the picture', () => {
    const [system, user] = reviewMessages('Pay.', 'data:image/jpeg;base64,AAAA', 'Shop');
    expect(system.content).toContain('Be lenient');
    expect(user.content).toEqual([
      { type: 'text', text: 'The product: Shop\nNarration of the scene: "Pay."\nDoes the picture fit it?' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
    ]);
  });
});

describe('outputsStage', () => {
  it('does nothing when no output is asked for', async () => {
    const root = makeRoot();
    expect(wantsOutputs(resolveConfig({}))).toBe(false);
    const result = await outputsStage('demo-a', { root, config: resolveConfig({}), draft: true });
    expect(result).toEqual({ version: 1, from: 'demo.draft.mp4', items: [], review: null, warnings: [] });
    expect(readOutputs('demo-a', root)).toEqual(result);
  });

  it('makes the shapes, the GIF, the poster and the review sheet, then reuses them', async () => {
    const root = makeRoot();
    const config = resolveConfig({
      outputs: { formats: [{ name: 'vertical', aspect: '9:16' }, { name: 'square', aspect: '1:1', fit: 'pad' }], gif: { enabled: true, maxSeconds: 1 }, poster: { enabled: true } },
      review: { sheet: true, vision: true, imageWidth: 320 },
    });
    const vision = fakeVision((text) => (text.includes('Pay.') ? { fits: false, problem: 'no payment form is shown' } : { fits: true, problem: '' }));
    const first = await outputsStage('demo-a', { root, config, draft: true, visionClient: vision });
    expect(first.items.map((i) => `${i.kind}:${i.file}`)).toEqual([
      'format:outputs/vertical.draft.mp4',
      'format:outputs/square.draft.mp4',
      'gif:outputs/demo.gif',
      'poster:outputs/poster.png',
      'review:outputs/review.html',
    ]);
    const dir = buildDir('demo-a', root);
    expect(size(path.join(dir, 'outputs/vertical.draft.mp4'))).toBe('640,1138');
    expect(size(path.join(dir, 'outputs/square.draft.mp4'))).toBe('640,640');
    expect(size(path.join(dir, 'outputs/review/one.jpg'))).toBe('320,200');
    expect(fs.readFileSync(path.join(dir, 'outputs/demo.gif')).subarray(0, 6).toString()).toBe('GIF89a');
    expect(first.review?.map((r) => [r.scene, r.verdict?.fits])).toEqual([
      ['one', true],
      ['two', false],
    ]);
    expect(first.warnings).toEqual(['review: scene "two": no payment form is shown']);
    expect(fs.readFileSync(path.join(dir, 'outputs/review.html'), 'utf8')).toContain('<img src="review/two.jpg" alt="two">');
    expect(vision.calls).toHaveLength(2);

    const stamp = fs.statSync(path.join(dir, 'outputs/vertical.draft.mp4')).mtimeMs;
    const second = await outputsStage('demo-a', { root, config, draft: true, visionClient: vision });
    expect(second.items).toEqual(first.items);
    expect(second.warnings).toEqual(first.warnings);
    expect(vision.calls).toHaveLength(2);
    expect(fs.statSync(path.join(dir, 'outputs/vertical.draft.mp4')).mtimeMs).toBe(stamp);

    // what the settings no longer ask for goes away
    const fewer = resolveConfig({ outputs: { formats: [{ name: 'vertical', aspect: '9:16' }] } });
    const third = await outputsStage('demo-a', { root, config: fewer, draft: true });
    expect(third.items.map((i) => i.name)).toEqual(['vertical']);
    expect(fs.readdirSync(outputsDir('demo-a', root)).sort()).toEqual(['outputs.json', 'vertical.draft.mp4']);
  }, 120_000);

  it('warns when the vision model cannot be reached, and still makes the sheet', async () => {
    const root = makeRoot();
    const config = resolveConfig({ review: { sheet: true, vision: true } });
    const broken: LlmClient = { chat: async () => Promise.reject(new Error('connect ECONNREFUSED')) };
    const result = await outputsStage('demo-a', { root, config, draft: true, visionClient: broken });
    expect(result.review?.map((r) => r.verdict)).toEqual([null, null]);
    expect(result.warnings).toEqual([
      'review: the vision check did not run (connect ECONNREFUSED); check ai.vision with "pdg llm-check --role vision"',
    ]);
  }, 60_000);

  it('names the stage to run when the main video is missing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-outputs-'));
    await expect(outputsStage('demo-a', { root, config: resolveConfig({ outputs: { gif: { enabled: true } } }) })).rejects.toThrow(/pdg render demo-a/);
  });
});
