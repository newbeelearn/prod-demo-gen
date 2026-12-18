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
  zoom?: boolean;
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

// outputs/outputs.json of a demo (src/stages/outputs.ts): the other shapes, the GIF, the poster, the review sheet
export interface OutputItem {
  kind: 'format' | 'gif' | 'poster' | 'review';
  name: string;
  file: string;
  aspect?: string;
  mode?: 'reframe' | 'record';
}

export interface ReviewScene {
  scene: string;
  atMs: number;
  image: string;
  narration: string | null;
  verdict: { fits: boolean; problem: string } | null;
}

export interface OutputsData {
  from: string;
  items: OutputItem[];
  review: ReviewScene[] | null;
  warnings: string[];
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
  outputs: (demo: string) => call<{ outputs: OutputsData | null }>('GET', `/api/demos/${enc(demo)}/outputs`),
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
