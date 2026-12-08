// Small text helpers for the interface (pure, tested in tests/ui-lib.test.ts).

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

export function duration(startIso: string, endIso: string | null, now: number = Date.now()): string {
  const end = endIso === null ? now : Date.parse(endIso);
  return seconds(Math.max(0, end - Date.parse(startIso)));
}

export function jobTitle(job: { command: string; demo: string | null }): string {
  return job.demo === null ? job.command : `${job.command} ${job.demo}`;
}

export function goalsFromText(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}

export function isKebab(text: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text);
}

// The scene fields that differ between the original and the edited version, in the shape POST /scenes expects.
export function sceneChange(
  before: { id: string; narration: string | null; caption?: string; tts?: string; voice?: string; padMs?: number; offsetMs?: number; ai?: string },
  after: { id: string; narration: string; caption: string; tts: string; voice: string; padMs: string; offsetMs: string; ai: string },
): { change: Record<string, unknown>; error: string | null } {
  const change: Record<string, unknown> = {};
  const clear: string[] = [];
  if (after.id !== before.id) {
    if (!isKebab(after.id)) return { change, error: 'the scene id must be kebab-case, for example "open-menu"' };
    change.rename = after.id;
  }
  const narration = after.narration.trim();
  if (narration === '' && before.narration !== null) change.silent = true;
  if (narration !== '' && narration !== before.narration) change.narration = narration;
  for (const key of ['caption', 'tts', 'voice', 'ai'] as const) {
    const value = after[key].trim();
    if (value === '' && before[key] !== undefined) clear.push(key);
    if (value !== '' && value !== before[key]) change[key] = value;
  }
  for (const key of ['padMs', 'offsetMs'] as const) {
    const text = after[key].trim();
    if (text === '') {
      if (before[key] !== undefined) clear.push(key);
      continue;
    }
    const n = Number(text);
    if (!Number.isInteger(n) || n < 0) return { change, error: `${key} must be a whole number of 0 or more` };
    if (n !== before[key]) change[key] = n;
  }
  if (clear.length > 0) change.clear = clear;
  return { change, error: null };
}
