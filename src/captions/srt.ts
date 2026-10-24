import type { TimelineFile } from '../schemas/index';
import { mergeShortCues, splitIntoCues, wrapLines } from './text';

export interface Cue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface CueOptions {
  maxCharsPerLine: number;
  maxLines: number;
  minCueMs: number;
  syncOffsetMs: number;
}

export function formatSrtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  const pad = (n: number, width: number): string => String(n).padStart(width, '0');
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

export function formatSrt(cues: Cue[]): string {
  if (cues.length === 0) return '';
  const blocks = cues.map(
    (c, i) => `${i + 1}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n${c.text}`,
  );
  return blocks.join('\n\n') + '\n';
}

export function buildCues(timeline: TimelineFile, o: CueOptions): Cue[] {
  const fits = (t: string): boolean => wrapLines(t, o.maxCharsPerLine).length <= o.maxLines;
  const cues: Cue[] = [];

  for (const scene of timeline.scenes) {
    if (scene.narrationStartMs === null || scene.caption === null || scene.audioMs <= 0) continue;
    const base = scene.narrationStartMs + o.syncOffsetMs;
    const pieces = mergeShortCues(
      splitIntoCues(scene.caption, o.maxCharsPerLine, o.maxLines),
      scene.audioMs,
      o.minCueMs,
      fits,
    );
    const total = pieces.reduce((sum, p) => sum + p.length, 0);
    if (total === 0) continue;

    let cumulative = 0;
    let start = Math.max(0, base);
    for (const piece of pieces) {
      cumulative += piece.length;
      const end = Math.max(0, base + Math.round((scene.audioMs * cumulative) / total));
      cues.push({ startMs: start, endMs: end, text: wrapLines(piece, o.maxCharsPerLine).join('\n') });
      start = end;
    }
  }

  for (let i = 1; i < cues.length; i++) {
    if (cues[i].startMs < cues[i - 1].endMs) {
      cues[i - 1].endMs = Math.max(cues[i].startMs, cues[i - 1].startMs);
    }
  }
  return cues.filter((c) => c.endMs > c.startMs);
}
