import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { chromium } from 'playwright-core';

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
  required: boolean;
}

function run(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function attempt(name: string, required: boolean, fn: () => string): Check {
  try {
    return { name, ok: true, detail: fn(), required };
  } catch (e) {
    return { name, ok: false, detail: (e as Error).message.split('\n')[0], required };
  }
}

export function runChecks(): Check[] {
  return [
    attempt('node >= 20', true, () => {
      const v = process.versions.node;
      if (Number(v.split('.')[0]) < 20) throw new Error(`found ${v}`);
      return v;
    }),
    attempt('ffmpeg', true, () => run('ffmpeg', ['-version']).split('\n')[0]),
    attempt('ffprobe', true, () => run('ffprobe', ['-version']).split('\n')[0]),
    attempt('ffmpeg subtitles filter (libass)', true, () => {
      const out = run('ffmpeg', ['-hide_banner', '-filters']);
      if (!/\bsubtitles\b/.test(out)) throw new Error('subtitles filter missing');
      return 'present';
    }),
    attempt('playwright chromium', true, () => {
      const p = chromium.executablePath();
      if (!fs.existsSync(p)) throw new Error(`not installed (run: npx playwright install chromium)`);
      return p;
    }),
  ];
}

export async function checkTts(baseURL: string): Promise<Check> {
  try {
    const res = await fetch(`${baseURL}/models`, { signal: AbortSignal.timeout(2000) });
    return { name: 'tts endpoint', ok: res.ok, detail: `${baseURL}/models -> HTTP ${res.status}`, required: false };
  } catch {
    return { name: 'tts endpoint', ok: false, detail: `${baseURL} unreachable`, required: false };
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