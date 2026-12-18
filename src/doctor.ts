import { execFileSync } from 'node:child_process';
import { missingBrowserHint, resolveBrowser, type BrowserChoice } from './browser-channel';
import { ffmpegBin, ffprobeBin } from './media-tools';

export interface Check {
  // stable: node, ffmpeg, ffprobe, libass, browser, tts
  id: string;
  name: string;
  ok: boolean;
  detail: string;
  required: boolean;
}

function run(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function attempt(id: string, name: string, required: boolean, fn: () => string): Check {
  try {
    return { id, name, ok: true, detail: fn(), required };
  } catch (e) {
    return { id, name, ok: false, detail: (e as Error).message.split('\n')[0], required };
  }
}

export function runChecks(browser: BrowserChoice = 'auto'): Check[] {
  const ffmpeg = ffmpegBin();
  const ffprobe = ffprobeBin();
  return [
    attempt('node', 'node >= 20', true, () => {
      const v = process.versions.node;
      if (Number(v.split('.')[0]) < 20) throw new Error(`found ${v}`);
      return v;
    }),
    attempt('ffmpeg', 'ffmpeg', true, () => run(ffmpeg, ['-version']).split('\n')[0]),
    attempt('ffprobe', 'ffprobe', true, () => run(ffprobe, ['-version']).split('\n')[0]),
    attempt('libass', 'ffmpeg subtitles filter (libass)', true, () => {
      const out = run(ffmpeg, ['-hide_banner', '-filters']);
      if (!/\bsubtitles\b/.test(out)) throw new Error('subtitles filter missing (set PDG_FFMPEG to an ffmpeg built with libass)');
      return 'present';
    }),
    attempt('browser', `browser (browser.channel: ${browser})`, true, () => {
      const resolved = resolveBrowser(browser);
      if (resolved.executable === null) throw new Error(missingBrowserHint(resolved));
      return `${resolved.name}: ${resolved.executable}`;
    }),
  ];
}

export async function checkTts(baseURL: string): Promise<Check> {
  try {
    const res = await fetch(`${baseURL}/models`, { signal: AbortSignal.timeout(2000) });
    return { id: 'tts', name: 'speech server (tts.baseURL)', ok: res.ok, detail: `${baseURL}/models -> HTTP ${res.status}`, required: false };
  } catch {
    return { id: 'tts', name: 'speech server (tts.baseURL)', ok: false, detail: `${baseURL} unreachable (only --mock runs work without it)`, required: false };
  }
}

export function formatChecks(checks: Check[]): string {
  return checks
    .map((c) => `${c.ok ? '✓' : c.required ? '✗' : '!'} ${c.name}: ${c.detail}`)
    .join('\n');
}

export function doctorExitCode(checks: Check[]): number {
  return checks.some((c) => !c.ok && c.required) ? 1 : 0;
}