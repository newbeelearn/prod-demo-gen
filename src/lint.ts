import type { Config, DurationsFile, NarrationFile, TimelineFile } from './schemas/index';
import { sceneHash, speechText } from './tts/scene-hash';

export type LintCode =
  | 'long-narration'
  | 'acronym'
  | 'pii'
  | 'missing-audio'
  | 'stale-audio'
  | 'overrun'
  | 'long-tail'
  | 'long-silent'
  | 'missing-await';

export interface LintIssue {
  code: LintCode;
  scene: string;
  message: string;
}

export function lintNarration(narration: NarrationFile, config: Config): LintIssue[] {
  const issues: LintIssue[] = [];
  const known = new Set(Object.keys(config.pronunciations));
  for (const scene of narration.scenes) {
    if (scene.narration === null) continue;
    const spoken = scene.tts ?? scene.narration;

    const estimateMs = Math.round(speechText(spoken, config).length * config.lint.msPerChar);
    if (estimateMs > config.lint.maxNarrationMs) {
      issues.push({
        code: 'long-narration',
        scene: scene.id,
        message: `narration is about ${Math.round(estimateMs / 1000)} s long; consider splitting the scene`,
      });
    }

    for (const word of new Set(spoken.match(/\b[A-Z]{2,6}\b/g) ?? [])) {
      if (!known.has(word)) {
        issues.push({
          code: 'acronym',
          scene: scene.id,
          message: `"${word}" may not be pronounced as intended; add it to pronunciations or spell it out`,
        });
      }
    }

    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(spoken)) {
      issues.push({ code: 'pii', scene: scene.id, message: 'narration contains an email address' });
    }
  }
  return issues;
}

export function lintAudio(narration: NarrationFile, durations: DurationsFile | null, config: Config): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const scene of narration.scenes) {
    if (scene.narration === null) continue;
    const entry = durations?.scenes[scene.id];
    if (entry === undefined) {
      issues.push({ code: 'missing-audio', scene: scene.id, message: 'no synthesized audio; run "pdg synthesize"' });
      continue;
    }
    const expected = sceneHash(speechText(scene.tts ?? scene.narration, config), config, scene.voice ?? config.tts.voice);
    if (entry.hash !== expected) {
      issues.push({
        code: 'stale-audio',
        scene: scene.id,
        message: 'audio is out of date (text or settings changed); run "pdg synthesize"',
      });
    }
  }
  return issues;
}

export function lintRecording(timeline: TimelineFile, config: Config): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const scene of timeline.scenes) {
    if (scene.narrationStartMs !== null && scene.audioMs > 0) {
      const narrationEnd = scene.narrationStartMs + scene.audioMs;
      if (narrationEnd > scene.endMs) {
        issues.push({
          code: 'overrun',
          scene: scene.id,
          message: `audio ends ${narrationEnd - scene.endMs} ms after the scene ends`,
        });
      }
      const tail = scene.endMs - narrationEnd;
      if (tail > config.lint.maxTailMs) {
        issues.push({
          code: 'long-tail',
          scene: scene.id,
          message: `actions continue ${Math.round(tail / 1000)} s after the narration ends; consider a longer narration`,
        });
      }
    } else if (scene.endMs - scene.startMs > config.lint.maxSilentSceneMs) {
      issues.push({
        code: 'long-silent',
        scene: scene.id,
        message: `silent scene lasts ${Math.round((scene.endMs - scene.startMs) / 1000)} s`,
      });
    }
  }
  return issues;
}
