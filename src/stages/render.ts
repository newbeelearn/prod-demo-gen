import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, outputsDir, readJson, takeDir } from '../io';
import { loadConfig } from '../config-loader';
import { probeDurationMs } from '../audio/ffprobe';
import { ffmpegBin } from '../media-tools';
import { buildRenderArgs, formatCommand, shellQuote, type RenderOptions } from '../render/args';
import { resolveBrowser } from '../browser-channel';
import { cameraFilter, planCamera } from '../render/camera';
import { frameImage, frameLayout, frameSvg } from '../render/frame';
import { cropWindow, outputSize } from '../render/formats';
import { TimelineFileSchema, type Config, type OutputFormat } from '../schemas/index';

export interface RenderStageOptions {
  root?: string;
  config?: Config;
  draft?: boolean;
  dryRun?: boolean;
  // render this format of outputs.formats (into outputs/<name>.mp4) instead of the main video
  format?: OutputFormat;
}

export interface RenderResult {
  command: string;
  file: string;
  totalMs: number;
  ran: boolean;
  warnings: string[];
  // how many times the camera moves
  cameraMoves: number;
}

const REQUIRED: [string, string][] = [
  ['video.webm', 'record'],
  ['narration.wav', 'audio'],
  ['captions.srt', 'captions'],
  ['timeline.json', 'record'],
];

type Placement = Pick<RenderOptions, 'width' | 'height' | 'camera' | 'frame' | 'scaleTo' | 'style'> & { moves: number };

export function renderStage(demo: string, opts: RenderStageOptions = {}): RenderResult {
  const root = opts.root ?? process.cwd();
  const format = opts.format;
  // a format recorded on its own has its own recording; a reframed one is cut from the main recording
  const dir = format?.mode === 'record' ? takeDir(demo, format.name, root) : buildDir(demo, root);
  for (const [name, stage] of REQUIRED) {
    if (!fs.existsSync(path.join(dir, name))) {
      const hint = format === undefined ? `run "pdg ${stage} ${demo}" first` : `run "pdg outputs ${demo}" (or "pdg ${stage} ${demo}") first`;
      throw new Error(`${path.join(dir, name)} not found; ${hint}`);
    }
  }
  const config = opts.config ?? loadConfig(root, demo);
  const timeline = readJson(path.join(dir, 'timeline.json'), TimelineFileSchema);
  const warnings: string[] = [];

  let totalMs = probeDurationMs(path.join(dir, 'narration.wav'));
  const videoMs = probeDurationMs(path.join(dir, 'video.webm'));
  if (totalMs > videoMs) {
    warnings.push(`narration track (${totalMs} ms) is longer than the video (${videoMs} ms); cutting at the video end`);
    totalMs = videoMs;
  }

  const draft = opts.draft ?? false;
  const base = format === undefined ? 'demo' : format.name;
  const output = draft ? `${base}.draft.mp4` : `${base}.mp4`;
  // ffmpeg writes a partial file that replaces the video only when it is complete, so a failed render keeps the last good one
  const partial = draft ? `${base}.draft.partial.mp4` : `${base}.partial.mp4`;
  const outDir = format === undefined ? dir : outputsDir(demo, root);
  const hasCaptions = fs.statSync(path.join(dir, 'captions.srt')).size > 0;
  if ((timeline.actions ?? []).length === 0 && config.camera.auto) {
    warnings.push('camera.auto is on but the recording has no actions (recorded before the camera existed?); run "pdg run --from record"');
  }
  const channel = (): 'chrome' | 'msedge' | undefined => resolveBrowser(config.browser.channel).channel;
  const drawFrame = (svg: string, w: number, h: number): string => (opts.dryRun ? 'frame.png' : frameImage(svg, w, h, outDir, channel()));
  if (!opts.dryRun) fs.mkdirSync(outDir, { recursive: true });
  const place = format === undefined ? placeMain(config, timeline, totalMs, drawFrame) : placeFormat(format, config, timeline, totalMs, drawFrame);

  const args = buildRenderArgs({
    video: path.relative(outDir, path.join(dir, 'video.webm')),
    audio: path.relative(outDir, path.join(dir, 'narration.wav')),
    subtitles: hasCaptions ? path.relative(outDir, path.join(dir, 'captions.srt')) : null,
    output: partial,
    totalMs,
    fps: config.video.fps,
    draft,
    ...place,
  });
  const command = `cd ${shellQuote(outDir)} && ${formatCommand(args)}`;
  const file = path.join(outDir, output);

  if (opts.dryRun) return { command, file, totalMs, ran: false, warnings, cameraMoves: place.moves };
  const partialFile = path.join(outDir, partial);
  fs.rmSync(partialFile, { force: true });
  try {
    execFileSync(ffmpegBin(), args, { cwd: outDir, stdio: 'inherit' });
    if (!fs.existsSync(partialFile)) throw new Error('ffmpeg finished but the output file was not created');
  } catch (e) {
    fs.rmSync(partialFile, { force: true });
    const kept = fs.existsSync(file) ? `; the previous ${output} is kept` : '';
    throw new Error(`${(e as Error).message}${kept}`);
  }
  fs.renameSync(partialFile, file);
  return { command, file, totalMs, ran: true, warnings, cameraMoves: place.moves };
}

type Timeline = ReturnType<typeof TimelineFileSchema.parse>;
type DrawFrame = (svg: string, width: number, height: number) => string;

// The main video: the size of the recording, the camera over all of it, the frame around it.
function placeMain(config: Config, timeline: Timeline, totalMs: number, drawFrame: DrawFrame): Placement {
  const { width, height } = timeline.size;
  const moves = planCamera({
    actions: timeline.actions ?? [],
    scenes: timeline.scenes,
    width,
    height,
    camera: config.camera,
    offsetMs: config.syncOffsetMs,
    totalMs,
  });
  let frame: Placement['frame'] = null;
  if (config.frame.style !== 'none') {
    const layout = frameLayout(config.frame, width, height);
    frame = { image: drawFrame(frameSvg(config.frame, layout, timeline.pageUrl ?? null), width, height), content: layout.content };
  }
  return { width, height, camera: cameraFilter(moves, width, height), frame, style: config.captions, moves: moves.length };
}

// Another shape. crop: the part of the page in that shape follows the actions, then fills the picture.
// pad: the whole page sits in the picture (in the frame when there is one, else on black), the captions below it.
function placeFormat(format: OutputFormat, config: Config, timeline: Timeline, totalMs: number, drawFrame: DrawFrame): Placement {
  const page = timeline.size;
  const out = outputSize(format, config.video);
  // captions grow with the height of the picture; in a narrower shape they keep their size against its width instead
  const k = Math.min(1, out.width / out.height / (config.video.width / config.video.height));
  const style = { ...config.captions, fontSize: Math.max(8, Math.round(config.captions.fontSize * k)), marginV: Math.round(config.captions.marginV * k) };
  const input = {
    actions: timeline.actions ?? [],
    scenes: timeline.scenes,
    width: page.width,
    height: page.height,
    camera: config.camera,
    offsetMs: config.syncOffsetMs,
    totalMs,
  };
  if (format.fit === 'crop') {
    const win = cropWindow(page, format.aspect);
    const moves = planCamera({ ...input, window: win, follow: true });
    return {
      width: out.width,
      height: out.height,
      camera: cameraFilter(moves, page.width, page.height, win),
      scaleTo: out,
      style,
      frame: null,
      moves: moves.length,
    };
  }
  const moves = planCamera(input);
  const framed = config.frame.style !== 'none';
  const layout = frameLayout(framed ? config.frame : { ...config.frame, style: 'plain', padding: 0 }, out.width, out.height, page);
  const image = framed ? drawFrame(frameSvg(config.frame, layout, timeline.pageUrl ?? null), out.width, out.height) : null;
  return {
    width: out.width,
    height: out.height,
    camera: cameraFilter(moves, page.width, page.height),
    frame: { image, content: layout.content },
    style,
    moves: moves.length,
  };
}
