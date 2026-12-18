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
  before: { id: string; narration: string | null; caption?: string; tts?: string; voice?: string; padMs?: number; offsetMs?: number; ai?: string; zoom?: boolean },
  after: { id: string; narration: string; caption: string; tts: string; voice: string; padMs: string; offsetMs: string; ai: string; zoom?: boolean },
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
  // zoom is only written as false (no automatic zoom in this scene); turning it back on removes the option
  if (after.zoom === false && before.zoom !== false) change.zoom = 'off';
  if (after.zoom === true && before.zoom === false) clear.push('zoom');
  if (clear.length > 0) change.clear = clear;
  return { change, error: null };
}

export type StepKind = 'open' | 'click' | 'type' | 'check' | 'wait' | 'code';

// What a recorded step does, from its outline summary and its source text, for the label in the scene editor.
export function stepKind(summary: string, text: string): StepKind {
  if (/^open\b/.test(summary)) return 'open';
  if (/^(fill|press|type)\b/.test(summary)) return 'type';
  if (/^(click|double-click|hover|check|uncheck|select|upload)\b/.test(summary)) return 'click';
  if (/\bexpect\s*\(/.test(text)) return 'check';
  if (/\.wait(ForTimeout|ForSelector|ForURL|ForLoadState)?\s*\(/.test(text)) return 'wait';
  return 'code';
}

// The recorded steps of each scene: the statements after its marker, up to the next marker.
// Statements before the first marker are `before`.
export function stepsByScene<T extends { markerId: string | null }>(items: T[]): { before: T[]; scenes: Map<string, T[]> } {
  const before: T[] = [];
  const scenes = new Map<string, T[]>();
  let current: T[] = before;
  for (const item of items) {
    if (item.markerId !== null) {
      current = [];
      scenes.set(item.markerId, current);
    } else current.push(item);
  }
  return { before, scenes };
}

// The scene the editor shows: the chosen one while it exists, else the first.
export function pickScene(ids: string[], chosen: string | null): string | null {
  return chosen !== null && ids.includes(chosen) ? chosen : (ids[0] ?? null);
}
