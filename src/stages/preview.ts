import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { renderPreviewHtml, type PreviewData } from '../preview';
import { lintDemo } from './lint';
import { DurationsFileSchema, NarrationFileSchema, TimelineFileSchema, type Config } from '../schemas/index';

export interface PreviewOptions {
  root?: string;
  config?: Config;
}

export function previewData(demo: string, opts: PreviewOptions = {}): PreviewData {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const narrationPath = path.join(dir, 'narration.json');
  if (!fs.existsSync(narrationPath)) {
    throw new Error(`${narrationPath} not found; run "pdg collect ${demo}" first`);
  }
  const config = opts.config ?? loadConfig(root, demo);
  const durationsPath = path.join(dir, 'durations.json');
  const timelinePath = path.join(dir, 'timeline.json');
  const video = fs.existsSync(path.join(dir, 'demo.mp4'))
    ? 'demo.mp4'
    : fs.existsSync(path.join(dir, 'demo.draft.mp4'))
      ? 'demo.draft.mp4'
      : null;

  return {
    demo,
    narration: readJson(narrationPath, NarrationFileSchema),
    durations: fs.existsSync(durationsPath) ? readJson(durationsPath, DurationsFileSchema) : null,
    timeline: fs.existsSync(timelinePath) ? readJson(timelinePath, TimelineFileSchema) : null,
    issues: lintDemo(demo, { root, config }),
    video,
    syncOffsetMs: config.syncOffsetMs,
  };
}

export function previewStage(demo: string, opts: PreviewOptions = {}): string {
  const file = path.join(buildDir(demo, opts.root ?? process.cwd()), 'preview.html');
  const html = renderPreviewHtml(previewData(demo, opts));
  fs.writeFileSync(file, html);
  return file;
}
