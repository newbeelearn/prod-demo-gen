import { execFileSync } from 'node:child_process';
import { ffprobeBin } from '../media-tools';

export interface AudioInfo {
  codec: string;
  sampleRate: number;
  channels: number;
  durationMs: number;
}

export function probeAudio(file: string): AudioInfo {
  const out = execFileSync(
    ffprobeBin(),
    [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=codec_name,sample_rate,channels:format=duration',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const json = JSON.parse(out) as {
    streams?: { codec_name?: string; sample_rate?: string; channels?: number }[];
    format?: { duration?: string };
  };
  const stream = json.streams?.[0];
  if (stream === undefined) throw new Error(`no audio stream in ${file}`);
  return {
    codec: stream.codec_name ?? 'unknown',
    sampleRate: Number(stream.sample_rate ?? 0),
    channels: stream.channels ?? 0,
    durationMs: Math.round(Number(json.format?.duration ?? 0) * 1000),
  };
}
