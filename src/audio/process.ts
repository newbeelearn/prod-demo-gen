import { execFileSync } from 'node:child_process';
import { ffmpegBin } from '../media-tools';

export interface ClipProcessing {
  trimSilence: boolean;
  loudnessLUFS: number;
}

export function buildClipFilter(p: ClipProcessing): string {
  const parts: string[] = [];
  if (p.trimSilence) {
    const trim = 'silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB';
    parts.push(trim, 'areverse', trim, 'areverse');
  }
  parts.push(`loudnorm=I=${p.loudnessLUFS}:TP=-1.5:LRA=11`, 'aresample=24000');
  return parts.join(',');
}

export function processClip(input: string, output: string, p: ClipProcessing): void {
  try {
    execFileSync(
      ffmpegBin(),
      ['-y', '-loglevel', 'error', '-i', input, '-af', buildClipFilter(p), '-ac', '1', '-c:a', 'pcm_s16le', output],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (e) {
    const stderr = String((e as { stderr?: Buffer }).stderr ?? '').trim();
    throw new Error(`ffmpeg failed processing ${input}: ${stderr || (e as Error).message}`);
  }
}