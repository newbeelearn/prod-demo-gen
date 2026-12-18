import * as path from 'node:path';
import { buildDir, outputsDir } from '../io';
import { specFile } from '../project';
import { audioStage } from '../stages/audio';
import { captionsStage } from '../stages/captions';
import { collectStage, formatCollectSummary } from '../stages/collect';
import { formatLint, lintDemo, specIssues } from '../stages/lint';
import { findOverruns, formatRecordSummary, recordStage } from '../stages/record';
import { OUTPUTS_FILE, outputsStage } from '../stages/outputs';
import { renderStage } from '../stages/render';
import { formatSynthesizeTable, synthesizeStage } from '../stages/synthesize';
import { MockProvider } from '../tts/mock-provider';
import { hashFile, hashJson } from './hash';
import type { StageDef } from './orchestrator';
import type { Config } from '../schemas/index';

export interface PipelineOptions {
  root: string;
  config: Config;
  mock?: boolean;
  draft?: boolean;
  headed?: boolean;
  redoAudio?: string[];
  log?: (line: string) => void;
}

export function buildStages(demo: string, o: PipelineOptions): StageDef[] {
  const dir = buildDir(demo, o.root);
  const file = (name: string): string => path.join(dir, name);
  const c = o.config;
  const { apiKey: _apiKey, ...tts } = c.tts;
  const log = o.log ?? ((): void => {});
  const spec = (): string => specFile(demo, o.root);

  return [
    {
      name: 'collect',
      inputs: () => [hashFile(spec())],
      outputs: () => [file('narration.json')],
      run: () => {
        log(formatCollectSummary(collectStage(demo, o.root)));
        const problems = specIssues(demo, o.root);
        if (problems.length > 0) {
          throw new Error(`${formatLint(problems)}\nthe pacing would be wrong; add "await" and run again`);
        }
      },
    },
    {
      name: 'synthesize',
      inputs: () => [
        hashFile(file('narration.json')),
        hashJson({ tts, pronunciations: c.pronunciations, audio: c.audio, mock: o.mock === true }),
      ],
      outputs: () => [file('durations.json')],
      alwaysRun: (o.redoAudio ?? []).length > 0,
      before: () => {
        log(formatLint(lintDemo(demo, { root: o.root, config: c, textOnly: true })));
      },
      run: async () => {
        const rows = await synthesizeStage(demo, {
          root: o.root,
          config: c,
          provider: o.mock ? new MockProvider() : undefined,
          redo: o.redoAudio,
        });
        log(formatSynthesizeTable(rows));
      },
    },
    {
      name: 'record',
      inputs: () => [
        hashFile(spec()),
        hashFile(file('durations.json')),
        hashJson({
          video: c.video,
          slowMo: c.slowMo,
          padMs: c.padMs,
          trace: c.trace,
          ripple: [c.camera.ripple, c.camera.rippleColor],
        }),
      ],
      outputs: () => [file('video.webm'), file('timeline.json')],
      run: () => {
        const timeline = recordStage(demo, { root: o.root, config: c, headed: o.headed });
        log(formatRecordSummary(timeline));
        for (const warning of findOverruns(timeline)) log(`warning: ${warning}`);
      },
    },
    {
      name: 'captions',
      inputs: () => [
        hashFile(file('timeline.json')),
        hashJson({ captions: c.captions, syncOffsetMs: c.syncOffsetMs }),
      ],
      outputs: () => [file('captions.srt')],
      run: () => {
        const result = captionsStage(demo, { root: o.root, config: c });
        log(`${demo}: ${result.cues.length} caption cues`);
      },
    },
    {
      name: 'audio',
      inputs: () => [
        hashFile(file('timeline.json')),
        hashFile(file('durations.json')),
        hashJson({ syncOffsetMs: c.syncOffsetMs }),
      ],
      outputs: () => [file('narration.wav')],
      run: () => {
        const result = audioStage(demo, { root: o.root, config: c });
        log(`${demo}: narration track ${result.totalMs} ms from ${result.clips} clips`);
      },
    },
    {
      name: 'render',
      inputs: () => [
        hashFile(file('video.webm')),
        hashFile(file('timeline.json')),
        hashFile(file('narration.wav')),
        hashFile(file('captions.srt')),
        hashJson({
          fps: c.video.fps,
          captions: c.captions,
          draft: o.draft === true,
          camera: { ...c.camera, ripple: undefined, rippleColor: undefined },
          frame: c.frame,
          syncOffsetMs: c.syncOffsetMs,
        }),
      ],
      outputs: () => [file(o.draft ? 'demo.draft.mp4' : 'demo.mp4')],
      run: () => {
        const result = renderStage(demo, { root: o.root, config: c, draft: o.draft });
        for (const warning of result.warnings) log(`warning: ${warning}`);
        log(`${demo}: rendered ${result.file}`);
      },
    },
    {
      name: 'outputs',
      // each output is made again only when its own inputs changed (see stages/outputs.ts)
      inputs: () => [
        hashFile(file(o.draft ? 'demo.draft.mp4' : 'demo.mp4')),
        hashJson({ outputs: c.outputs, review: c.review, vision: c.review.vision ? [c.ai.vision.baseURL, c.ai.vision.model] : null, draft: o.draft === true }),
      ],
      outputs: () => [path.join(outputsDir(demo, o.root), OUTPUTS_FILE)],
      run: async () => {
        const result = await outputsStage(demo, { root: o.root, config: c, draft: o.draft, headed: o.headed, log });
        for (const warning of result.warnings) log(`warning: ${warning}`);
      },
    },
  ];
}
