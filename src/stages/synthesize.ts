import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../io';
import { loadConfig } from '../config-loader';
import { probeDurationMs } from '../audio/ffprobe';
import { processClip } from '../audio/process';
import { sceneHash, speechText } from '../tts/scene-hash';
import { OpenAiCompatibleProvider } from '../tts/openai-provider';
import type { TtsProvider } from '../tts/provider';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  type Config,
  type DurationEntry,
  type DurationsFile,
} from '../schemas/index';

export interface SynthesizeOptions {
  root?: string;
  config?: Config;
  provider?: TtsProvider;
  force?: boolean;
  only?: string;
  // scenes to synthesize again even when their text and voice did not change (the others use the cache)
  redo?: string[];
}

export interface SynthRow {
  id: string;
  chars: number;
  durationMs: number;
  status: 'new' | 'cached';
}

export async function synthesizeStage(demo: string, opts: SynthesizeOptions = {}): Promise<SynthRow[]> {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const narrationFile = path.join(dir, 'narration.json');
  if (!fs.existsSync(narrationFile)) {
    throw new Error(`${narrationFile} not found; run "pdg collect ${demo}" first`);
  }
  const narration = readJson(narrationFile, NarrationFileSchema);
  const config = opts.config ?? loadConfig(root, demo);
  const provider =
    opts.provider ?? new OpenAiCompatibleProvider({ baseURL: config.tts.baseURL, apiKey: config.tts.apiKey });

  const narrated = narration.scenes.filter((s) => s.narration !== null);
  if (opts.only !== undefined && !narrated.some((s) => s.id === opts.only)) {
    throw new Error(`--only: "${opts.only}" is not a narrated scene`);
  }
  for (const id of opts.redo ?? []) {
    if (!narrated.some((s) => s.id === id)) {
      throw new Error(`--redo-audio: "${id}" is not a narrated scene (narrated: ${narrated.map((s) => s.id).join(', ') || 'none'})`);
    }
  }

  const durationsFile = path.join(dir, 'durations.json');
  const previous = fs.existsSync(durationsFile) ? readJson(durationsFile, DurationsFileSchema) : null;
  const audioDir = path.join(dir, 'audio');
  fs.mkdirSync(audioDir, { recursive: true });
  const processing = { trimSilence: config.audio.trimSilence, loudnessLUFS: config.audio.loudnessLUFS };

  const scenes: Record<string, DurationEntry> = {};
  const rows: SynthRow[] = [];

  for (const scene of narrated) {
    const text = speechText(scene.tts ?? (scene.narration as string), config);
    const voice = scene.voice ?? config.tts.voice;
    const hash = sceneHash(text, config, voice);
    const relFile = `audio/${scene.id}.wav`;
    const absFile = path.join(dir, relFile);
    const old = previous?.scenes[scene.id];
    const haveOld = old !== undefined && fs.existsSync(absFile);

    if (opts.only !== undefined && opts.only !== scene.id) {
      if (old !== undefined && haveOld) {
        scenes[scene.id] = old;
        rows.push({ id: scene.id, chars: text.length, durationMs: old.durationMs, status: 'cached' });
      }
      continue;
    }

    if (old !== undefined && haveOld && !opts.force && !(opts.redo ?? []).includes(scene.id) && old.hash === hash) {
      scenes[scene.id] = old;
      rows.push({ id: scene.id, chars: text.length, durationMs: old.durationMs, status: 'cached' });
      continue;
    }

    const audio = await provider.synthesize({
      text,
      voice,
      model: config.tts.model,
      format: config.tts.format,
      speed: config.tts.speed,
      extra: config.tts.extra,
    });
    const rawFile = path.join(audioDir, `${scene.id}.raw.wav`);
    fs.writeFileSync(rawFile, audio);
    try {
      processClip(rawFile, absFile, processing);
    } finally {
      fs.rmSync(rawFile, { force: true });
    }
    const durationMs = probeDurationMs(absFile);
    scenes[scene.id] = { file: relFile, durationMs, hash };
    rows.push({ id: scene.id, chars: text.length, durationMs, status: 'new' });
  }

  const out: DurationsFile = {
    version: 1,
    tts: {
      baseURL: config.tts.baseURL,
      model: config.tts.model,
      voice: config.tts.voice,
      speed: config.tts.speed,
    },
    scenes,
  };
  writeJson(durationsFile, DurationsFileSchema, out);
  return rows;
}

export function formatSynthesizeTable(rows: SynthRow[]): string {
  const width = Math.max(5, ...rows.map((r) => r.id.length));
  const line = (a: string, b: string, c: string, d: string): string =>
    `${a.padEnd(width)}  ${b.padStart(5)}  ${c.padStart(7)}  ${d}`;
  return [
    line('scene', 'chars', 'ms', 'status'),
    ...rows.map((r) => line(r.id, String(r.chars), String(r.durationMs), r.status)),
  ].join('\n');
}
