// The outputs stage: what is made from the rendered demo besides demo.mp4. The other shapes (outputs.formats),
// the GIF, the poster and the review sheet. Each one is made again only when what it is made from changed;
// outputs/outputs.json lists them (the interface reads it).
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { checkScene } from '../ai/review';
import { loadConfig } from '../config-loader';
import { buildDir, outputsDir, readJson, takeDir, writeJson } from '../io';
import { probeDurationMs } from '../audio/ffprobe';
import { ffmpegBin } from '../media-tools';
import { hashFile, hashJson } from '../pipeline/hash';
import { specFile } from '../project';
import { recordViewport } from '../render/formats';
import { NarrationFileSchema, TimelineFileSchema, type Config, type OutputFormat, type TimelineFile } from '../schemas/index';
import { audioStage } from './audio';
import { captionsStage } from './captions';
import { imageDataUrl } from './llm-check';
import { runRecording } from './record';
import { renderStage } from './render';

export const OUTPUTS_FILE = 'outputs.json';

const ReviewSceneSchema = z.object({
  scene: z.string(),
  atMs: z.number(),
  // the picture, relative to the build folder of the demo
  image: z.string(),
  narration: z.string().nullable(),
  // the answer of the vision check; null: not checked
  verdict: z.object({ fits: z.boolean(), problem: z.string() }).nullable(),
  key: z.string(),
});

const OutputItemSchema = z.object({
  kind: z.enum(['format', 'gif', 'poster', 'review']),
  name: z.string(),
  // relative to the build folder of the demo
  file: z.string(),
  key: z.string(),
  // for a format: its shape and how it was made
  aspect: z.string().optional(),
  mode: z.enum(['reframe', 'record']).optional(),
});

export const OutputsFileSchema = z.object({
  version: z.literal(1),
  // the main video the outputs were made from (demo.mp4 or demo.draft.mp4)
  from: z.string(),
  items: z.array(OutputItemSchema),
  review: z.array(ReviewSceneSchema).nullable(),
  warnings: z.array(z.string()),
});

export type OutputsFile = z.infer<typeof OutputsFileSchema>;
export type OutputItem = z.infer<typeof OutputItemSchema>;
export type ReviewScene = z.infer<typeof ReviewSceneSchema>;

export interface OutputsOptions {
  root?: string;
  config?: Config;
  draft?: boolean;
  headed?: boolean;
  log?: (line: string) => void;
  // the vision model of the review check (ai.vision by default)
  visionClient?: LlmClient;
}

// Whether the settings ask for any output besides demo.mp4.
export function wantsOutputs(config: Config): boolean {
  const o = config.outputs;
  return o.formats.length > 0 || o.gif.enabled || o.poster.enabled || config.review.sheet;
}

export function readOutputs(demo: string, root: string = process.cwd()): OutputsFile | null {
  const file = path.join(outputsDir(demo, root), OUTPUTS_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    return readJson(file, OutputsFileSchema);
  } catch {
    return null;
  }
}

const ffmpeg = (args: string[], cwd: string): void => {
  execFileSync(ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', ...args], { cwd, stdio: 'inherit' });
};

const seconds = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(3);

// The time of the poster: atMs, else the end of the scene asked for, else the end of the last scene with an action.
export function posterTime(config: Config, timeline: TimelineFile, totalMs: number): number {
  const p = config.outputs.poster;
  const offset = config.syncOffsetMs;
  const endOf = (id: string): number | null => {
    const s = timeline.scenes.find((x) => x.id === id);
    return s === undefined ? null : s.endMs + offset - 300;
  };
  let at: number | null = p.atMs ?? null;
  if (at === null && p.scene !== undefined) {
    at = endOf(p.scene);
    if (at === null) throw new Error(`outputs.poster.scene: no scene "${p.scene}" in the timeline`);
  }
  if (at === null) {
    const acted = new Set((timeline.actions ?? []).map((a) => a.scene));
    const last = [...timeline.scenes].reverse().find((s) => acted.has(s.id));
    at = last !== undefined ? last.endMs + offset - 300 : totalMs / 2;
  }
  return Math.min(Math.max(0, at), Math.max(0, totalMs - 100));
}

// Where the GIF starts and how long it is.
export function gifRange(config: Config, timeline: TimelineFile, totalMs: number): { startMs: number; durationMs: number } {
  const g = config.outputs.gif;
  let startMs = 0;
  let endMs = totalMs;
  if (g.scene !== undefined) {
    const s = timeline.scenes.find((x) => x.id === g.scene);
    if (s === undefined) throw new Error(`outputs.gif.scene: no scene "${g.scene}" in the timeline`);
    startMs = Math.max(0, s.startMs + config.syncOffsetMs);
    endMs = Math.min(totalMs, s.endMs + config.syncOffsetMs);
  }
  return { startMs, durationMs: Math.max(100, Math.min(endMs - startMs, g.maxSeconds * 1000)) };
}

// The moment of each scene that the review sheet shows: shortly before it ends, when its actions are done.
export function reviewTimes(timeline: TimelineFile, offsetMs: number, totalMs: number): { scene: string; atMs: number }[] {
  return timeline.scenes.map((s) => ({
    scene: s.id,
    atMs: Math.round(Math.min(Math.max(s.startMs, s.endMs - 300) + offsetMs, Math.max(0, totalMs - 100))),
  }));
}

export async function outputsStage(demo: string, opts: OutputsOptions = {}): Promise<OutputsFile> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const log = opts.log ?? ((): void => {});
  const dir = buildDir(demo, root);
  const out = outputsDir(demo, root);
  const draft = opts.draft ?? false;
  const main = draft ? 'demo.draft.mp4' : 'demo.mp4';
  const mainFile = path.join(dir, main);
  const before = readOutputs(demo, root);
  const oldKey = (kind: string, name: string): string | null =>
    before?.items.find((i) => i.kind === kind && i.name === name)?.key ?? null;
  const fresh = (kind: string, name: string, key: string, file: string): boolean =>
    oldKey(kind, name) === key && fs.existsSync(path.join(dir, file));
  const rel = (file: string): string => path.relative(dir, file).split(path.sep).join('/');

  const items: OutputItem[] = [];
  const warnings: string[] = [];
  let review: ReviewScene[] | null = null;

  if (wantsOutputs(config)) {
    if (!fs.existsSync(mainFile)) throw new Error(`${mainFile} not found; run "pdg render ${demo}${draft ? ' --draft' : ''}" first`);
    fs.mkdirSync(out, { recursive: true });
    const timeline = readJson(path.join(dir, 'timeline.json'), TimelineFileSchema);
    const mainHash = hashFile(mainFile);
    // what every reframed shape is cut from
    const sources = ['video.webm', 'timeline.json', 'narration.wav', 'captions.srt'].map((f) => hashFile(path.join(dir, f)));
    const looks = { camera: config.camera, frame: config.frame, captions: config.captions, video: config.video, syncOffsetMs: config.syncOffsetMs };

    for (const format of config.outputs.formats) {
      const file = path.join(out, draft ? `${format.name}.draft.mp4` : `${format.name}.mp4`);
      const recorded =
        format.mode === 'record'
          ? [hashFile(specFile(demo, root)), hashFile(path.join(dir, 'durations.json')), hashJson({ slowMo: config.slowMo, padMs: config.padMs })]
          : sources;
      const key = hashJson({ format, draft, looks, recorded });
      if (fresh('format', format.name, key, rel(file))) {
        log(`${demo}: ${format.name} is up to date`);
      } else {
        if (format.mode === 'record') recordFormat(demo, format, config, root, opts.headed === true, log);
        const result = renderStage(demo, { root, config, draft, format });
        for (const w of result.warnings) warnings.push(`${format.name}: ${w}`);
        log(`${demo}: rendered ${path.relative(root, result.file)}`);
      }
      items.push({ kind: 'format', name: format.name, file: rel(file), key, aspect: format.aspect, mode: format.mode });
    }

    const totalMs = config.outputs.gif.enabled || config.outputs.poster.enabled || config.review.sheet ? probeDurationMs(mainFile) : 0;

    if (config.outputs.gif.enabled) {
      const g = config.outputs.gif;
      const range = gifRange(config, timeline, totalMs);
      const file = path.join(out, 'demo.gif');
      const key = hashJson({ g, range, mainHash });
      if (!fresh('gif', 'gif', key, rel(file))) {
        ffmpeg(
          [
            '-ss', seconds(range.startMs), '-t', seconds(range.durationMs), '-i', main,
            '-vf', `fps=${g.fps},scale=${g.width}:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`,
            '-loop', '0', path.relative(dir, file),
          ],
          dir,
        );
        log(`${demo}: made ${path.relative(root, file)}`);
      }
      items.push({ kind: 'gif', name: 'gif', file: rel(file), key });
    }

    if (config.outputs.poster.enabled) {
      const atMs = posterTime(config, timeline, totalMs);
      const file = path.join(out, 'poster.png');
      const key = hashJson({ atMs, mainHash });
      if (!fresh('poster', 'poster', key, rel(file))) {
        ffmpeg(['-ss', seconds(atMs), '-i', main, '-frames:v', '1', path.relative(dir, file)], dir);
        log(`${demo}: made ${path.relative(root, file)} (at ${atMs} ms)`);
      }
      items.push({ kind: 'poster', name: 'poster', file: rel(file), key });
    }

    if (config.review.sheet) {
      review = await makeReview(demo, { config, timeline, totalMs, mainHash, main, dir, out, before, draft, log, warnings, client: opts.visionClient });
      const file = path.join(out, 'review.html');
      fs.writeFileSync(file, reviewHtml(demo, review, warnings.filter((w) => w.startsWith('review: '))));
      items.push({ kind: 'review', name: 'review', file: rel(file), key: hashJson(review.map((r) => r.key)) });
    }
  }

  // what the settings no longer ask for goes away
  const keep = new Set(items.map((i) => i.file));
  for (const old of before?.items ?? []) {
    if (!keep.has(old.file)) fs.rmSync(path.join(dir, old.file), { force: true });
  }
  if (!config.review.sheet) fs.rmSync(path.join(out, 'review'), { recursive: true, force: true });
  const takes = path.join(dir, 'takes');
  if (fs.existsSync(takes)) {
    const recorded = new Set(config.outputs.formats.filter((f) => f.mode === 'record').map((f) => f.name));
    for (const name of fs.readdirSync(takes)) if (!recorded.has(name)) fs.rmSync(path.join(takes, name), { recursive: true, force: true });
  }

  const result: OutputsFile = { version: 1, from: main, items, review, warnings };
  fs.mkdirSync(out, { recursive: true });
  writeJson(path.join(out, OUTPUTS_FILE), OutputsFileSchema, result);
  return result;
}

// Records the spec again in the window of a format, then makes its captions and narration track
// (the audio clips are the demo's: the scenes wait for them as in the main recording).
function recordFormat(demo: string, format: OutputFormat, config: Config, root: string, headed: boolean, log: (line: string) => void): void {
  const viewport = recordViewport(format);
  const takeConfig: Config = { ...config, video: { ...config.video, ...viewport }, trace: false };
  const dir = takeDir(demo, format.name, root);
  log(`${demo}: recording ${format.name} at ${viewport.width}x${viewport.height}${format.mobile ? ' (mobile)' : ''}`);
  runRecording(demo, takeConfig, root, headed, true, { name: format.name, dir, mobile: format.mobile });
  captionsStage(demo, { root, config: takeConfig, takeDir: dir });
  audioStage(demo, { root, config: takeConfig, takeDir: dir });
}

interface ReviewInput {
  config: Config;
  timeline: TimelineFile;
  totalMs: number;
  mainHash: string;
  main: string;
  dir: string;
  out: string;
  before: OutputsFile | null;
  draft: boolean;
  log: (line: string) => void;
  warnings: string[];
  client?: LlmClient;
}

async function makeReview(demo: string, r: ReviewInput): Promise<ReviewScene[]> {
  const { config, dir } = r;
  const narrationFile = path.join(dir, 'narration.json');
  const narration = fs.existsSync(narrationFile) ? readJson(narrationFile, NarrationFileSchema) : null;
  const textOf = (id: string): string | null => narration?.scenes.find((s) => s.id === id)?.narration ?? null;
  const pictures = path.join(r.out, 'review');
  fs.mkdirSync(pictures, { recursive: true });
  const vision = config.review.vision;
  const model = vision ? `${config.ai.vision.baseURL}|${config.ai.vision.model}` : null;
  let client: LlmClient | null = null;
  let visionFailed: string | null = null;
  const scenes: ReviewScene[] = [];
  const wanted = new Set<string>();

  for (const { scene, atMs } of reviewTimes(r.timeline, config.syncOffsetMs, r.totalMs)) {
    const image = path.join(pictures, `${scene}.jpg`);
    wanted.add(path.basename(image));
    const text = textOf(scene);
    const key = hashJson({ atMs, mainHash: r.mainHash, width: config.review.imageWidth, text, model });
    const old = r.before?.review?.find((s) => s.scene === scene) ?? null;
    let verdict = old !== null && old.key === key ? old.verdict : null;
    if (old === null || old.key !== key || !fs.existsSync(image)) {
      ffmpeg(['-ss', seconds(atMs), '-i', r.main, '-frames:v', '1', '-vf', `scale=${config.review.imageWidth}:-2`, '-q:v', '3', path.relative(dir, image)], dir);
      verdict = null;
    }
    if (vision && text !== null && verdict === null && visionFailed === null) {
      try {
        client ??= r.client ?? new OpenAiChatClient(config.ai.vision);
        verdict = await checkScene(client, {
          narration: text,
          imageUrl: imageDataUrl(image),
          product: config.ai.title,
          retries: config.ai.vision.retries,
          maxTokens: config.ai.vision.maxTokens,
        });
      } catch (e) {
        visionFailed = (e as Error).message;
      }
    }
    if (verdict !== null && !verdict.fits) r.warnings.push(`review: scene "${scene}": ${verdict.problem}`);
    scenes.push({ scene, atMs, image: path.relative(dir, image).split(path.sep).join('/'), narration: text, verdict, key });
  }
  for (const f of fs.readdirSync(pictures)) if (!wanted.has(f)) fs.rmSync(path.join(pictures, f), { force: true });
  if (visionFailed !== null) r.warnings.push(`review: the vision check did not run (${visionFailed}); check ai.vision with "pdg llm-check --role vision"`);
  const misfits = scenes.filter((s) => s.verdict !== null && !s.verdict.fits).length;
  r.log(`${demo}: review sheet of ${scenes.length} scenes${vision ? `, ${misfits} that may not fit the narration` : ''}`);
  return scenes;
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A page to look at the review sheet outside the studio (the pictures sit next to it).
export function reviewHtml(demo: string, scenes: ReviewScene[], warnings: string[]): string {
  const cards = scenes.map((s) => {
    const note =
      s.verdict === null ? '' : s.verdict.fits ? '<p class="ok">fits the narration</p>' : `<p class="warn">${esc(s.verdict.problem)}</p>`;
    return [
      `<figure>`,
      `<img src="${esc(s.image.replace(/^outputs\//, ''))}" alt="${esc(s.scene)}">`,
      `<figcaption><strong>${esc(s.scene)}</strong> <span>${(s.atMs / 1000).toFixed(1)} s</span>`,
      `<p>${s.narration === null ? '<em>(silent)</em>' : esc(s.narration)}</p>${note}</figcaption>`,
      `</figure>`,
    ].join('');
  });
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    `<title>${esc(demo)}: review sheet</title>`,
    '<style>body{font:14px system-ui,sans-serif;margin:24px;color:#111}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}',
    'figure{margin:0;border:1px solid #ddd;border-radius:8px;overflow:hidden}img{width:100%;display:block}figcaption{padding:8px 12px}',
    'span{color:#666}.warn{color:#b45309}.ok{color:#15803d}ul{color:#b45309}</style></head><body>',
    `<h1>${esc(demo)}: review sheet</h1>`,
    warnings.length > 0 ? `<ul>${warnings.map((w) => `<li>${esc(w.replace(/^review: /, ''))}</li>`).join('')}</ul>` : '',
    `<main>${cards.join('\n')}</main>`,
    '</body></html>',
    '',
  ].join('\n');
}
