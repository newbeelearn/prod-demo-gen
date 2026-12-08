# prd-demo-gen — P2-6b (bring the P2-5 pieces in line with the plan)

**Why:** your repository at `7bbfd97` is missing parts of P2-5, and some parts were built differently from the plan. These gaps are behind the save problem:

1. `ui/src/lib/format.ts` leaves `voice` out of `sceneChange`. A voice picked in a scene card is never sent, so **Save** does nothing, **Save and redo audio** remakes the audio with the old voice, and the card stays edited. That keeps **Rewrite narration…** and **Write caption…** locked.
2. The **Pipeline** status table in Run & preview (up to date / out of date / not run, with **Run up to <stage>**) is missing.
3. In the chat, `regenerate_audio` runs without asking and runs the whole pipeline, render included. The agreed behaviour is that it asks first and stops after the audio (`--to synthesize`). The chat's system prompt also lacks the pipeline status line and the demo voice, and `set_voice` with `default` sends `voice: null`.
4. The chat lines for `pipeline_status`, `set_voice`, `regenerate_audio` and `run_demo` with from/to have no readable text.
5. The P2-5 documentation (README, runbook, spec reference, workflow, ui) is missing.

Every change below replaces a whole file with the reference version, so nothing depends on what your copy looks like now. The rest of your repository already matches the reference, apart from missing final newlines in a few files, which this plan does not touch.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. This plan was checked by applying every change, in order, to a clean clone of your commit `7bbfd97` and running each Verify; the result matched the reference implementation file for file, and the full suite passed (apart from the end-to-end test, which cannot run in the checking sandbox).

---

## Prompt 1: scene save sends the voice; chat lines and the status API

**Context:** `sceneChange` compares and sends `voice` like caption and tts. `describeCall` names the new chat tools. `api.ts` only moves `voices` into the plan's order.
**Target Files:** `ui/src/lib/format.ts`, `ui/src/lib/chat.ts`, `ui/src/api.ts`, `tests/ui-lib.test.ts`

**Change 1:** `ui/src/lib/format.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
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
```

**Change 2:** `ui/src/lib/chat.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
// The chat messages and their text helpers (pure, tested in tests/ui-lib.test.ts).
// The message shapes are those of POST /api/chat (docs/ui.md, "Chat").

export interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: WireToolCall[]; reasoning?: string }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface PendingCall {
  id: string;
  name: string;
  arguments: string;
}

export type ChatEndState = 'done' | 'needs-approval' | 'cancelled' | 'failed';

export interface ChatEnd {
  state: ChatEndState;
  pending: PendingCall[];
  error: string | null;
}

export interface SseEvent {
  event: string;
  data: string;
}

// Splits a server-sent event stream into whole events; `rest` is the incomplete end, kept for the next chunk.
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const text = buffer.replace(/\r\n/g, '\n');
  const blocks = text.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length > 0) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

function argsOf(call: { arguments: string }): Record<string, unknown> {
  try {
    const value = JSON.parse(call.arguments) as unknown;
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined ? '?' : JSON.stringify(v));

// One line that says what a tool call does, for the chat and the approval card.
export function describeCall(call: { name: string; arguments: string }): string {
  const a = argsOf(call);
  switch (call.name) {
    case 'list_scenes':
      return 'List the scenes';
    case 'show_scene':
      return `Look at scene ${str(a.scene)}`;
    case 'set_narration':
      return `Set the narration of ${str(a.scene)}: "${str(a.narration)}"`;
    case 'rewrite_narration':
      return `Rewrite the narration of ${str(a.scene)}: ${str(a.instruction)}`;
    case 'set_caption':
      return `Set the caption of ${str(a.scene)}: "${str(a.caption)}"`;
    case 'write_caption':
      return `Write a caption for ${str(a.scene)}: ${str(a.instruction)}`;
    case 'set_pause':
      return `Set the pause after ${str(a.scene)} to ${str(a.padMs)} ms`;
    case 'reauthor_scene':
      return `Record scene ${str(a.scene)} again in the browser: ${str(a.goal)}`;
    case 'add_scene':
      return `Record a new scene ${a.after === undefined ? 'at the end' : `after ${str(a.after)}`}: ${str(a.goal)}`;
    case 'remove_scene':
      return `Remove the marker of scene ${str(a.scene)}`;
    case 'run_demo':
      if (a.from !== undefined || a.to !== undefined) {
        return `Run the pipeline${a.from !== undefined ? ` from ${str(a.from)}` : ''}${a.to !== undefined ? ` up to ${str(a.to)}` : ''}${a.draft === true ? ' (quick draft)' : ''}`;
      }
      return a.draft === true ? 'Render a quick draft video' : 'Render the final video';
    case 'pipeline_status':
      return 'Check which stages are out of date';
    case 'set_voice':
      if (a.scene !== undefined) return a.voice === 'default' ? `Use the demo's voice again for scene ${str(a.scene)}` : `Use the voice ${str(a.voice)} for scene ${str(a.scene)}`;
      return a.voice === 'default' ? 'Use the default voice for the whole demo' : `Use the voice ${str(a.voice)} for the whole demo`;
    case 'regenerate_audio':
      return a.scene !== undefined ? `Make the audio again: scene ${str(a.scene)} and every changed scene` : 'Make the audio of the changed scenes again';
    default:
      return `${call.name} ${call.arguments}`;
  }
}

// The tool answer for each call id, to show it under the call.
export function toolResults(messages: ChatMessage[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of messages) if (m.role === 'tool') out.set(m.tool_call_id, m.content);
  return out;
}

export interface ChatExport {
  format: 'pdg-chat';
  version: 1;
  demo: string;
  exportedAt: string;
  messages: ChatMessage[];
  pending: PendingCall[];
}

export function chatExport(demo: string, messages: ChatMessage[], pending: PendingCall[], now: Date = new Date()): ChatExport {
  return { format: 'pdg-chat', version: 1, demo, exportedAt: now.toISOString(), messages, pending };
}

function isMessage(m: unknown): m is ChatMessage {
  if (typeof m !== 'object' || m === null) return false;
  const r = m as Record<string, unknown>;
  if (typeof r.content !== 'string') return false;
  if (r.role === 'user') return true;
  if (r.role === 'tool') return typeof r.tool_call_id === 'string';
  if (r.role !== 'assistant') return false;
  return (
    r.tool_calls === undefined ||
    (Array.isArray(r.tool_calls) &&
      r.tool_calls.every((c) => {
        const call = c as Record<string, any>;
        return typeof call?.id === 'string' && typeof call?.function?.name === 'string' && typeof call?.function?.arguments === 'string';
      }))
  );
}

// Reads an exported chat file; throws with a message for the user when it is not one.
export function parseChatExport(text: string): ChatExport {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('the file is not JSON');
  }
  const r = value as Record<string, unknown>;
  if (typeof r !== 'object' || r === null || r.format !== 'pdg-chat') throw new Error('the file is not a pdg chat export');
  if (r.version !== 1) throw new Error(`unknown chat export version ${String(r.version)}`);
  if (typeof r.demo !== 'string' || !Array.isArray(r.messages) || !r.messages.every(isMessage)) {
    throw new Error('the chat export is damaged: demo or messages are missing or wrong');
  }
  const pending = Array.isArray(r.pending)
    ? (r.pending as PendingCall[]).filter((p) => typeof p?.id === 'string' && typeof p?.name === 'string' && typeof p?.arguments === 'string')
    : [];
  return {
    format: 'pdg-chat',
    version: 1,
    demo: r.demo,
    exportedAt: typeof r.exportedAt === 'string' ? r.exportedAt : '',
    messages: r.messages as ChatMessage[],
    pending,
  };
}

export function exportFileName(demo: string, now: Date = new Date()): string {
  return `${demo}-chat-${now.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
}
```

**Change 3:** `ui/src/api.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
// Types and calls of the pdg ui API (docs/ui.md).
import { parseSse, type ChatMessage, type SseEvent } from './lib/chat';

export interface DemoSummary {
  name: string;
  hasSpec: boolean;
  hasConfig: boolean;
  video: string | null;
}

export interface OutlineItem {
  index: number;
  line: number;
  kind: 'marker' | 'statement';
  markerId: string | null;
  text: string;
  summary: string;
  anchor: string;
  warning?: string;
}

export interface SceneFields {
  id: string;
  narration: string | null;
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: number;
  offsetMs?: number;
  ai?: string;
}

export interface SceneEntry {
  id: string;
  line: number;
  editable: boolean;
  fields: SceneFields | null;
  reason: string | null;
}

export interface DemoDetail {
  name: string;
  file: string;
  text: string;
  fileHash: string;
  items: OutlineItem[];
  scenes: SceneEntry[];
  parseError: string | null;
}

export interface ConfigData {
  global: Record<string, unknown> | null;
  demo: Record<string, unknown> | null;
  effective: Record<string, unknown> | null;
  error: string | null;
}

export type JobState = 'running' | 'done' | 'failed' | 'cancelled';

export interface JobInfo {
  id: string;
  command: string;
  demo: string | null;
  argv: string[];
  state: JobState;
  startedAt: string;
  endedAt: string | null;
  exitCode: number | null;
  result: unknown;
  error: string | null;
}

export interface PreviewScene {
  id: string;
  order: number;
  narration: string | null;
  caption?: string | null;
  tts?: string | null;
}

export interface PreviewData {
  demo: string;
  narration: { scenes: PreviewScene[] };
  durations: { scenes: Record<string, { file: string; durationMs: number }> } | null;
  timeline: { scenes: { id: string; startMs: number; endMs: number }[] } | null;
  issues: { code: string; scene: string; message: string }[];
  video: string | null;
  syncOffsetMs: number;
}

export interface StageStatus {
  stage: string;
  state: 'done' | 'stale' | 'not-run';
  reason: string;
}

export type Placement = { kind: 'append' } | { kind: 'after'; scene: string } | { kind: 'replace'; scene: string };

export interface ChatBody {
  demo: string;
  messages: ChatMessage[];
  decisions?: Record<string, boolean>;
  thinking?: 'on' | 'off';
  headed?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.error === 'string' ? body.error : `request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

const enc = encodeURIComponent;

// POST /api/chat answers with server-sent events; fetch reads them as they arrive (EventSource only does GET).
async function chat(body: ChatBody, onEvent: (event: SseEvent) => void): Promise<void> {
  const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok || res.body === null) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(res.status, data);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const parsed = parseSse(buffer + decoder.decode(value, { stream: true }));
    buffer = parsed.rest;
    parsed.events.forEach(onEvent);
  }
  parseSse(`${buffer}\n\n`).events.forEach(onEvent);
}

export const api = {
  health: () => call<{ ok: boolean; root: string }>('GET', '/api/health'),
  chat,
  cancelChat: () => call<{ cancelled: boolean }>('POST', '/api/chat/cancel', {}),
  demos: () => call<DemoSummary[]>('GET', '/api/demos'),
  demo: (demo: string) => call<DemoDetail>('GET', `/api/demos/${enc(demo)}`),
  saveSpec: (demo: string, text: string, basedOn: string) =>
    call<{ fileHash: string }>('PUT', `/api/demos/${enc(demo)}/spec`, { text, basedOn }),
  editScene: (demo: string, id: string, change: Record<string, unknown>) =>
    call<{ result: unknown; detail: DemoDetail }>('POST', `/api/demos/${enc(demo)}/scenes/${enc(id)}`, change),
  preview: (demo: string) => call<{ preview: PreviewData | null }>('GET', `/api/demos/${enc(demo)}/preview`),
  status: (demo: string) => call<{ stages: StageStatus[] }>('GET', `/api/demos/${enc(demo)}/status`),
  voices: (demo: string | null) => call<{ voices: string[]; error: string | null }>('GET', demo === null ? '/api/voices' : `/api/voices?demo=${enc(demo)}`),
  fileUrl: (demo: string, file: string) => `/api/demos/${enc(demo)}/files/${file.split('/').map(enc).join('/')}`,
  schema: () => call<Record<string, unknown>>('GET', '/api/schema'),
  config: (demo: string | null) => call<ConfigData>('GET', demo === null ? '/api/config' : `/api/config?demo=${enc(demo)}`),
  saveConfig: (scope: 'global' | 'demo', demo: string | null, settings: Record<string, unknown>) =>
    call<ConfigData>('PUT', '/api/config', { scope, demo: demo ?? undefined, settings }),
  jobs: () => call<{ current: JobInfo | null; jobs: JobInfo[] }>('GET', '/api/jobs'),
  job: (id: string) => call<JobInfo & { lines: string[] }>('GET', `/api/jobs/${enc(id)}`),
  startJob: (command: string, options: Record<string, unknown>) => call<JobInfo>('POST', '/api/jobs', { command, options }),
  cancelJob: (id: string) => call<{ cancelled: boolean }>('POST', `/api/jobs/${enc(id)}/cancel`, {}),
};
```

**Change 4:** `tests/ui-lib.test.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { renderConfigSchema } from '../src/config-docs';
import { chatExport, describeCall, exportFileName, parseChatExport, parseSse, toolResults, type ChatMessage } from '../ui/src/lib/chat';
import { duration, goalsFromText, isKebab, sceneChange } from '../ui/src/lib/format';
import {
  formatValue,
  getPath,
  matchesFilter,
  parseInput,
  setPath,
  settingFields,
  unsetPath,
  type SchemaNode,
  type SettingField,
} from '../ui/src/lib/settings';

const fields = settingFields(JSON.parse(renderConfigSchema()) as SchemaNode);
const field = (path: string): SettingField => fields.find((f) => f.path === path) as SettingField;

describe('settings form', () => {
  it('turns the schema into one field per setting with the right kind', () => {
    expect(fields.find((f) => f.path === '$schema')).toBeUndefined();
    expect(field('padMs')).toMatchObject({ group: 'general', kind: 'integer', defaultValue: 400, min: 0 });
    expect(field('tts.speed')).toMatchObject({ group: 'tts', kind: 'number' });
    expect(field('trace').kind).toBe('boolean');
    expect(field('ai.level')).toMatchObject({ kind: 'enum', options: ['steps', 'hint', 'text', 'facts', 'images'] });
    expect(field('tts.format')).toMatchObject({ kind: 'enum', options: ['wav'] });
    expect(field('ai.prompt.system').kind).toBe('lines');
    expect(field('pronunciations').kind).toBe('json');
    expect(field('ai.styles').kind).toBe('json');
    expect(field('ai.narration.model').group).toBe('ai.narration');
    expect(field('ai.narration.model').description).toContain('model name');
  });

  it('parses and formats input', () => {
    expect(parseInput(field('padMs'), '650')).toEqual({ ok: true, value: 650 });
    expect(parseInput(field('padMs'), '6.5')).toEqual({ ok: false, error: 'enter a whole number' });
    expect(parseInput(field('padMs'), '-1')).toEqual({ ok: false, error: 'must be at least 0' });
    expect(parseInput(field('ai.narration.temperature'), '3')).toEqual({ ok: false, error: 'must be at most 2' });
    expect(parseInput(field('trace'), 'true')).toEqual({ ok: true, value: true });
    expect(parseInput(field('pronunciations'), '{"GSC":"G S C"}')).toEqual({ ok: true, value: { GSC: 'G S C' } });
    expect(parseInput(field('pronunciations'), '{GSC}')).toEqual({ ok: false, error: 'not valid JSON' });
    expect(parseInput(field('ai.prompt.system'), 'a\nb')).toEqual({ ok: true, value: ['a', 'b'] });
    expect(formatValue(field('ai.prompt.system'), ['a', 'b'])).toBe('a\nb');
    expect(formatValue(field('padMs'), undefined)).toBe('');
  });

  it('sets and removes values by path and drops empty objects', () => {
    const a = setPath({}, 'ai.narration.model', 'qwen');
    expect(a).toEqual({ ai: { narration: { model: 'qwen' } } });
    expect(getPath(a, 'ai.narration.model')).toBe('qwen');
    expect(getPath(a, 'ai.vision.model')).toBeUndefined();
    const b = setPath(a, 'padMs', 500);
    expect(unsetPath(b, 'ai.narration.model')).toEqual({ padMs: 500 });
    expect(unsetPath(b, 'video.fps')).toBe(b);
  });

  it('filters by path and description', () => {
    expect(fields.filter((f) => matchesFilter(f, 'loudness')).map((f) => f.path)).toEqual(['audio.loudnessLUFS']);
    expect(fields.filter((f) => matchesFilter(f, '')).length).toBe(fields.length);
  });
});

describe('format helpers', () => {
  it('reads goals and checks names', () => {
    expect(goalsFromText(' open the menu \n\n# a comment\nsearch for x\n')).toEqual(['open the menu', 'search for x']);
    expect(isKebab('my-demo-2')).toBe(true);
    expect(isKebab('My_Demo')).toBe(false);
    expect(duration('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:12.340Z')).toBe('12.3 s');
  });

  it('sceneChange sends only what changed', () => {
    const before = { id: 'intro', narration: 'Hi.', caption: 'Hello', padMs: 300 };
    const same = { id: 'intro', narration: 'Hi.', caption: 'Hello', tts: '', voice: '', padMs: '300', offsetMs: '', ai: '' };
    expect(sceneChange(before, same)).toEqual({ change: {}, error: null });
    expect(sceneChange(before, { ...same, narration: 'Hello there.', caption: '', padMs: '', ai: 'greet' })).toEqual({
      change: { narration: 'Hello there.', ai: 'greet', clear: ['caption', 'padMs'] },
      error: null,
    });
    expect(sceneChange(before, { ...same, narration: '  ', id: 'start' }).change).toEqual({ rename: 'start', silent: true });
    expect(sceneChange(before, { ...same, id: 'Bad Id' }).error).toMatch(/kebab-case/);
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
    expect(sceneChange(before, { ...same, voice: 'bf_emma' }).change).toEqual({ voice: 'bf_emma' });
  });
});

describe('chat helpers', () => {
  it('splits a server-sent event stream into events and keeps the incomplete end', () => {
    const first = parseSse(': connected\n\nevent: message\ndata: {"a":1}\n\nevent: log\ndata: {"line":');
    expect(first.events).toEqual([{ event: 'message', data: '{"a":1}' }]);
    expect(first.rest).toBe('event: log\ndata: {"line":');
    expect(parseSse(`${first.rest}"x"}\r\n\r\n`).events).toEqual([{ event: 'log', data: '{"line":"x"}' }]);
  });

  it('says what a tool call does', () => {
    expect(describeCall({ name: 'run_demo', arguments: '{"draft":true}' })).toBe('Render a quick draft video');
    expect(describeCall({ name: 'add_scene', arguments: '{"goal":"open export"}' })).toBe('Record a new scene at the end: open export');
    expect(describeCall({ name: 'reauthor_scene', arguments: '{"scene":"dates","goal":"pick May"}' })).toBe('Record scene dates again in the browser: pick May');
    expect(describeCall({ name: 'set_pause', arguments: 'not json' })).toBe('Set the pause after ? to ? ms');
    expect(describeCall({ name: 'run_demo', arguments: '{"draft":false,"to":"synthesize"}' })).toBe('Run the pipeline up to synthesize');
    expect(describeCall({ name: 'set_voice', arguments: '{"voice":"bf_emma","scene":"intro"}' })).toBe('Use the voice bf_emma for scene intro');
    expect(describeCall({ name: 'regenerate_audio', arguments: '{}' })).toBe('Make the audio of the changed scenes again');
  });

  it('exports and reads a chat file, and refuses other files', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_scenes', arguments: '{}' } }] },
      { role: 'tool', content: '- intro', tool_call_id: 'c1' },
    ];
    const file = chatExport('demo-a', messages, [], new Date('2026-12-06T10:20:30Z'));
    expect(parseChatExport(JSON.stringify(file))).toEqual(file);
    expect(toolResults(messages).get('c1')).toBe('- intro');
    expect(exportFileName('demo-a', new Date('2026-12-06T10:20:30Z'))).toBe('demo-a-chat-2026-12-06-10-20-30.json');
    expect(() => parseChatExport('{')).toThrow('the file is not JSON');
    expect(() => parseChatExport('{"format":"other"}')).toThrow('not a pdg chat export');
    expect(() => parseChatExport(JSON.stringify({ ...file, messages: [{ role: 'system', content: 'x' }] }))).toThrow('damaged');
  });
});
```

**Verify:** `(cd ui && npx tsc --noEmit)` prints nothing. `npx vitest run tests/ui-lib.test.ts` ends with `Tests  9 passed (9)`.

---

## Prompt 2: Pipeline status in Run & preview

**Context:** The `Status` table reloads after every job and after every change to the spec or the settings.
**Target Files:** `ui/src/components/RunTab.tsx`, `ui/src/styles.css`

**Change 1:** `ui/src/components/RunTab.tsx`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type PreviewData, type StageStatus } from '../api';
import { showError, startJob, useApp } from '../store';

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'];

const STATE_LABEL = { done: 'up to date', stale: 'out of date', 'not-run': 'not run' } as const;

// Which stages would run again; refreshed after every job and every change of the spec or the settings.
function Status({ demo, busy }: { demo: string; busy: boolean }) {
  const version = useApp((s) => s.previewVersion);
  const specHash = useApp((s) => s.detail?.fileHash);
  const configVersion = useApp((s) => s.configVersion);
  const [stages, setStages] = useState<StageStatus[] | null>(null);
  useEffect(() => {
    api.status(demo).then((r) => setStages(r.stages), showError);
  }, [demo, version, specHash, configVersion]);
  if (stages === null) return null;
  return (
    <section class="card">
      <h3>Pipeline</h3>
      <table class="status">
        <tbody>
          {stages.map((s) => (
            <tr key={s.stage} class={s.state}>
              <td>{s.stage}</td>
              <td>{STATE_LABEL[s.state]}</td>
              <td class="muted">{s.reason}</td>
              <td>
                {s.state !== 'done' && (
                  <button type="button" class="small" disabled={busy} onClick={() => void startJob('run', { demo, to: s.stage })}>
                    Run up to {s.stage}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Preview({ demo }: { demo: string }) {
  const version = useApp((s) => s.previewVersion);
  const [preview, setPreview] = useState<PreviewData | null | undefined>(undefined);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    api.preview(demo).then((p) => setPreview(p.preview), showError);
  }, [demo, version]);

  if (preview === undefined) return <p class="muted">Loading…</p>;
  if (preview === null) return <p class="muted">Nothing to preview yet: run the demo once.</p>;
  const seek = (ms: number): void => {
    const v = video.current;
    if (v === null) return;
    v.currentTime = (ms + preview.syncOffsetMs) / 1000;
    void v.play();
  };
  return (
    <div class="preview">
      {preview.video !== null ? (
        <video ref={video} controls src={`${api.fileUrl(demo, preview.video)}?v=${version}`} />
      ) : (
        <p class="muted">No rendered video yet.</p>
      )}
      <h3>Warnings</h3>
      {preview.issues.length === 0 ? (
        <p class="muted">No lint warnings.</p>
      ) : (
        <ul class="warnings">
          {preview.issues.map((i) => (
            <li>
              [{i.code}] {i.scene}: {i.message}
            </li>
          ))}
        </ul>
      )}
      <h3>Scenes</h3>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Scene</th>
            <th>Narration</th>
            <th>Caption</th>
            <th>Audio</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {preview.narration.scenes.map((s) => {
            const audio = preview.durations?.scenes[s.id];
            const time = preview.timeline?.scenes.find((t) => t.id === s.id);
            return (
              <tr>
                <td>{s.order + 1}</td>
                <td>{s.id}</td>
                <td>{s.narration ?? <span class="muted">(silent)</span>}</td>
                <td>{s.narration === null ? '' : (s.caption ?? s.narration)}</td>
                <td>{audio !== undefined ? <audio controls preload="none" src={`${api.fileUrl(demo, audio.file)}?v=${version}`} /> : '-'}</td>
                <td>
                  {time === undefined ? (
                    '-'
                  ) : (
                    <button type="button" class="link" disabled={preview.video === null} onClick={() => seek(time.startMs)}>
                      ▶ {(time.startMs / 1000).toFixed(1)} s
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RunTab() {
  const detail = useApp((s) => s.detail);
  const busy = useApp((s) => s.current !== null);
  const [draft, setDraft] = useState(true);
  const [mock, setMock] = useState(false);
  const [force, setForce] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const [headed, setHeaded] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  if (detail === null) return <p class="muted">Loading…</p>;
  const demo = detail.name;
  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label class="check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.currentTarget.checked)} /> {label}
    </label>
  );
  return (
    <div class="run">
      <section class="card">
        <div class="row wrap">
          {check('quick draft', draft, setDraft)}
          {check('mock voice (no TTS server)', mock, setMock)}
          {check('narrate first', narrate, setNarrate)}
          {check('show the browser', headed, setHeaded)}
          {check('re-run every stage', force, setForce)}
          <label>
            From
            <select value={from} onChange={(e) => setFrom(e.currentTarget.value)}>
              <option value="">first changed stage</option>
              {STAGES.map((s) => (
                <option value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            To
            <select value={to} onChange={(e) => setTo(e.currentTarget.value)}>
              <option value="">render</option>
              {STAGES.map((s) => (
                <option value={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <div class="row">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void startJob('run', {
                demo,
                draft: draft || undefined,
                mock: mock || undefined,
                force: force || undefined,
                narrate: narrate || undefined,
                headed: headed || undefined,
                from: from === '' ? undefined : from,
                to: to === '' ? undefined : to,
              })
            }
          >
            Run
          </button>
          <button type="button" disabled={busy} onClick={() => void startJob('lint', { demo })}>
            Lint
          </button>
        </div>
      </section>
      <Status demo={demo} busy={busy} />
      <Preview demo={demo} />
    </div>
  );
}
```

**Change 2:** `ui/src/styles.css`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```
:root {
  --bg: #f7f7f8;
  --panel: #ffffff;
  --line: #d9d9de;
  --text: #1d1d22;
  --muted: #6b6b75;
  --accent: #2f5fd0;
  --danger: #b3261e;
  --ok: #1e7b34;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 14px;
  color: var(--text);
  background: var(--bg);
}
* { box-sizing: border-box; }
body { margin: 0; }
.app {
  display: grid;
  grid-template-columns: 240px 1fr auto;
  grid-template-rows: auto 1fr auto;
  grid-template-areas: 'top top top' 'side main chat' 'log log log';
  height: 100vh;
}
.topbar { grid-area: top; display: flex; gap: 16px; align-items: center; padding: 8px 16px; border-bottom: 1px solid var(--line); background: var(--panel); }
.sidebar { grid-area: side; overflow: auto; padding: 12px; border-right: 1px solid var(--line); background: var(--panel); }
.main { grid-area: main; overflow: auto; display: flex; flex-direction: column; min-width: 0; }
.main.empty { padding: 24px; }
.chat { grid-area: chat; border-left: 1px solid var(--line); background: var(--panel); padding: 8px; width: 90px; min-height: 0; }
.chat.open { width: 380px; display: flex; flex-direction: column; gap: 6px; }
.chat-head { display: flex; justify-content: space-between; align-items: center; }
.chat-options { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12px; }
.chat-options label { display: flex; align-items: center; gap: 4px; margin: 0; white-space: nowrap; }
.chat-options input[type='checkbox'] { width: auto; margin: 0; }
.chat-list { flex: 1; overflow: auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 4px 2px; }
.chat-msg { padding: 6px 10px; border-radius: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.chat-msg.user { align-self: flex-end; max-width: 90%; background: #e8eefc; }
.chat-msg.assistant { background: var(--bg); border: 1px solid var(--line); }
.chat-call { font-size: 12px; margin-top: 4px; color: var(--ok); }
.chat-call.failed { color: var(--danger); }
.chat-call pre, .chat-reasoning pre, .chat-working pre { white-space: pre-wrap; font-size: 11px; margin: 4px 0 0; padding: 6px; background: #16161a; color: #e6e6ea; border-radius: 4px; max-height: 160px; overflow: auto; }
.chat-reasoning { font-size: 12px; color: var(--muted); }
.chat-approval { border: 1px solid var(--accent); border-radius: 8px; padding: 8px 10px; background: #f3f6fd; }
.chat-pending { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 6px; }
.chat-pending .row { margin: 0; }
.chat-error { color: var(--danger); background: #fdecea; padding: 6px 10px; border-radius: 6px; }
.chat-input { display: flex; gap: 6px; align-items: flex-end; }
.chat-input textarea { resize: vertical; }
.joblog { grid-area: log; border-top: 1px solid var(--line); background: var(--panel); }
.joblog-head { white-space: nowrap; display: flex; gap: 12px; align-items: center; padding: 6px 12px; }
.joblog-body { padding: 0 12px 8px; }
.joblog-body pre { height: 220px; overflow: auto; margin: 0; padding: 8px; background: #16161a; color: #e6e6ea; font-size: 12px; white-space: pre-wrap; }
.running { display: flex; gap: 8px; align-items: center; color: var(--accent); }
h2 { font-size: 15px; margin: 0; }
h3 { font-size: 14px; margin: 0 0 8px; }
button { white-space: nowrap; font: inherit; padding: 5px 12px; border: 1px solid var(--accent); background: var(--accent); color: #fff; border-radius: 4px; cursor: pointer; }
button:disabled { opacity: 0.45; cursor: default; }
button.link { background: none; border: none; color: var(--accent); padding: 2px 4px; }
button.danger { background: var(--panel); color: var(--danger); border-color: var(--danger); }
button.small { padding: 2px 8px; font-size: 12px; }
input, select, textarea { font: inherit; padding: 5px 8px; border: 1px solid var(--line); border-radius: 4px; background: #fff; width: 100%; }
textarea.code, .code { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 12px; }
label { display: block; margin-bottom: 8px; }
label > input, label > select, label > textarea { display: block; margin-top: 3px; }
label.check { flex-direction: row; align-items: center; gap: 6px; margin: 0; white-space: nowrap; }
label.check input { width: auto; }
fieldset { border: 1px solid var(--line); border-radius: 4px; }
.row { display: flex; gap: 8px; align-items: center; margin: 8px 0; }
.row label { display: flex; align-items: center; gap: 6px; margin: 0; white-space: nowrap; }
.row label > input, .row label > select, .row select { margin-top: 0; width: auto; }
.row.wrap { flex-wrap: wrap; }
.row .grow { flex: 1; min-width: 160px; width: auto; }
.short { width: 90px; }
.spacer { flex: 1; }
.muted { color: var(--muted); }
.error-text { color: var(--danger); }
.badge { font-size: 11px; color: var(--ok); margin-left: 6px; }
.notice { display: flex; gap: 12px; align-items: center; padding: 4px 10px; border-radius: 4px; flex: 1; }
.notice.error { background: #fdecea; color: var(--danger); }
.notice.info { background: #e8f3ea; color: var(--ok); }
.sidebar-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.demo-list, .scene-list { list-style: none; margin: 0; padding: 0; }
.scene-list { padding-left: 14px; margin-bottom: 6px; }
.scene-list a { color: var(--text); text-decoration: none; font-size: 13px; }
.scene-list a.muted { color: var(--muted); }
button.demo { width: 100%; text-align: left; background: none; color: var(--text); border: none; padding: 5px 6px; }
button.demo.active { background: #e7edfb; font-weight: 600; }
.new-demo { padding: 8px; border: 1px solid var(--line); border-radius: 4px; margin-bottom: 8px; }
.settings-link { margin-top: 12px; }
.tabs { display: flex; gap: 2px; padding: 8px 16px 0; border-bottom: 1px solid var(--line); background: var(--panel); position: sticky; top: 0; z-index: 1; }
.tab { background: none; color: var(--muted); border: none; border-bottom: 2px solid transparent; border-radius: 0; }
.tab.active { color: var(--text); border-bottom-color: var(--accent); }
.tab-body { padding: 16px; }
.card, .scene { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 12px; margin-bottom: 12px; }
.scene-head { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
.scene-id { font-weight: 600; max-width: 320px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0 12px; }
.step { font-family: ui-monospace, Menlo, monospace; font-size: 12px; padding: 2px 12px; color: #44444c; }
.spec textarea.code { height: calc(100vh - 330px); min-height: 240px; }
.settings .sticky { position: sticky; top: 42px; background: var(--bg); z-index: 1; padding: 4px 0; }
.settings details { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 8px 12px; margin-bottom: 8px; }
.settings summary { font-weight: 600; cursor: pointer; }
.setting { margin: 10px 0; }
.setting label { display: flex; gap: 8px; align-items: center; margin: 0 0 3px; }
.setting.set code { color: var(--accent); font-weight: 600; }
.setting p { margin: 3px 0 0; font-size: 12px; }
.preview video { width: 100%; max-width: 900px; background: #000; }
.preview table { border-collapse: collapse; width: 100%; background: var(--panel); }
.preview td, .preview th { border: 1px solid var(--line); padding: 6px; vertical-align: top; text-align: left; }
.warnings { color: #a04000; }
.status td { padding: 3px 10px 3px 0; }
.status tr.done td:nth-child(2) { color: var(--ok); }
.status tr.stale td:nth-child(2), .status tr.not-run td:nth-child(2) { color: var(--danger); }
.scene-actions { border-top: 1px dashed var(--line); margin-top: 8px; padding-top: 4px; }
.scene-actions audio { height: 30px; }
```

**Verify:** `(cd ui && npx tsc --noEmit)` prints nothing. `npm run ui:build` ends with a line that starts with `✓ built in`. `npx vitest run tests/ui-browser.test.ts` ends with `Tests  10 passed (10)`.

---

## Prompt 3: chat tools as agreed: audio asks first and stops after synthesize

**Context:** `regenerate_audio` is an approval tool and runs `run --to synthesize` (with `--redo-audio <scene>` when a scene is named). `set_voice default` clears the scene voice, or removes `tts.voice` from the demo config. The system prompt carries the demo voice and a `Pipeline: ...` line. The tool-check cases and the tests follow.
**Target Files:** `src/ui/chat-runner.ts`, `src/stages/tool-check.ts`, `tests/ui-chat.test.ts`, `tests/ai-tool-check.test.ts`

**Change 1:** `src/ui/chat-runner.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import * as fs from 'node:fs';
import { z } from 'zod';
import type { ChatToolRunner, PendingCall } from '../ai/chat';
import { outlineSource } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { demoConfigFile, loadConfig, readConfigFile, writeConfigFile } from '../config-loader';
import { STAGE_NAMES } from '../pipeline/orchestrator';
import { specFile } from '../project';
import type { Config } from '../schemas/index';
import { formatStatus, statusStage } from '../stages/status';
import { jobRequest, sceneArgv } from './commands';
import { BusyError, runCli, type CliOptions, type JobInfo, type JobRunner } from './jobs';

// The chat tools on the server: reads in process, scene edits through `pdg scene`,
// and the slow tools (narrate, author, run) as jobs, so they show in the Run tab and can be cancelled.

export const APPROVAL_TOOLS = new Set(['reauthor_scene', 'add_scene', 'run_demo', 'regenerate_audio']);

export interface ChatRunnerOptions {
  root: string;
  cli: CliOptions;
  runner: JobRunner;
  demo: string;
  headed: boolean;
}

const Scene = z.string().min(1);
const Text = z.string().trim().min(1);
const Stage = z.enum(STAGE_NAMES);
const ARGS: Record<string, z.ZodType> = {
  list_scenes: z.object({}),
  show_scene: z.object({ scene: Scene }),
  set_narration: z.object({ scene: Scene, narration: Text }),
  rewrite_narration: z.object({ scene: Scene, instruction: Text }),
  set_caption: z.object({ scene: Scene, caption: Text }),
  write_caption: z.object({ scene: Scene, instruction: Text }),
  set_pause: z.object({ scene: Scene, padMs: z.coerce.number().int().min(0) }),
  reauthor_scene: z.object({ scene: Scene, goal: Text }),
  add_scene: z.object({ goal: Text, after: Scene.optional() }),
  remove_scene: z.object({ scene: Scene }),
  run_demo: z.object({ draft: z.boolean(), from: Stage.optional(), to: Stage.optional() }),
  pipeline_status: z.object({}),
  set_voice: z.object({ voice: Text, scene: Scene.optional() }),
  regenerate_audio: z.object({ scene: Scene.optional() }),
};

const TAIL_LINES = 20;

export function parseToolArguments(call: PendingCall): Record<string, any> {
  const schema = ARGS[call.name];
  if (schema === undefined) throw new Error(`unknown tool "${call.name}"; use one of: ${Object.keys(ARGS).join(', ')}`);
  let raw: unknown;
  try {
    raw = call.arguments.trim() === '' ? {} : JSON.parse(call.arguments);
  } catch {
    throw new Error(`the arguments of ${call.name} are not JSON: ${call.arguments.slice(0, 200)}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${call.name}: ${parsed.error.issues.map((i) => `${i.path.map(String).join('.') || '(arguments)'}: ${i.message}`).join('; ')}`);
  }
  return parsed.data as Record<string, any>;
}

export function describeScene(s: SceneEntry): string {
  if (s.fields === null) return `- ${s.id}: (written as code, change it in the spec: ${s.reason ?? 'not a plain marker'})`;
  const f = s.fields;
  const parts = [f.narration === null ? '(silent)' : JSON.stringify(f.narration)];
  if (f.caption !== undefined) parts.push(`caption ${JSON.stringify(f.caption)}`);
  if (f.tts !== undefined) parts.push(`spoken as ${JSON.stringify(f.tts)}`);
  if (f.voice !== undefined) parts.push(`voice ${f.voice}`);
  if (f.padMs !== undefined) parts.push(`pause ${f.padMs} ms`);
  if (f.offsetMs !== undefined) parts.push(`starts ${f.offsetMs} ms late`);
  if (f.ai !== undefined) parts.push(`ai hint ${JSON.stringify(f.ai)}`);
  return `- ${s.id}: ${parts.join(', ')}`;
}

function readScenes(root: string, demo: string): { source: string; file: string; scenes: SceneEntry[] } {
  const file = specFile(demo, root);
  const source = fs.readFileSync(file, 'utf8');
  return { source, file, scenes: sceneListOf(source, file) };
}

export function chatSystemPrompt(root: string, demo: string, config: Config): string {
  const lines = [`You help the user improve the narrated product demo video "${demo}", scene by scene.`];
  if (config.ai.title) lines.push(`Product: ${config.ai.title}`);
  if (config.ai.description) lines.push(`About: ${config.ai.description}`);
  lines.push(
    'Use the tools to look at the demo and to change it. Use the scene ids exactly as listed.',
    'reauthor_scene, add_scene, run_demo and regenerate_audio take minutes; the user approves them before they run.',
    'After a change, tell the user in one or two sentences what changed and which stages are now out of date. Do not run the pipeline unless the user asks for it. When a request is unclear, ask instead of guessing.',
    `The voice of the demo is ${config.tts.voice}; a scene can have its own voice.`,
  );
  let scenes: string[];
  try {
    const list = readScenes(root, demo).scenes;
    scenes = list.length === 0 ? ['(no scenes yet)'] : list.map(describeScene);
  } catch (e) {
    scenes = [`(the spec cannot be read: ${(e as Error).message})`];
  }
  lines.push('The demo has these scenes, in order:', ...scenes);
  try {
    const stages = statusStage(demo, { root, config });
    lines.push(`Pipeline: ${stages.map((s) => `${s.stage} ${s.state === 'done' ? 'up to date' : s.state === 'stale' ? 'out of date' : 'not run'}`).join(', ')}.`);
  } catch {
    // no status line when the build files cannot be read
  }
  return lines.join('\n');
}

export function createChatTools(opts: ChatRunnerOptions): ChatToolRunner {
  let current: string | null = null;

  const sceneOf = (id: string): SceneEntry => {
    const { scenes } = readScenes(opts.root, opts.demo);
    const scene = scenes.find((s) => s.id === id);
    if (scene === undefined) throw new Error(`scene "${id}" not found (scenes: ${scenes.map((s) => s.id).join(', ') || 'none'})`);
    return scene;
  };

  const edit = async (scene: string, change: Record<string, unknown>): Promise<string> => {
    sceneOf(scene);
    const outcome = await runCli(opts.cli, sceneArgv(opts.demo, scene, change));
    if (!outcome.ok) throw new Error(outcome.error ?? outcome.lines.join('\n'));
    const after = change.remove === true ? null : sceneOf(scene);
    return after === null ? `Done. The marker of scene "${scene}" was removed.` : `Done. The scene now:\n${describeScene(after)}`;
  };

  const job = (command: string, options: Record<string, unknown>, log: (line: string) => void): Promise<string> => {
    const request = jobRequest(command, { demo: opts.demo, ...options });
    let info: JobInfo;
    try {
      info = opts.runner.start(request.command, request.demo, request.argv);
    } catch (e) {
      if (e instanceof BusyError) throw new Error(`${e.message}; wait for it or cancel it in the Run tab`);
      throw e;
    }
    current = info.id;
    return new Promise((resolve, reject) => {
      const onLine = (id: string, line: string): void => {
        if (id === info.id) log(line);
      };
      const onEnd = (ended: JobInfo): void => {
        if (ended.id !== info.id) return;
        opts.runner.off('line', onLine);
        opts.runner.off('end', onEnd);
        current = null;
        const tail = opts.runner.lines(info.id).slice(-TAIL_LINES).join('\n');
        if (ended.state === 'done') resolve(`Done (pdg ${request.argv.join(' ')}). Last output:\n${tail}`);
        else reject(new Error(`pdg ${command} ${ended.state}${ended.error !== null ? `: ${ended.error}` : ''}\nLast output:\n${tail}`));
      };
      opts.runner.on('line', onLine);
      opts.runner.on('end', onEnd);
    });
  };

  return {
    needsApproval: (name: string): boolean => APPROVAL_TOOLS.has(name),
    cancel: (): void => {
      if (current !== null) opts.runner.cancel(current);
    },
    run: async (call: PendingCall, log: (line: string) => void): Promise<string> => {
      const a = parseToolArguments(call);
      switch (call.name) {
        case 'list_scenes': {
          const { scenes } = readScenes(opts.root, opts.demo);
          return scenes.length === 0 ? 'The demo has no scenes yet.' : scenes.map(describeScene).join('\n');
        }
        case 'show_scene': {
          const scene = sceneOf(a.scene);
          const { source, file } = readScenes(opts.root, opts.demo);
          const items = outlineSource(source, file).items;
          const start = items.findIndex((item) => item.markerId === a.scene);
          const steps: string[] = [];
          for (let i = start + 1; i < items.length && items[i].kind !== 'marker' && !/^await demo\.end\(/.test(items[i].text); i++) {
            steps.push(`  ${steps.length + 1}. ${items[i].summary}`);
          }
          return [describeScene(scene), 'Recorded steps:', ...(steps.length === 0 ? ['  (none)'] : steps)].join('\n');
        }
        case 'set_narration':
          return edit(a.scene, { narration: a.narration });
        case 'set_caption':
          return edit(a.scene, { caption: a.caption });
        case 'set_pause':
          return edit(a.scene, { padMs: a.padMs });
        case 'remove_scene':
          return edit(a.scene, { remove: true });
        case 'rewrite_narration':
          sceneOf(a.scene);
          return job('narrate', { regenerate: [a.scene], instruction: a.instruction }, log);
        case 'write_caption':
          sceneOf(a.scene);
          return job('narrate', { regenerate: [a.scene], instruction: a.instruction, caption: true }, log);
        case 'reauthor_scene':
          sceneOf(a.scene);
          return job('author', { goals: [a.goal], placement: { kind: 'replace', scene: a.scene }, headed: opts.headed }, log);
        case 'add_scene':
          if (a.after !== undefined) sceneOf(a.after);
          return job(
            'author',
            { goals: [a.goal], placement: a.after === undefined ? { kind: 'append' } : { kind: 'after', scene: a.after }, headed: opts.headed },
            log,
          );
        case 'run_demo':
          return job('run', { draft: a.draft, from: a.from, to: a.to, headed: opts.headed }, log);
        case 'pipeline_status':
          return formatStatus(opts.demo, statusStage(opts.demo, { root: opts.root }));
        case 'set_voice': {
          if (a.scene !== undefined) {
            return edit(a.scene, a.voice === 'default' ? { clear: ['voice'] } : { voice: a.voice });
          }
          const file = demoConfigFile(opts.demo, opts.root);
          const settings = readConfigFile(file);
          const tts = typeof settings.tts === 'object' && settings.tts !== null ? (settings.tts as Record<string, unknown>) : {};
          const { voice: _old, ...rest } = tts;
          const nextTts = a.voice === 'default' ? rest : { ...rest, voice: a.voice };
          const next: Record<string, unknown> = { ...settings, tts: nextTts };
          if (Object.keys(nextTts).length === 0) delete next.tts;
          writeConfigFile(file, 'demo', next);
          return `Done. The voice of the demo is now ${loadConfig(opts.root, opts.demo).tts.voice} (demos/${opts.demo}/demo.config.json). Scenes with their own voice keep it. The audio is made again by regenerate_audio or run_demo.`;
        }
        case 'regenerate_audio':
          if (a.scene !== undefined) sceneOf(a.scene);
          return job('run', { to: 'synthesize', redoAudio: a.scene === undefined ? undefined : [a.scene] }, log);
        default:
          throw new Error(`unknown tool "${call.name}"`);
      }
    },
  };
}
```

**Change 2:** `src/stages/tool-check.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CHAT_TOOLS } from '../ai/chat-tools';
import { OpenAiChatClient, type ChatMessage, type LlmClient, type ToolCall } from '../ai/llm';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';
import type { LlmRole } from './llm-check';

export type Thinking = 'config' | 'on' | 'off';

type Check = (value: unknown) => boolean;

export interface ToolCase {
  id: string;
  request: string;
  tool: string;
  checks: Record<string, Check>;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.toLowerCase() : '');
const is = (expected: unknown): Check => (value) => value === expected;
const has = (...words: string[]): Check => (value) => words.some((w) => text(value).includes(w));

export const TOOL_CHECK_SCENES = [
  { id: 'intro', narration: 'Welcome to GSC Insight, a tool that turns Search Console exports into answers.' },
  { id: 'date-filter', narration: 'First, we pick the date range for September.' },
  { id: 'countries', narration: null },
  { id: 'export', narration: 'Finally, we export the filtered pages as a CSV file.', caption: 'Export as CSV' },
  { id: 'wrap-up', narration: 'That is all it takes.' },
];

export const TOOL_CASES: ToolCase[] = [
  { id: 'rewrite', request: 'Make the intro narration shorter and friendlier.', tool: 'rewrite_narration', checks: { scene: is('intro'), instruction: has('short') } },
  { id: 'caption', request: "Change the caption of the date filter scene to 'Filter by date'.", tool: 'set_caption', checks: { scene: is('date-filter'), caption: is('Filter by date') } },
  { id: 'reauthor', request: 'Redo the date filter scene, it has to end with September 1 to September 30 selected.', tool: 'reauthor_scene', checks: { scene: is('date-filter'), goal: has('30') } },
  { id: 'dictate', request: 'Set the narration of the countries scene to: Now we search for a country.', tool: 'set_narration', checks: { scene: is('countries'), narration: is('Now we search for a country.') } },
  { id: 'draft', request: 'Render a quick draft so I can watch it.', tool: 'run_demo', checks: { draft: is(true) } },
  { id: 'pause', request: 'Pause about two seconds after the intro.', tool: 'set_pause', checks: { scene: is('intro'), padMs: is(2000) } },
  { id: 'write-caption', request: 'Write a shorter caption for the export scene, but keep the audio as it is.', tool: 'write_caption', checks: { scene: is('export'), instruction: has('short') } },
  { id: 'add', request: 'Add a scene after countries that opens the export menu.', tool: 'add_scene', checks: { after: is('countries'), goal: has('export') } },
  { id: 'look', request: 'What does the export scene say right now?', tool: 'show_scene', checks: { scene: is('export') } },
  { id: 'remove', request: 'Remove the wrap-up scene.', tool: 'remove_scene', checks: { scene: is('wrap-up') } },
  { id: 'status', request: 'Which parts of the video are out of date right now?', tool: 'pipeline_status', checks: {} },
  { id: 'voice-scene', request: 'Use the voice bf_emma for the intro scene only.', tool: 'set_voice', checks: { scene: is('intro'), voice: is('bf_emma') } },
  { id: 'voice-all', request: 'Switch the whole demo to the voice am_adam.', tool: 'set_voice', checks: { voice: is('am_adam'), scene: is(undefined) } },
  { id: 'audio', request: "Make the audio of the export scene again, but don't render the video yet.", tool: 'regenerate_audio', checks: { scene: is('export') } },
];

export function toolCheckSystemPrompt(): string {
  const scenes = TOOL_CHECK_SCENES.map(
    (s) => `- ${s.id}: ${s.narration === null ? '(silent)' : JSON.stringify(s.narration)}${s.caption !== undefined ? `, caption ${JSON.stringify(s.caption)}` : ''}`,
  );
  return [
    'You help the user improve a narrated product demo video, scene by scene.',
    'Act by calling exactly one of the tools. Use the scene ids exactly as listed.',
    'The demo "gsc-demo" has these scenes, in order:',
    ...scenes,
  ].join('\n');
}

export type CaseVerdict = 'pass' | 'wrong-args' | 'wrong-tool' | 'no-tool' | 'text-tool-call' | 'error';

export interface CaseResult {
  id: string;
  run: number;
  verdict: CaseVerdict;
  expectedTool: string;
  calledTool: string | null;
  arguments: unknown;
  failedChecks: string[];
  content: string;
  latencyMs: number;
  completionTokens: number;
  reasoningChars: number;
  error: string | null;
}

export interface ToolCheckResult {
  role: LlmRole;
  baseURL: string;
  model: string;
  thinking: Thinking;
  runs: number;
  passed: number;
  total: number;
  meanLatencyMs: number;
  cases: CaseResult[];
  reportFile: string | null;
}

export function settingsWithThinking(settings: Config['ai']['narration'], thinking: Thinking): Config['ai']['narration'] {
  if (thinking === 'config') return settings;
  const extra = settings.extra as Record<string, unknown>;
  const kwargs = (typeof extra.chat_template_kwargs === 'object' && extra.chat_template_kwargs !== null ? extra.chat_template_kwargs : {}) as Record<string, unknown>;
  return {
    ...settings,
    maxTokens: thinking === 'on' ? Math.max(settings.maxTokens, 8192) : settings.maxTokens,
    timeoutMs: thinking === 'on' ? Math.max(settings.timeoutMs, 600_000) : settings.timeoutMs,
    extra: { ...extra, chat_template_kwargs: { ...kwargs, enable_thinking: thinking === 'on' } },
  };
}

function looksLikeTextToolCall(content: string): boolean {
  return /<tool_call>|"name"\s*:\s*"[a-z_]+"\s*,\s*"(arguments|parameters)"/.test(content);
}

export function judge(c: ToolCase, calls: ToolCall[], content: string): Pick<CaseResult, 'verdict' | 'calledTool' | 'arguments' | 'failedChecks'> {
  const call = calls[0];
  if (call === undefined) {
    return { verdict: looksLikeTextToolCall(content) ? 'text-tool-call' : 'no-tool', calledTool: null, arguments: null, failedChecks: [] };
  }
  let args: unknown;
  try {
    args = JSON.parse(call.arguments === '' ? '{}' : call.arguments);
  } catch {
    return { verdict: 'wrong-args', calledTool: call.name, arguments: call.arguments, failedChecks: ['arguments are not valid JSON'] };
  }
  if (call.name !== c.tool) return { verdict: 'wrong-tool', calledTool: call.name, arguments: args, failedChecks: [] };
  const record = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const failed = Object.entries(c.checks)
    .filter(([key, check]) => !check(record[key]))
    .map(([key]) => `${key} = ${JSON.stringify(record[key])}`);
  return { verdict: failed.length === 0 ? 'pass' : 'wrong-args', calledTool: call.name, arguments: args, failedChecks: failed };
}

export interface ToolCheckOptions {
  root?: string;
  config?: Config;
  role?: LlmRole;
  thinking?: Thinking;
  runs?: number;
  cases?: string[];
  client?: LlmClient;
  log?: (line: string) => void;
  writeReport?: boolean;
}

export async function toolCheck(opts: ToolCheckOptions = {}): Promise<ToolCheckResult> {
  const root = opts.root ?? process.cwd();
  const role = opts.role ?? 'narration';
  const thinking = opts.thinking ?? 'config';
  const runs = opts.runs ?? 1;
  const config = opts.config ?? loadConfig(root);
  const settings = settingsWithThinking(config.ai[role], thinking);
  const client = opts.client ?? new OpenAiChatClient(settings);
  const cases = opts.cases === undefined ? TOOL_CASES : TOOL_CASES.filter((c) => opts.cases!.includes(c.id));
  if (cases.length === 0) throw new Error(`no such case; use ${TOOL_CASES.map((c) => c.id).join(', ')}`);

  const results: CaseResult[] = [];
  for (let run = 1; run <= runs; run++) {
    for (const c of cases) {
      const messages: ChatMessage[] = [
        { role: 'system', content: toolCheckSystemPrompt() },
        { role: 'user', content: c.request },
      ];
      const started = Date.now();
      try {
        const res = await client.chat({ messages, tools: CHAT_TOOLS, toolChoice: 'auto', temperature: 0 });
        const latencyMs = Date.now() - started;
        const verdict = judge(c, res.toolCalls ?? [], res.content);
        results.push({
          id: c.id,
          run,
          ...verdict,
          expectedTool: c.tool,
          content: res.content,
          latencyMs,
          completionTokens: res.completionTokens ?? 0,
          reasoningChars: res.reasoningChars ?? 0,
          error: null,
        });
      } catch (e) {
        results.push({
          id: c.id,
          run,
          verdict: 'error',
          expectedTool: c.tool,
          calledTool: null,
          arguments: null,
          failedChecks: [],
          content: '',
          latencyMs: Date.now() - started,
          completionTokens: 0,
          reasoningChars: 0,
          error: (e as Error).message,
        });
      }
      const last = results[results.length - 1];
      opts.log?.(`${c.id} (run ${run}): ${last.verdict} in ${(last.latencyMs / 1000).toFixed(1)} s`);
    }
  }

  const passed = results.filter((r) => r.verdict === 'pass').length;
  const result: ToolCheckResult = {
    role,
    baseURL: settings.baseURL,
    model: settings.model,
    thinking,
    runs,
    passed,
    total: results.length,
    meanLatencyMs: results.length === 0 ? 0 : Math.round(results.reduce((sum, r) => sum + r.latencyMs, 0) / results.length),
    cases: results,
    reportFile: null,
  };
  if (opts.writeReport !== false) {
    const dir = path.join(root, '.build');
    fs.mkdirSync(dir, { recursive: true });
    result.reportFile = path.join(dir, `tool-check-${role}-${thinking}.json`);
    fs.writeFileSync(result.reportFile, JSON.stringify(result, null, 2) + '\n');
  }
  return result;
}

const HINTS: Partial<Record<CaseVerdict, string>> = {
  'text-tool-call': 'the model wrote the tool call as text: start llama-server with --jinja (and a chat template that supports tools)',
  'no-tool': 'the model answered without calling a tool',
  error: 'the request failed; see the error',
};

export function formatToolCheck(r: ToolCheckResult): string {
  const lines = [
    `tool check (${r.role}, thinking ${r.thinking})`,
    `  server:   ${r.baseURL}  model ${r.model}`,
    `  passed:   ${r.passed} of ${r.total} (${r.runs} run${r.runs > 1 ? 's' : ''} of ${r.total / r.runs} requests)`,
    `  latency:  ${(r.meanLatencyMs / 1000).toFixed(1)} s on average`,
  ];
  const failures = r.cases.filter((c) => c.verdict !== 'pass');
  if (failures.length > 0) lines.push('  failures:');
  for (const f of failures) {
    const what =
      f.verdict === 'wrong-tool'
        ? `called ${f.calledTool} instead of ${f.expectedTool}`
        : f.verdict === 'wrong-args'
          ? `${f.calledTool}: ${f.failedChecks.join(', ')}`
          : f.verdict === 'error'
            ? (f.error ?? '')
            : `${HINTS[f.verdict]}${f.content !== '' ? `: ${JSON.stringify(f.content.slice(0, 120))}` : ''}`;
    lines.push(`    ${f.id} (run ${f.run}): ${f.verdict}: ${what}`);
  }
  const hints = [...new Set(failures.map((f) => f.verdict))].filter((v) => v === 'text-tool-call');
  for (const v of hints) lines.push(`  hint: ${HINTS[v]}`);
  if (r.reportFile !== null) lines.push(`  report:   ${r.reportFile}`);
  return lines.join('\n');
}
```

**Change 3:** `tests/ui-chat.test.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveConfig } from '../src/schemas/index';
import { chatSystemPrompt, createChatTools, parseToolArguments } from '../src/ui/chat-runner';
import { JobRunner } from '../src/ui/jobs';
import { createUiServer, type UiServer } from '../src/ui/server';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.', { padMs: 400 });",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await page.getByRole('link', { name: 'Pages' }).click();",
  "  await demo.scene('details', null, { ai: 'show the details' });",
  '  await demo.end();',
  '});',
  '',
].join('\n');

type Answer = { content?: string; calls?: { id: string; name: string; args: unknown }[] };

let root: string;
let ui: UiServer;
let port: number;
let llama: http.Server;
const answers: Answer[] = [];
const bodies: any[] = [];

function post(url: string, body: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port, path: url, method: 'POST', headers: { 'content-type': 'application/json' } },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

function eventsOf(text: string): { event: string; data: any }[] {
  return text
    .split('\n\n')
    .filter((block) => block.startsWith('event: '))
    .map((block) => {
      const [first, second] = block.split('\n');
      return { event: first.slice('event: '.length), data: JSON.parse(second.slice('data: '.length)) };
    });
}

beforeAll(async () => {
  llama = http.createServer((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      bodies.push(JSON.parse(text));
      const a = answers.shift() ?? { content: 'no more answers' };
      const tool_calls = (a.calls ?? []).map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: a.content ?? null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((resolve) => llama.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(llama.address() as AddressInfo).port}/v1`;

  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-chat-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
  fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { title: 'Shop', narration: { baseURL: url } } }));
  ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: path.join(root, 'no-ui'), watch: false });
  port = await ui.listen(0);
});

afterAll(async () => {
  await ui.close();
  await new Promise<void>((resolve) => llama.close(() => resolve()));
});

describe('chat tools on the server', () => {
  const tools = () =>
    createChatTools({ root, cli: { root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js') }, runner: new JobRunner({ root, cliPath: 'unused' }), demo: 'demo-a', headed: false });

  it('lists the scenes in the system prompt and shows the steps of a scene', async () => {
    const system = chatSystemPrompt(root, 'demo-a', resolveConfig({ ai: { title: 'Shop' } }));
    expect(system).toContain('Product: Shop');
    expect(system).toContain('- intro: "Open the app.", pause 400 ms');
    expect(system).toContain('- details: (silent), ai hint "show the details"');
    const shown = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"intro"}' }, () => undefined);
    expect(shown.split('\n').slice(1)).toEqual(['Recorded steps:', '  1. click button "Go"', '  2. click link "Pages"']);
    const last = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"details"}' }, () => undefined);
    expect(last.split('\n').slice(1)).toEqual(['Recorded steps:', '  (none)']);
    await expect(tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"nope"}' }, () => undefined)).rejects.toThrow(
      'scene "nope" not found (scenes: intro, details)',
    );
  });

  it('sets a voice for one scene or for the demo, and shows the pipeline status', async () => {
    const run = (name: string, args: unknown) => tools().run({ id: 'c', name, arguments: JSON.stringify(args) }, () => undefined);
    expect(await run('set_voice', { scene: 'intro', voice: 'bf_emma' })).toContain('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    expect(await run('set_voice', { voice: 'am_adam' })).toContain('The voice of the demo is now am_adam');
    const configFile = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).tts).toEqual({ voice: 'am_adam' });
    await run('set_voice', { voice: 'default' });
    expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).tts).toBeUndefined();
    await run('set_voice', { scene: 'intro', voice: 'default' });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).not.toContain('voice:');
    expect((await run('pipeline_status', {})).split('\n')[0]).toBe('collect    not run  never run');
    expect(chatSystemPrompt(root, 'demo-a', resolveConfig({}))).toContain('Pipeline: collect not run, synthesize not run');
  });

  it('checks the arguments of a call', () => {
    expect(parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro","padMs":"800"}' })).toEqual({ scene: 'intro', padMs: 800 });
    expect(() => parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro"}' })).toThrow('set_pause: padMs:');
    expect(() => parseToolArguments({ id: 'c', name: 'fly', arguments: '{}' })).toThrow('unknown tool "fly"');
    expect(parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{"draft":false,"to":"synthesize"}' })).toEqual({ draft: false, to: 'synthesize' });
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{"draft":false,"to":"voice"}' })).toThrow('run_demo: to:');
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{draft' })).toThrow('are not JSON');
  });
});

describe('POST /api/chat', () => {
  it('edits a scene through a tool call and streams the new messages', async () => {
    answers.push({ calls: [{ id: 'c1', name: 'set_caption', args: { scene: 'intro', caption: 'Welcome' } }] }, { content: 'The caption of intro is now "Welcome".' });
    const res = await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'user', content: 'caption for intro: Welcome' }] });
    expect(res.status).toBe(200);
    const events = eventsOf(res.text);
    expect(events.map((e) => e.event)).toEqual(['message', 'tool', 'message', 'message', 'end']);
    expect(events[2].data.message.content).toContain('caption "Welcome"');
    expect(events[4].data).toEqual({ state: 'done', pending: [], error: null });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("{ caption: 'Welcome', padMs: 400 }");
    expect(bodies[bodies.length - 1].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(bodies[0].messages[0].content).toContain('You help the user improve the narrated product demo video "demo-a"');
  });

  it('asks before a long action and declines it when the user says no', async () => {
    answers.push({ content: 'Rendering a draft.', calls: [{ id: 'r1', name: 'run_demo', args: { draft: true } }] });
    const first = eventsOf((await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'user', content: 'draft please' }] })).text);
    const end = first[first.length - 1];
    expect(end.data).toEqual({ state: 'needs-approval', pending: [{ id: 'r1', name: 'run_demo', arguments: '{"draft":true}' }], error: null });
    const history = [{ role: 'user', content: 'draft please' }, first[0].data.message];

    const undecided = await post('/api/chat', { demo: 'demo-a', messages: history });
    expect(undecided.status).toBe(400);
    expect(JSON.parse(undecided.text).error).toContain('decide on the waiting actions first: run_demo (r1)');

    answers.push({ content: 'OK, no draft.' });
    const declined = eventsOf((await post('/api/chat', { demo: 'demo-a', messages: history, decisions: { r1: false } })).text);
    expect(declined.map((e) => e.event)).toEqual(['message', 'message', 'end']);
    expect(declined[0].data.message.content).toBe('Not run: the user declined this action.');
    expect(ui.runner.list()).toEqual([]);
  });

  it('refuses a bad body and says when there is nothing to cancel', async () => {
    const bad = await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'system', content: 'x' }] });
    expect(bad.status).toBe(400);
    expect((await post('/api/chat', { demo: 'nope', messages: [{ role: 'user', content: 'x' }] })).status).toBe(404);
    expect(JSON.parse((await post('/api/chat/cancel', {})).text)).toEqual({ cancelled: false });
  });
});
```

**Change 4:** `tests/ai-tool-check.test.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { CHAT_TOOLS } from '../src/ai/chat-tools';
import { OpenAiChatClient, type ChatRequest, type ChatResponse, type LlmClient } from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';
import { TOOL_CASES, formatToolCheck, judge, settingsWithThinking, toolCheck } from '../src/stages/tool-check';

const GOOD: Record<string, { name: string; args: Record<string, unknown> }> = {
  rewrite: { name: 'rewrite_narration', args: { scene: 'intro', instruction: 'shorter and friendlier' } },
  caption: { name: 'set_caption', args: { scene: 'date-filter', caption: 'Filter by date' } },
  reauthor: { name: 'reauthor_scene', args: { scene: 'date-filter', goal: 'select September 1 to September 30' } },
  dictate: { name: 'set_narration', args: { scene: 'countries', narration: 'Now we search for a country.' } },
  draft: { name: 'run_demo', args: { draft: true } },
  pause: { name: 'set_pause', args: { scene: 'intro', padMs: 2000 } },
  'write-caption': { name: 'write_caption', args: { scene: 'export', instruction: 'a shorter caption' } },
  add: { name: 'add_scene', args: { goal: 'open the export menu', after: 'countries' } },
  look: { name: 'show_scene', args: { scene: 'export' } },
  remove: { name: 'remove_scene', args: { scene: 'wrap-up' } },
  status: { name: 'pipeline_status', args: {} },
  'voice-scene': { name: 'set_voice', args: { scene: 'intro', voice: 'bf_emma' } },
  'voice-all': { name: 'set_voice', args: { voice: 'am_adam' } },
  audio: { name: 'regenerate_audio', args: { scene: 'export' } },
};

function caseOf(req: { messages: { content: unknown }[] }): string {
  const request = String(req.messages[req.messages.length - 1].content);
  return TOOL_CASES.find((c) => c.request === request)!.id;
}

class ScriptedClient implements LlmClient {
  readonly requests: ChatRequest[] = [];
  constructor(private readonly answer: (id: string) => ChatResponse) {}
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return this.answer(caseOf(req));
  }
}

const call = (name: string, args: unknown) => [{ id: 'c1', name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }];
const caseById = (id: string) => TOOL_CASES.find((c) => c.id === id)!;

describe('judge', () => {
  it('passes the right tool with the right arguments', () => {
    expect(judge(caseById('pause'), call('set_pause', { scene: 'intro', padMs: 2000 }), '').verdict).toBe('pass');
  });

  it('names what went wrong', () => {
    expect(judge(caseById('pause'), call('set_caption', { scene: 'intro' }), '')).toMatchObject({ verdict: 'wrong-tool', calledTool: 'set_caption' });
    expect(judge(caseById('pause'), call('set_pause', { scene: 'intro', padMs: 2 }), '')).toMatchObject({ verdict: 'wrong-args', failedChecks: ['padMs = 2'] });
    expect(judge(caseById('pause'), call('set_pause', '{scene'), '')).toMatchObject({ verdict: 'wrong-args', failedChecks: ['arguments are not valid JSON'] });
    expect(judge(caseById('pause'), [], 'Sure, done.').verdict).toBe('no-tool');
    expect(judge(caseById('pause'), [], '<tool_call>{"name": "set_pause", "arguments": {}}</tool_call>').verdict).toBe('text-tool-call');
  });
});

describe('settingsWithThinking', () => {
  it('switches thinking on or off in chat_template_kwargs and keeps other extras', () => {
    const base = resolveConfig({ ai: { narration: { extra: { top_k: 20, chat_template_kwargs: { foo: 1 } } } } }).ai.narration;
    expect(settingsWithThinking(base, 'config')).toBe(base);
    const off = settingsWithThinking(base, 'off');
    expect(off.extra).toEqual({ top_k: 20, chat_template_kwargs: { foo: 1, enable_thinking: false } });
    const on = settingsWithThinking(base, 'on');
    expect(on.extra.chat_template_kwargs).toEqual({ foo: 1, enable_thinking: true });
    expect(on.maxTokens).toBe(8192);
    expect(on.timeoutMs).toBe(600000);
  });
});

describe('toolCheck', () => {
  it('sends every request with the chat tools and counts the passes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-tools-'));
    const client = new ScriptedClient((id) =>
      id === 'remove' ? { content: 'I removed it.' } : { content: '', toolCalls: call(GOOD[id].name, GOOD[id].args) },
    );
    const result = await toolCheck({ root, config: resolveConfig({}), client, runs: 2 });
    expect(result.total).toBe(28);
    expect(result.passed).toBe(26);
    expect(client.requests[0].tools).toBe(CHAT_TOOLS);
    expect(client.requests[0].messages[0].content).toContain('- countries: (silent)');
    expect(JSON.parse(fs.readFileSync(result.reportFile!, 'utf8')).passed).toBe(26);
    const text = formatToolCheck(result);
    expect(text).toContain('passed:   26 of 28 (2 runs of 14 requests)');
    expect(text).toContain('remove (run 1): no-tool: the model answered without calling a tool: "I removed it."');
  });

  it('runs only the chosen cases and refuses unknown ones', async () => {
    const client = new ScriptedClient((id) => ({ content: '', toolCalls: call(GOOD[id].name, GOOD[id].args) }));
    const result = await toolCheck({ config: resolveConfig({}), client, cases: ['draft', 'look'], writeReport: false });
    expect(result.cases.map((c) => c.id)).toEqual(['draft', 'look']);
    await expect(toolCheck({ config: resolveConfig({}), client, cases: ['nope'], writeReport: false })).rejects.toThrow(/no such case/);
  });
});

describe('tool calls over HTTP', () => {
  let server: http.Server | null = null;
  afterEach(() => server?.close());

  async function fakeLlama(): Promise<{ url: string; bodies: any[] }> {
    const bodies: any[] = [];
    server = http.createServer((req, res) => {
      let text = '';
      req.on('data', (c) => (text += c));
      req.on('end', () => {
        const body = JSON.parse(text);
        bodies.push(body);
        const good = GOOD[caseOf(body)];
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'tool_calls',
                message: { role: 'assistant', content: null, tool_calls: [{ id: 'x', type: 'function', function: { name: good.name, arguments: JSON.stringify(good.args) } }] },
              },
            ],
            usage: { prompt_tokens: 900, completion_tokens: 30 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`, bodies };
  }

  it('the client sends tools and tool_choice and reads tool_calls', async () => {
    const { url, bodies } = await fakeLlama();
    const client = new OpenAiChatClient(resolveConfig({ ai: { narration: { baseURL: url } } }).ai.narration);
    const res = await client.chat({ messages: [{ role: 'user', content: caseById('draft').request }], tools: CHAT_TOOLS });
    expect(res.toolCalls).toEqual([{ id: 'x', name: 'run_demo', arguments: '{"draft":true}' }]);
    expect(bodies[0].tool_choice).toBe('auto');
    expect(bodies[0].tools[0]).toEqual({ type: 'function', function: CHAT_TOOLS[0] });
  });

  it('pdg llm-check --tools reports 10 of 10 against a server that answers right', async () => {
    const { url, bodies } = await fakeLlama();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-tools-cli-'));
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: url } } }));
    const run = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const child = spawn('node', [path.join(process.cwd(), 'bin', 'pdg.js'), 'llm-check', '--tools', '--thinking', 'off'], { cwd: root });
      let stdout = '';
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.on('close', (status: number | null) => resolve({ status, stdout }));
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('passed:   14 of 14');
    expect(bodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(fs.existsSync(path.join(root, '.build', 'tool-check-narration-off.json'))).toBe(true);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-chat.test.ts tests/ai-tool-check.test.ts` shows no failed test.

---

## Prompt 4: documentation

**Context:** The P2-5 and P2-6 documentation.
**Target Files:** `docs/ui.md`, `README.md`, `docs/runbook.md`, `docs/spec-reference.md`, `docs/workflow.md`

**Change 1:** `docs/ui.md`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
````markdown
# Local web interface: `pdg ui`

```
node bin/pdg.js ui              # http://127.0.0.1:4321/
node bin/pdg.js ui --port 5000
```

The server runs on your machine only. It answers requests for `127.0.0.1`, `localhost` and `[::1]`, refuses requests from other web sites (an `Origin` that is not its own, or `Sec-Fetch-Site: cross-site`) and accepts request bodies only as `application/json`. Ctrl-C stops it and cancels a running job.

Everything the interface changes is a file of the repository (the spec, `pdg.config.json`, `demos/<demo>/demo.config.json`); the CLI and your editor keep working next to it, and `git diff` shows every change. Commands run as `node bin/pdg.js <command>` in a child process, exactly as from the terminal.

## Build the interface

The interface is a separate package in `ui/` (Preact, Zustand, Vite). Build it once, and again after you pull changes to `ui/`:

```
npm --prefix ui install       # first time only
npm run ui:build              # writes ui/dist/, which pdg ui serves
```

Without `ui/dist/`, `/` shows a placeholder page; the API below works either way. To work on the interface itself with live reloading, run `node bin/pdg.js ui` and `npm run ui:dev` side by side and open `http://localhost:5173/` (the dev server passes `/api` on to port 4321).

## Using the interface

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, voice, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A scene with its own voice shows it next to its line number. A narrated scene has a row for its audio and text: the player plays its current clip, **Redo audio** makes the clip again even if nothing changed (`pdg run --to synthesize --redo-audio <id>`), **Rewrite narration…** and **Write caption…** take an optional instruction (`pdg narrate --regenerate <id> --instruction ...`, with `--caption` for the caption). These run as jobs and never render; the status in Run & preview then shows what is out of date. With unsaved edits in the card (a new voice, say) the button reads **Save and redo audio** and saves them first; the two text actions wait until you Save or Undo changes. The Voice field, and `tts.voice` in Settings, suggest the voices your speech server lists (`GET <tts.baseURL>/audio/voices`, as Kokoro-FastAPI offers); without such a list, type the name. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
- **Middle, Run & preview:** `run` with its options, `lint`, the pipeline status (each stage up to date, out of date or not run, and why, as `pdg status`; **Run up to <stage>** runs only as far as that stage, for example the audio), and the preview of the last run: the video, the lint warnings and every scene with its audio; the time button jumps the video to the scene.
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right, Chat:** talk with the model about the open demo (`« Chat` opens it). It reads the scenes and the pipeline status and changes narrations, captions, pauses and voices by itself; recording a scene, adding a scene, making audio and running the pipeline wait for **Run it** or **Don't**. After a change it says which stages are out of date instead of running them, so you can try audio first and render later. A message written instead counts as Don't. Each tool call shows as one line (✓ done, ✗ failed or not run); click it for the result. While it works, **Stop** cancels the answer and the job it started. **Thinking** lets the model think first (slower; its reasoning is folded above the answer); **Show browser** opens the browser window when it records or renders. The chat is kept per demo in this browser (IndexedDB), so it is still there after a reload; **Export** saves it as a JSON file, **Import** replaces the chat of the open demo with such a file, **Clear** deletes it. Clearing the site data of the browser deletes the chats too.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.

## API

All answers are JSON. An error is `{ "error": "<message>" }` with status 400 (bad request), 403 (not local), 404, 409 (conflict or busy), 413, 415 or 500.

| Method and path | Body | Answer |
|---|---|---|
| `GET /api/health` | | `{ ok, root }` |
| `GET /api/schema` | | the JSON schema of the settings (`pdg.config.schema.json`) |
| `GET /api/demos` | | `[{ name, hasSpec, hasConfig, video }]`; `video` is `demo.mp4`, `demo.draft.mp4` or `null` |
| `GET /api/demos/<demo>` | | `{ name, file, text, fileHash, items, scenes, parseError }`: the spec text, its outline items (as `pdg outline --json`) and its scene markers `[{ id, line, editable, fields, reason }]` |
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, voice?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/voices?demo=<demo>` | | `{ voices, error }`: the voices the speech server of the demo's settings lists; an empty list with the reason when it lists none |
| `GET /api/demos/<demo>/status` | | `{ stages: [{ stage, state, reason }] }`: `state` is `done`, `stale` or `not-run`, as `pdg status`; nothing is run |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
| `GET /api/demos/<demo>/files/<path>` | | a file of `.build/<demo>/` (video, audio, captions, logs); supports `Range` for seeking |
| `GET /api/config?demo=<demo>` | | `{ global, demo, effective, error }`: the two files as written and the merged settings with API keys masked; `error` when a file is broken |
| `PUT /api/config` | `{ scope: "global" }` or `{ scope: "demo", demo }`, plus `settings` | writes the file (with `$schema` first) and answers like `GET /api/config`; 400 with the invalid settings named |
| `GET /api/jobs` | | `{ current, jobs }` (most recent first, the last 20) |
| `POST /api/jobs` | `{ command, options }` | 202 with the job; 409 while another job runs |
| `GET /api/jobs/<id>` | | the job with its output `lines` |
| `GET /api/jobs/<id>/events` | | server-sent events: `line` (one output line; the earlier lines first), then `end` (the job) |
| `POST /api/jobs/<id>/cancel` | `{}` | `{ cancelled }`; the command and every program it started are stopped |
| `GET /api/watch` | | server-sent events: `change` `{ kind: "spec" \| "config", demo }` when a file changes on disk, `job` when a job starts or ends |
| `POST /api/chat` | `{ demo, messages, decisions?, thinking?, headed?, role? }` | server-sent events in the answer (see "Chat" below); 400 for a bad body, 409 while another chat answer runs |
| `POST /api/chat/cancel` | `{}` | `{ cancelled }`; stops the running chat answer and the job it started |

A job is `{ id, command, demo, argv, state, startedAt, endedAt, exitCode, result, error }`; `state` is `running`, `done`, `failed` or `cancelled`; `result` is what the command wrote to `PDG_RESULT` (see `docs/runbook.md`).

While a job runs for a demo, `PUT .../spec` and `POST .../scenes/...` for that demo answer 409.

## Job commands and their options

`demo` is required everywhere. `placement` is `{ "kind": "append" }`, `{ "kind": "after", "scene": "<id>" }` or `{ "kind": "replace", "scene": "<id>" }`. Unknown options are refused.

| command | options (CLI flag) |
|---|---|
| `new` | `url` |
| `run` | `from`, `to`, `force`, `mock`, `draft`, `headed`, `redoAudio` (list of scene ids), `narrate` |
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
| `narrate` | `level`, `dryRun`, `samples`, `regenerate` (list of scene ids), `rewrite`, `instruction`, `caption` |
| `stitch` | `placement`, `dryRun` |
| `codegen` | `url`, `placement`, `noStitch`, `dryRun`, `loadStorage`, `saveStorage` |
| `author` | `url`, `goals` (list, at least one), `steps`, `vision`, `headed`, `loadStorage`, `placement`, `fresh`, `dryRun`, `narrate` |

`codegen` and `author --headed` open a browser window on your desktop, as from the terminal. A command never asks a question: when the spec already has statements, `stitch`, `codegen` and `author` need a `placement`.

Example:

```
curl -s -X POST -H 'content-type: application/json' \
  -d '{"command":"run","options":{"demo":"my-demo","draft":true}}' http://127.0.0.1:4321/api/jobs
curl -sN http://127.0.0.1:4321/api/jobs/<id>/events
```

## Chat

The chat (phase 2) lets the model change one demo through the tools in `src/ai/chat-tools.ts`. The server keeps no conversation: the client sends the whole history with every request and stores the new messages it gets back.

Body of `POST /api/chat`:

- `demo`: the demo the chat works on.
- `messages`: the conversation, oldest first. A message is `{ role: "user", content }`, `{ role: "assistant", content, tool_calls?, reasoning? }` or `{ role: "tool", content, tool_call_id }`, as the events delivered them. The last message is a user message, or the assistant message whose actions wait for a decision.
- `decisions`: `{ "<tool call id>": true | false }` for the actions that wait for approval.
- `thinking`: `off` (default), `on` or `config` (as set in `chat_template_kwargs` of the settings).
- `headed`: `true` shows the browser window when a tool records steps or renders the video.
- `role`: `narration` (default) or `implementer`: which model settings (`ai.narration` or `ai.implementer`) the chat uses.

The answer is a stream of server-sent events:

| event | data |
|---|---|
| `message` | `{ message }`: a new assistant or tool message; append it to the history |
| `tool` | `{ id, name }`: a tool call starts |
| `log` | `{ id, line }`: an output line of the job a tool call started |
| `end` | `{ state, pending, error }`: `state` is `done`, `needs-approval`, `cancelled` or `failed`; `pending` lists the calls `[{ id, name, arguments }]` that wait for approval |

How a turn runs: the server sends the history to the model, with a system prompt that names the product and lists the current scenes. When the model calls tools, the server runs them and sends the results back to the model, until the model answers in text (at most 8 rounds). Reads (`list_scenes`, `show_scene`, `pipeline_status`) run in the server; `set_narration`, `set_caption`, `set_pause`, `remove_scene` and `set_voice` with a scene run `pdg scene` (`set_voice` without a scene writes `tts.voice` into `demos/<demo>/demo.config.json`; the voice `default` removes the scene's voice or the demo's setting); `rewrite_narration` and `write_caption` run `pdg narrate --regenerate <scene> --instruction ...` (with `--caption` for the caption) as a job.

`reauthor_scene` (`pdg author --replace <scene>`), `add_scene` (`pdg author --after <scene>` or `--append`), `regenerate_audio` (`pdg run --to synthesize`, with `--redo-audio <scene>` when a scene is named) and `run_demo` (`pdg run`, with `--draft`, `--from` and `--to` when asked) take minutes, so the turn ends with `needs-approval` instead. The client shows the pending calls and sends the same history again with `decisions`. Approved calls run as jobs, refused ones get the answer "Not run: the user declined this action.", and the model continues. A user message sent instead of a decision counts as a refusal. Jobs started by the chat show in `GET /api/jobs` like any other job; while another job runs, a tool that needs a job answers with an error that the model reads.

A tool that fails (unknown scene, bad arguments, a failed job) does not end the turn: the model gets the error as the tool result and can try again or ask. One chat answer runs at a time. `POST /api/chat/cancel`, or closing the connection, stops it; a tool call that was running gets the answer "Stopped: the user cancelled the chat.".
````

**Change 2:** `README.md`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
````markdown
# prd-demo-gen (`pdg`)

Turns a Playwright test (recorded with `codegen`) plus narration text into a narrated, captioned product demo video (mp4).

```
test spec with demo.scene() markers
   -> collect -> synthesize (TTS) -> record (screencast) -> captions -> audio -> render
   -> .build/<demo>/demo.mp4
```

## Requirements
Linux, Node 24, npm, ffmpeg and ffprobe with libass, Docker (for the Kokoro TTS server).

## Setup
```
npm ci
npx playwright install chromium
docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
node bin/pdg.js doctor
```
Then set `syncOffsetMs` in `pdg.config.json` (`node bin/pdg.js calibrate --runs 5`) and check it with `node bin/pdg.js verify-sync`.

## Quick start
```
node bin/pdg.js run pipeline-check --mock --draft     # no TTS server needed
node bin/pdg.js new my-demo --url http://localhost:3000/
node bin/pdg.js run my-demo
```

## Documentation
- `docs/workflow.md`: day-to-day workflow
- `docs/spec-reference.md`: everything you can write in a demo spec (scenes, narration, captions, pauses)
- `docs/config-reference.md`: every setting with its default (generated by `node bin/pdg.js config-docs`)
- `docs/writing-demos.md`: turning a codegen test into a demo
- `docs/kokoro-setup.md`, `docs/sync.md`, `docs/captions.md`, `docs/render.md`
- `docs/runbook.md`: commands, files, troubleshooting, pre-publish checklist
- `docs/security.md`: secrets and personal data
- `docs/ui.md`: the local web interface (`pdg ui`) and its API
- `docs/acceptance.md`: Phase 1 acceptance and sign-off

## Development
`npm run check` (type-check + all tests). `scripts/fresh-clone-check.sh` tests the last commit on a clean clone.
````

**Change 3:** `docs/runbook.md`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
````markdown
# Runbook

## Start of a session

```
docker start kokoro            # TTS server (see docs/kokoro-setup.md)
node bin/pdg.js doctor         # all required lines must show a check mark
```

## Everyday commands

| Goal | Command |
|---|---|
| New demo skeleton | `node bin/pdg.js new <name> --url <url>` |
| Whole pipeline | `node bin/pdg.js run <demo>` |
| Quick preview render | `node bin/pdg.js run <demo> --draft` |
| Try without the TTS server | `node bin/pdg.js run <demo> --mock --draft` |
| App under test changed | `node bin/pdg.js run <demo> --from record` |
| Re-run one stage range | `node bin/pdg.js run <demo> --from captions --to render` |
| What would run again, and why | `node bin/pdg.js status <demo>` |
| Audio only, then listen | `node bin/pdg.js run <demo> --to synthesize` (add `--redo-audio <ids>` to make given scenes again) |
| A voice for one scene | `node bin/pdg.js scene <demo> <id> --voice <name>` (`--clear voice` removes it) |
| Look for problems | `node bin/pdg.js lint <demo>` |
| Review page | `node bin/pdg.js preview <demo>`, open `.build/<demo>/preview.html` |
| Re-measure video/timeline offset | `node bin/pdg.js calibrate --runs 5` (then set `syncOffsetMs`) |
| Check audio/video sync | `node bin/pdg.js verify-sync` (expect PASS)
| Try a TTS server, voice or sentence | `node bin/pdg.js tts-check --text "Your sentence."` (also `--voice`, `--model`, `--speed`); the clip is `.build/tts-check/check.wav` |
| Check the language model | `node bin/pdg.js llm-check [--role narration\|implementer]` (latency, tokens per second, JSON mode, thinking) |
| Change one scene marker | `node bin/pdg.js scene <demo> <id> --narration "..."` (see `docs/spec-tools.md`) |
| Convert old `.ts` config files | `node bin/pdg.js config-migrate` |
| Local web interface | `node bin/pdg.js ui`, open `http://127.0.0.1:4321/` (see `docs/ui.md`) |

## Files in `.build/<demo>/`

`run.json` (what the last stage was told), `narration.json` (collect), `audio/*.wav` + `durations.json` (synthesize), `video.webm` + `timeline.json` (record), `captions.srt`, `narration.wav`, `demo.mp4` / `demo.draft.mp4`, `preview.html`, `manifest.json` (skip hashes), `pipeline.log`, `test-results/` (Playwright traces: never share).
Everything in `.build/` can be deleted; `run` recreates it.

## Results for other programs

When the environment variable `PDG_RESULT` holds a file path, a command writes its result to that file as JSON when it ends: `{ "ok": true, "result": ... }`, or `{ "ok": false, "error": "<message>" }` when it failed. The text output does not change. The result is the data that the command prints: for example the scene rows of `narrate`, the stage rows of `run` and the issues of `lint`. Commands that do not set a result write `"result": null`.

```
PDG_RESULT=/tmp/result.json node bin/pdg.js lint my-demo
```

## Troubleshooting

| Symptom (message) | Cause | Fix |
|---|---|---|
| `pdg.config.ts is no longer read` (or `demo.config.ts`) | settings are JSON files now | `node bin/pdg.js config-migrate` once |
| `... not found; run "pdg <stage> <demo>" first` | an earlier stage has not run | run that stage or `pdg run <demo>` |
| `TTS request ... failed` | Kokoro is not running | `docker start kokoro`, then `pdg doctor` |
| `record: no audio for scene "x"` | scene added or narration changed after synthesize | `pdg synthesize <demo>` (or `pdg run`) |
| `record: audio for scene "x" is out of date` | narration text, voice, pronunciations or audio settings changed | `pdg synthesize <demo>` |
| `audio for scene "x" changed since recording` | audio was re-synthesized after the recording | `pdg run <demo> --from record` |
| `playwright exited with status 1; no timeline written` | the test itself failed (selector, app not running, date-dependent text) | run `npx playwright test demos/<name>/<name>.spec.ts` and fix the test |
| `the test passed but timeline.json was not written` | the spec does not use the `demo` fixture | import from `../../src/demo-fixture` and add `demo` to the test arguments |
| test times out at 60 s during collect | long test | keep `test.setTimeout(120_000)` in the spec (record mode has no timeout) |
| voice slightly ahead of or behind the picture | `syncOffsetMs` is off for this machine | `pdg calibrate --runs 5`, set the value, `pdg verify-sync` |
| captions too small or too large | `captions.fontSize` (pixels at video size) | change it in `pdg.config.json` or `demos/<name>/demo.config.json`, `pdg run <demo>` (only captions and render re-run) |
| `record: the page viewport is 1920x1080 but the video size is 1280x800` | the spec sets its own viewport (`test.use({ viewport })`) | remove it; set `video.width` and `video.height` in the config instead |
| `record: the browser delivered 800x500 frames for a 1280x800 video` | the screencast frames were scaled down (a trace in record mode does this) | keep `trace: false` (the default) |
| `calibration: no flash was detected` | recording failed to show the flash | run again; check `pdg doctor`; try `--runs 1` headed with `record` on `calibration` |
| `lint` warns `acronym` | all-caps word may be read as a word | add it to `pronunciations` (for example `GSC: 'G S C'`) |
| video shows an old state of the app | `run` cannot see app changes | `pdg run <demo> --from record` |

## Before publishing a video

1. Watch the whole `demo.mp4` with sound, once, start to end.
2. Nothing sensitive on screen (see `docs/security.md`); the trace is never published.
3. Voice and picture match; captions are readable and correct; no frozen frames at the start or end.
4. `pdg lint <demo>` has no unexplained warnings.
5. Commit the spec, `demo.config.json` and config changes. Never commit `.build/`.
````

**Change 4:** `docs/spec-reference.md`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
````markdown
# Spec reference

A demo is one file, `demos/<name>/<name>.spec.ts`, with exactly one `test(...)`. The narration, captions and pacing are written in this file. `.build/<name>/narration.json` is generated from it by `pdg collect`: never edit that file.

```ts
import { test, expect } from '../../src/demo-fixture';

test('my-demo', async ({ page, demo }) => {
  await page.goto('http://localhost:3000/');
  await demo.scene('intro', 'First, we open the application.');
  await page.getByRole('button', { name: 'Start' }).click();       // codegen statements, untouched
  await demo.scene('result', 'The result appears.', { caption: 'Result' });
  await demo.end();
});
```

## demo.scene(id, narration?, options?)

Starts a scene. A scene lasts until the next `demo.scene()` or `demo.end()`. Everything the test does in between belongs to the scene.

| Argument | Meaning |
|---|---|
| `id` | kebab-case, unique in the file. Used for the audio file names. |
| `narration` | The spoken text. Omit it (or pass `null`) for a silent scene. It is also the on-screen caption unless `options.caption` is given. |
| `options.caption` | On-screen text when it should differ from the narration. |
| `options.tts` | Text sent to the speech engine when the pronunciation differs, for example narration `Open GSC.` with `tts: 'Open G S C.'`. For all scenes use `pronunciations` in the config instead. |
| `options.voice` | A speech voice for this scene only, for example `'bf_emma'`. Without it the scene uses `tts.voice` from the config. Changing it makes only this scene's audio again. |
| `options.padMs` | Pause after the narration ends (default: `padMs` from the config). |
| `options.offsetMs` | Delay before the narration starts, inside the scene (default 0). |
| `options.ai` | Input for the AI steps, ignored when recording: a string (the hint) or `{ hint, context, instructions }`. A scene that has `ai` and no narration is filled in by `pdg narrate`. |

Forms:

```ts
await demo.scene('silent-step');                                          // no narration
await demo.scene('plain', 'Spoken and shown.');
await demo.scene('caption', 'Spoken text.', { caption: 'Shown text' });
await demo.scene('say', 'Open GSC.', { tts: 'Open G S C.' });
await demo.scene('guest', 'And now a second voice.', { voice: 'bf_emma' });
await demo.scene('slow', 'Take your time.', { padMs: 1000, offsetMs: 500 });
await demo.scene('options-only', null, { padMs: 300 });                  // silent scene with options
```

## Other calls

| Call | Meaning |
|---|---|
| `demo.wait(ms)` | A deliberate pause while recording (ignored in normal and collect runs). |
| `demo.end()` | Ends the last scene. Optional: the last scene also ends when the test ends. |

## How pacing works

- The audio drives the pace: a narrated scene is held until `offsetMs + audio length + padMs` has passed since the scene started. If the actions take longer than the audio, there is no hold and the rest of the scene is silent.
- Time before the first `demo.scene()` is silent pre-roll that is still part of the video.
- Every browser action is slowed down by `slowMo` while recording (see `docs/config-reference.md`).

## Rules

- Paste codegen statements between the markers and never edit or wrap them.
- One `test(...)` per file. Keep `test.setTimeout(...)` for long tests (the recording itself has no timeout).
- Do not call `page.screencast.*`, set a trace or set a viewport in the spec: the tool records and takes the size from `video.width` and `video.height` in the config.
- With iframes, define the frame once and reuse it: `const app = page.frameLocator('iframe[title="My App"]');`.

## AI input

```ts
await demo.scene('dates', null, { ai: 'Change the range to September and compare with the previous period' });
await demo.scene('filter', null, {
  ai: {
    hint: 'Filter the queries table to queries containing "csv"',   // what the scene is about
    context: 'Filters combine with AND; Clear resets all conditions.', // facts for this scene
    instructions: 'Keep it to one sentence.',                         // steering for this scene only
  },
});
```

The `ai` option does nothing while recording. `pdg observe <demo>` captures screenshots and page text at every scene boundary, and the AI steps use them together with the hint and the global `ai.title`, `ai.description` and `ai.context` settings. See `docs/ai.md`.

- Without the pipeline (`npx playwright test`) the markers do nothing: the spec is still a normal Playwright test.

Settings: `docs/config-reference.md`. Workflow: `docs/workflow.md`. Turning a codegen test into a demo: `docs/writing-demos.md`.
````

**Change 5:** `docs/workflow.md`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```markdown
# Workflow

1. Create the demo skeleton:
   `node bin/pdg.js new my-demo --url http://localhost:3000/`
2. Record your steps with `npx playwright codegen http://localhost:3000/` and paste the statements into `demos/my-demo/my-demo.spec.ts` between the `demo.scene(...)` marker lines (see `docs/writing-demos.md`).
3. Check that the test still passes as a normal test:
   `npx playwright test demos/my-demo/my-demo.spec.ts`
4. Run the whole pipeline (needs the Kokoro server, see `docs/kokoro-setup.md`; add `--mock` to try without it):
   `node bin/pdg.js run my-demo`
   The final video is `.build/my-demo/demo.mp4`. Add `--draft` for a quick low-resolution preview.
5. Review: `node bin/pdg.js preview my-demo` and open `.build/my-demo/preview.html` in a browser; read the lint output (`node bin/pdg.js lint my-demo`).
6. Change narration text and run again: only the affected stages run. The run report shows what ran and why.

When something changes that the pipeline cannot see:
- The application under test changed: `node bin/pdg.js run my-demo --from record` (re-records and re-renders).
- Force a stage range: `--from collect --to synthesize`, or `--force`.

Work on the audio without making the video every time:
- `node bin/pdg.js status my-demo` shows which stages are up to date and which would run again, and why, without running anything.
- `node bin/pdg.js run my-demo --to synthesize` makes the audio of the changed scenes and stops; listen to it in the Run & preview tab of `pdg ui`. Change the voice (`tts.voice` in the config, or `voice` of one scene: `node bin/pdg.js scene my-demo intro --voice bf_emma`) and run it again: only the audio of the affected scenes is made.
- `--redo-audio intro,outro` makes the audio of those scenes again even when nothing changed (the speech server may say it differently each time).
- When the audio is right, `node bin/pdg.js run my-demo` records and renders from there; the stages before are skipped.

Settings: `pdg.config.json` (all demos) and `demos/my-demo/demo.config.json` (this demo only; objects are merged, arrays and values are replaced). Both files point to `pdg.config.schema.json`, so editors such as VS Code complete and check the settings. The log of every run is `.build/my-demo/pipeline.log`.
```

**Verify:** `grep -c "redo-audio" docs/runbook.md` prints `1`. `npm run check` shows no failed test and ends with `Tests  682 passed (682)`.

---

## Review gate (human)

Rebuild (`npm run ui:build`), reload the page, then:

1. In a scene card, pick a voice and click **Save**. The `voice <name>` label appears, the card is no longer edited, and **Rewrite narration…** is enabled again.
2. Run & preview shows the **Pipeline** table; after the voice change, synthesize and the stages after it are out of date.
3. In the chat, ask "make the audio of the intro again". It asks with **Run it** / **Don't**, and the job stops after the audio (no render).
