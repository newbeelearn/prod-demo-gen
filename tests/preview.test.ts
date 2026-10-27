import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { renderPreviewHtml, type PreviewData } from '../src/preview';
import { previewStage } from '../src/stages/preview';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  TimelineFileSchema,
  resolveConfig,
} from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);

function data(overrides: Partial<PreviewData> = {}): PreviewData {
  return {
    demo: 'gsc-insight',
    narration: readJson(fixture('narration.json'), NarrationFileSchema),
    durations: readJson(fixture('durations.json'), DurationsFileSchema),
    timeline: readJson(fixture('timeline.json'), TimelineFileSchema),
    issues: [],
    video: null,
    syncOffsetMs: 60,
    ...overrides,
  };
}

describe('renderPreviewHtml', () => {
  it('lists every scene with an audio player for narrated scenes', () => {
    const html = renderPreviewHtml(data());
    expect(html).toContain('src="audio/load-data.wav"');
    expect(html).toContain('2840 ms');
    expect(html).toContain('(silent)');
    expect(html).toContain('No lint warnings.');
  });

  it('escapes HTML in narration text', () => {
    const narration = readJson(fixture('narration.json'), NarrationFileSchema);
    narration.scenes[0].narration = '<b>"x"&</b>';
    const html = renderPreviewHtml(data({ narration }));
    expect(html).toContain('&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;');
    expect(html).not.toContain('<b>"x"');
  });

  it('has no video element without a rendered video', () => {
    expect(renderPreviewHtml(data())).not.toContain('<video');
  });

  it('adds a video and jump buttons in video time (timeline start + sync offset)', () => {
    const html = renderPreviewHtml(data({ video: 'demo.mp4' }));
    expect(html).toContain('<video id="v" controls src="demo.mp4"');
    expect(html).toContain('data-start="1.26"');
  });

  it('lists lint warnings', () => {
    const html = renderPreviewHtml(data({ issues: [{ code: 'acronym', scene: 'load-data', message: 'msg' }] }));
    expect(html).toContain('[acronym] load-data: msg');
  });
});

describe('previewStage', () => {
  it('writes preview.html next to the artifacts', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-preview-'));
    writeJson(
      path.join(buildDir('gsc-insight', root), 'narration.json'),
      NarrationFileSchema,
      readJson(fixture('narration.json'), NarrationFileSchema),
    );
    const file = previewStage('gsc-insight', { root, config: resolveConfig({}) });
    expect(path.basename(file)).toBe('preview.html');
    expect(fs.readFileSync(file, 'utf8')).toContain('load-data');
  });
});
