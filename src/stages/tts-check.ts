import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir } from '../io';
import { loadConfig } from '../config-loader';
import { probeAudio, type AudioInfo } from '../audio/probe-audio';
import { probeDurationMs } from '../audio/ffprobe';
import { processClip } from '../audio/process';
import { OpenAiCompatibleProvider } from '../tts/openai-provider';
import type { TtsProvider } from '../tts/provider';
import { speechText } from '../tts/scene-hash';
import type { Config } from '../schemas/index';

export const DEFAULT_CHECK_TEXT =
  'This is a short test of the narration voice, so you can judge the sound and the speaking speed.';

export interface TtsCheckOptions {
  root?: string;
  config?: Config;
  text?: string;
  voice?: string;
  model?: string;
  speed?: number;
  provider?: TtsProvider;
}

export interface TtsCheckResult {
  baseURL: string;
  model: string;
  voice: string;
  speed: number;
  text: string;
  requestMs: number;
  raw: AudioInfo;
  processedMs: number;
  msPerChar: number;
  lintMsPerChar: number;
  file: string;
}

export async function ttsCheck(opts: TtsCheckOptions = {}): Promise<TtsCheckResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root);
  const model = opts.model ?? config.tts.model;
  const voice = opts.voice ?? config.tts.voice;
  const speed = opts.speed ?? config.tts.speed;
  const text = speechText(opts.text ?? DEFAULT_CHECK_TEXT, config);
  if (text === '') throw new Error('tts-check: the sentence is empty');

  const provider =
    opts.provider ?? new OpenAiCompatibleProvider({ baseURL: config.tts.baseURL, apiKey: config.tts.apiKey });
  const dir = buildDir('tts-check', root);
  fs.mkdirSync(dir, { recursive: true });

  const started = Date.now();
  const audio = await provider.synthesize({
    text,
    voice,
    model,
    format: config.tts.format,
    speed,
    extra: config.tts.extra,
  });
  const requestMs = Date.now() - started;

  const rawFile = path.join(dir, 'raw.bin');
  fs.writeFileSync(rawFile, audio);
  let raw: AudioInfo;
  try {
    raw = probeAudio(rawFile);
  } catch {
    throw new Error(
      `tts-check: the server response is not audio that ffprobe can read (${audio.length} bytes, starts with: ${JSON.stringify(
        audio.subarray(0, 80).toString('utf8'),
      )})`,
    );
  }

  const file = path.join(dir, 'check.wav');
  processClip(rawFile, file, {
    trimSilence: config.audio.trimSilence,
    loudnessLUFS: config.audio.loudnessLUFS,
  });
  const processedMs = probeDurationMs(file);

  return {
    baseURL: config.tts.baseURL,
    model,
    voice,
    speed,
    text,
    requestMs,
    raw,
    processedMs,
    msPerChar: Math.round(processedMs / text.length),
    lintMsPerChar: config.lint.msPerChar,
    file,
  };
}

export function formatTtsCheck(r: TtsCheckResult): string {
  return [
    'tts check',
    `  server:       ${r.baseURL}  model ${r.model}  voice ${r.voice}  speed ${r.speed}`,
    `  text:         "${r.text}" (${r.text.length} chars)`,
    `  request:      ${r.requestMs} ms`,
    `  raw audio:    ${r.raw.codec}, ${r.raw.sampleRate} Hz, ${r.raw.channels} ch, ${r.raw.durationMs} ms`,
    `  processed:    ${r.processedMs} ms -> ${r.file}`,
    `  speech rate:  ${r.msPerChar} ms per character (lint.msPerChar is ${r.lintMsPerChar})`,
  ].join('\n');
}
