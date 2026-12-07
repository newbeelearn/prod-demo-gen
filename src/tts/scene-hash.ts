import type { Config } from '../schemas/index';
import { cacheKey } from './cache';
import { normalizeSpeech } from './normalize';

export function speechText(source: string, config: Config): string {
  return normalizeSpeech(source, config.pronunciations);
}

export function sceneHash(text: string, config: Config, voice: string = config.tts.voice): string {
  return `sha256:${cacheKey({
    text,
    model: config.tts.model,
    voice,
    speed: config.tts.speed,
    format: config.tts.format,
    extra: config.tts.extra,
    processing:
      {
        trimSilence: config.audio.trimSilence,
        loudnessLUFS: config.audio.loudnessLUFS,
      },
  })}`;
}
