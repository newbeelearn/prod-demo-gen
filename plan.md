# prd-demo-gen — P2-4 (phase 2, step 4: the chat panel)

**Scope:** the chat in the right panel of `pdg ui`, on top of `POST /api/chat` (P2-3). The history of each demo is kept in the browser (IndexedDB), with export to and import from a JSON file. Also a small fix found in the P2-3 review: `show_scene` listed `await demo.end();` as a step of the last scene. Needs P2-3.

**What changes:**

1. `show_scene` stops at `demo.end()`.
2. `ui/src/lib/chat.ts`: message types, a parser for the event stream of `POST /api/chat` (fetch reads it, because EventSource only does GET), one-line descriptions of tool calls, and the export file format `{ format: "pdg-chat", version: 1, demo, exportedAt, messages, pending }`. `ui/src/lib/chat-db.ts`: the IndexedDB store `pdg-ui` / `chats`, one record per project folder and demo, so two projects on the same port keep separate chats.
3. `ui/src/chat.ts`: the actions (load, send, approve or decline, stop, clear, export, import) and the switches Thinking and Show browser, kept in `localStorage` with the open/closed state of the panel. The chat state lives in the app store.
4. `ui/src/components/ChatPanel.tsx`: the panel. Messages, each tool call as one line with its result folded under it, the approval card (Run it / Don't), the running tool with the last lines of its job and a Stop button, and the message box (Enter sends, Shift+Enter is a new line).
5. Tests: the helpers, and the browser test drives the chat against a fake llama.cpp server: a caption change that lands in the spec, an approval that is declined, the chat after a reload, export and import.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. The test counts assume the end-to-end tests run and the interface is built (`ui/dist/` exists), as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with P2-3 applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: show_scene stops at demo.end()

**Context:** The steps of the last scene no longer include `await demo.end();`. The test checks that a scene with no steps before `demo.end()` shows "(none)".
**Target Files:** `src/ui/chat-runner.ts`, `tests/ui-chat.test.ts`

**Change 1:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 158 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
          const start = items.findIndex((item) => item.markerId === a.scene);
          const steps: string[] = [];
          for (let i = start + 1; i < items.length && items[i].kind !== 'marker'; i++) steps.push(`  ${steps.length + 1}. ${items[i].summary}`);
          return [describeScene(scene), 'Recorded steps:', ...(steps.length === 0 ? ['  (none)'] : steps)].join('\n');
        }
```
Replace with:
```ts
          const start = items.findIndex((item) => item.markerId === a.scene);
          const steps: string[] = [];
          for (let i = start + 1; i < items.length && items[i].kind !== 'marker' && !/^await demo\.end\(/.test(items[i].text); i++) {
            steps.push(`  ${steps.length + 1}. ${items[i].summary}`);
          }
          return [describeScene(scene), 'Recorded steps:', ...(steps.length === 0 ? ['  (none)'] : steps)].join('\n');
        }
```

**Change 2:** `tests/ui-chat.test.ts`
Identifier: the block that starts near line 99 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const shown = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"intro"}' }, () => undefined);
    expect(shown.split('\n').slice(1)).toEqual(['Recorded steps:', '  1. click button "Go"', '  2. click link "Pages"']);
    await expect(tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"nope"}' }, () => undefined)).rejects.toThrow(
      'scene "nope" not found (scenes: intro, details)',
```
Replace with:
```ts
    const shown = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"intro"}' }, () => undefined);
    expect(shown.split('\n').slice(1)).toEqual(['Recorded steps:', '  1. click button "Go"', '  2. click link "Pages"']);
    const last = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"details"}' }, () => undefined);
    expect(last.split('\n').slice(1)).toEqual(['Recorded steps:', '  (none)']);
    await expect(tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"nope"}' }, () => undefined)).rejects.toThrow(
      'scene "nope" not found (scenes: intro, details)',
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-chat.test.ts` ends with `Tests  5 passed (5)`.

---

## Prompt 2: chat helpers and the IndexedDB store

**Context:** Pure helpers (tested from the root test suite) and the small IndexedDB wrapper (`readChat`, `writeChat`, `deleteChat`, `chatKey`).
**Target Files:** `ui/src/lib/chat.ts` (new), `ui/src/lib/chat-db.ts` (new), `tests/ui-lib.test.ts`

**Change 1:** `ui/src/lib/chat.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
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
      return a.draft === true ? 'Render a quick draft video' : 'Render the final video';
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

**Change 2:** `ui/src/lib/chat-db.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { ChatMessage, PendingCall } from './chat';

// The chat history, one record per project and demo, in the IndexedDB of the browser.
// The server keeps no chat; clearing the site data of the browser removes the history.

export interface ChatRecord {
  key: string;
  demo: string;
  messages: ChatMessage[];
  pending: PendingCall[];
  updatedAt: string;
}

const DB_NAME = 'pdg-ui';
const STORE = 'chats';

// The project folder is part of the key, so two projects served on the same port keep separate chats.
export function chatKey(root: string, demo: string): string {
  return `${root}\n${demo}`;
}

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (opening !== null) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error ?? new Error('IndexedDB cannot be opened'));
    };
  });
  return opening;
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result as T);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB error'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function readChat(key: string): Promise<ChatRecord | null> {
  const record = await withStore<ChatRecord | undefined>('readonly', (s) => s.get(key));
  return record ?? null;
}

export async function writeChat(record: ChatRecord): Promise<void> {
  await withStore<IDBValidKey>('readwrite', (s) => s.put(record));
}

export async function deleteChat(key: string): Promise<void> {
  await withStore<undefined>('readwrite', (s) => s.delete(key));
}
```

**Change 3:** `tests/ui-lib.test.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { describe, it, expect } from 'vitest';
import { renderConfigSchema } from '../src/config-docs';
import { duration, goalsFromText, isKebab, sceneChange } from '../ui/src/lib/format';
import {
```
Replace with:
```ts
import { describe, it, expect } from 'vitest';
import { renderConfigSchema } from '../src/config-docs';
import { chatExport, describeCall, exportFileName, parseChatExport, parseSse, toolResults, type ChatMessage } from '../ui/src/lib/chat';
import { duration, goalsFromText, isKebab, sceneChange } from '../ui/src/lib/format';
import {
```

**Change 4:** `tests/ui-lib.test.ts`
Identifier: the block that starts near line 81 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
  });
});
```
Replace with:
```ts
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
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

**Verify:** `npx tsc --noEmit` prints nothing. `(cd ui && npx tsc --noEmit)` prints nothing. `npx vitest run tests/ui-lib.test.ts` ends with `Tests  9 passed (9)`.

---

## Prompt 3: chat calls, state and actions

**Context:** `api.chat` posts the conversation and calls back for every event as it arrives; `api.cancelChat` and `api.health` (for the project folder in the IndexedDB key). The app store gets `chat`, `chatOpen`, `chatThinking` and `chatHeaded`. `ui/src/chat.ts` saves the history after every new message, so a reload during an answer keeps what arrived; a turn that ends without an `end` event says so.
**Target Files:** `ui/src/api.ts`, `ui/src/store.ts`, `ui/src/chat.ts` (new)

**Change 1:** `ui/src/api.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
// Types and calls of the pdg ui API (docs/ui.md).

export interface DemoSummary {
```
Replace with:
```ts
// Types and calls of the pdg ui API (docs/ui.md).
import { parseSse, type ChatMessage, type SseEvent } from './lib/chat';

export interface DemoSummary {
```

**Change 2:** `ui/src/api.ts`
Identifier: the block that starts near line 89 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
export type Placement = { kind: 'append' } | { kind: 'after'; scene: string } | { kind: 'replace'; scene: string };

export class ApiError extends Error {
  readonly status: number;
```
Replace with:
```ts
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
```

**Change 3:** `ui/src/api.ts`
Identifier: the block that starts near line 112 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
const enc = encodeURIComponent;

export const api = {
  demos: () => call<DemoSummary[]>('GET', '/api/demos'),
  demo: (demo: string) => call<DemoDetail>('GET', `/api/demos/${enc(demo)}`),
```
Replace with:
```ts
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
```

**Change 4:** `ui/src/store.ts`
Identifier: the block that starts near line 2 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { createStore } from 'zustand/vanilla';
import { api, type DemoDetail, type DemoSummary, type JobInfo } from './api';

export type Tab = 'scenes' | 'spec' | 'settings' | 'ai' | 'run';
```
Replace with:
```ts
import { createStore } from 'zustand/vanilla';
import { api, type DemoDetail, type DemoSummary, type JobInfo } from './api';
import type { ChatMessage, PendingCall } from './lib/chat';

export type Tab = 'scenes' | 'spec' | 'settings' | 'ai' | 'run';
```

**Change 5:** `ui/src/store.ts`
Identifier: the block that starts near line 9 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  text: string;
}

export interface AppState {
```
Replace with:
```ts
  text: string;
}

export interface ChatView {
  demo: string | null;
  messages: ChatMessage[];
  pending: PendingCall[];
  decisions: Record<string, boolean>;
  busy: boolean;
  // what the running tool call does, and the output of its job
  tool: string | null;
  lines: string[];
  error: string | null;
}

export const EMPTY_CHAT: ChatView = { demo: null, messages: [], pending: [], decisions: {}, busy: false, tool: null, lines: [], error: null };

export interface AppState {
```

**Change 6:** `ui/src/store.ts`
Identifier: the block that starts near line 25 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  previewVersion: number;
  configVersion: number;
}

```
Replace with:
```ts
  previewVersion: number;
  configVersion: number;
  chat: ChatView;
  chatOpen: boolean;
  chatThinking: boolean;
  chatHeaded: boolean;
}

```

**Change 7:** `ui/src/store.ts`
Identifier: the block that starts near line 42 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  previewVersion: 0,
  configVersion: 0,
}));

```
Replace with:
```ts
  previewVersion: 0,
  configVersion: 0,
  chat: EMPTY_CHAT,
  chatOpen: false,
  chatThinking: false,
  chatHeaded: false,
}));

```

**Change 8:** `ui/src/chat.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { api } from './api';
import { chatKey, deleteChat, readChat, writeChat } from './lib/chat-db';
import { chatExport, describeCall, exportFileName, parseChatExport, type ChatEnd, type ChatMessage, type PendingCall } from './lib/chat';
import { EMPTY_CHAT, showError, showInfo, store, type ChatView } from './store';

// The actions of the chat panel. The history of each demo is kept in IndexedDB and sent whole with every request.

const OPTIONS_KEY = 'pdg-chat-options';
const MAX_LINES = 200;

const get = store.getState;

let rootPromise: Promise<string> | null = null;
function projectRoot(): Promise<string> {
  rootPromise ??= api.health().then((h) => h.root);
  return rootPromise;
}

function setChat(demo: string, change: Partial<ChatView>): void {
  const chat = get().chat;
  if (chat.demo === demo) store.setState({ chat: { ...chat, ...change } });
}

async function save(demo: string, messages: ChatMessage[], pending: PendingCall[]): Promise<void> {
  try {
    await writeChat({ key: chatKey(await projectRoot(), demo), demo, messages, pending, updatedAt: new Date().toISOString() });
  } catch (e) {
    showError(`the chat could not be saved in the browser: ${(e as Error).message}`);
  }
}

export function loadChatOptions(): void {
  try {
    const o = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as { open?: boolean; thinking?: boolean; headed?: boolean };
    store.setState({ chatOpen: o.open === true, chatThinking: o.thinking === true, chatHeaded: o.headed === true });
  } catch {
    // keep the defaults
  }
}

export function setChatOption(change: { chatOpen?: boolean; chatThinking?: boolean; chatHeaded?: boolean }): void {
  store.setState(change);
  const s = get();
  localStorage.setItem(OPTIONS_KEY, JSON.stringify({ open: s.chatOpen, thinking: s.chatThinking, headed: s.chatHeaded }));
}

export async function loadChat(demo: string | null): Promise<void> {
  if (get().chat.demo === demo && demo !== null) return;
  store.setState({ chat: { ...EMPTY_CHAT, demo } });
  if (demo === null) return;
  try {
    const record = await readChat(chatKey(await projectRoot(), demo));
    if (record !== null) setChat(demo, { messages: record.messages, pending: record.pending });
  } catch (e) {
    setChat(demo, { error: `the saved chat could not be read: ${(e as Error).message}` });
  }
}

async function turn(demo: string, history: ChatMessage[], decisions?: Record<string, boolean>): Promise<void> {
  const messages = [...history];
  setChat(demo, { messages: [...messages], pending: [], decisions: {}, busy: true, tool: null, lines: [], error: null });
  await save(demo, messages, []);
  let end: ChatEnd | null = null;
  try {
    await api.chat(
      { demo, messages, decisions, thinking: get().chatThinking ? 'on' : 'off', headed: get().chatHeaded },
      (event) => {
        const data = JSON.parse(event.data) as Record<string, any>;
        if (event.event === 'message') {
          const message = data.message as ChatMessage;
          messages.push(message);
          setChat(demo, { messages: [...messages], ...(message.role === 'tool' ? { tool: null, lines: [] } : {}) });
          void save(demo, messages, []);
        } else if (event.event === 'tool') {
          const call = messages.flatMap((m) => (m.role === 'assistant' ? (m.tool_calls ?? []) : [])).find((c) => c.id === data.id);
          setChat(demo, { tool: call === undefined ? String(data.name) : describeCall({ name: call.function.name, arguments: call.function.arguments }), lines: [] });
        } else if (event.event === 'log') {
          const chat = get().chat;
          if (chat.demo === demo) setChat(demo, { lines: [...chat.lines, String(data.line)].slice(-MAX_LINES) });
        } else if (event.event === 'end') {
          end = data as ChatEnd;
        }
      },
    );
  } catch (e) {
    setChat(demo, { error: (e as Error).message });
  }
  const finished = end as ChatEnd | null;
  const pending = finished?.state === 'needs-approval' ? finished.pending : [];
  setChat(demo, {
    busy: false,
    tool: null,
    pending,
    ...(finished?.state === 'failed' ? { error: finished.error ?? 'the chat failed' } : {}),
    ...(finished === null && get().chat.error === null ? { error: 'the answer ended early; the server may have stopped' } : {}),
  });
  if (finished?.state === 'cancelled') showInfo('the chat was stopped');
  await save(demo, messages, pending);
}

export async function sendChat(text: string): Promise<void> {
  const chat = get().chat;
  const content = text.trim();
  if (chat.demo === null || chat.busy || content === '') return;
  // a message sent while actions wait for approval declines them (the server answers them as "not run")
  await turn(chat.demo, [...chat.messages, { role: 'user', content }]);
}

export async function decide(id: string, approve: boolean): Promise<void> {
  const chat = get().chat;
  if (chat.demo === null || chat.busy) return;
  const decisions = { ...chat.decisions, [id]: approve };
  if (chat.pending.some((p) => decisions[p.id] === undefined)) {
    setChat(chat.demo, { decisions });
    return;
  }
  await turn(chat.demo, chat.messages, decisions);
}

export async function cancelChat(): Promise<void> {
  try {
    await api.cancelChat();
  } catch (e) {
    showError(e);
  }
}

export async function clearChat(): Promise<void> {
  const demo = get().chat.demo;
  if (demo === null || get().chat.busy) return;
  try {
    await deleteChat(chatKey(await projectRoot(), demo));
  } catch (e) {
    showError(e);
  }
  setChat(demo, { ...EMPTY_CHAT, demo });
}

export function exportChat(): void {
  const chat = get().chat;
  if (chat.demo === null) return;
  const blob = new Blob([JSON.stringify(chatExport(chat.demo, chat.messages, chat.pending), null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(chat.demo);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Replaces the chat of the open demo with the one in the file.
export async function importChat(file: File): Promise<void> {
  const demo = get().chat.demo;
  if (demo === null || get().chat.busy) return;
  try {
    const data = parseChatExport(await file.text());
    setChat(demo, { messages: data.messages, pending: data.pending, decisions: {}, error: null });
    await save(demo, data.messages, data.pending);
    showInfo(data.demo === demo ? 'chat imported' : `chat of ${data.demo} imported into ${demo}`);
  } catch (e) {
    showError(`import: ${(e as Error).message}`);
  }
}
```

**Verify:** `(cd ui && npx tsc --noEmit)` prints nothing.

---

## Prompt 4: the chat panel

**Context:** The panel replaces the placeholder. Closed, it is the `« Chat` button as before; open, it is 380 px wide.
**Target Files:** `ui/src/components/ChatPanel.tsx`, `ui/src/styles.css`

**Change 1:** `ui/src/components/ChatPanel.tsx`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```
import { useEffect, useRef, useState } from 'preact/hooks';
import { cancelChat, clearChat, decide, exportChat, importChat, loadChat, loadChatOptions, sendChat, setChatOption } from '../chat';
import { describeCall, toolResults, type ChatMessage } from '../lib/chat';
import { useApp } from '../store';

// The chat with the model about the open demo (phase 2). The history is kept per demo in the browser.

function ToolCallLine({ name, args, result }: { name: string; args: string; result: string | undefined }) {
  const failed = result !== undefined && (result.startsWith('Error:') || result.startsWith('Not run:') || result.startsWith('Stopped:'));
  return (
    <details class={failed ? 'chat-call failed' : 'chat-call'}>
      <summary>
        {result === undefined ? '… ' : failed ? '✗ ' : '✓ '}
        {describeCall({ name, arguments: args })}
      </summary>
      {result !== undefined && <pre>{result}</pre>}
    </details>
  );
}

function Message({ message, results }: { message: ChatMessage; results: Map<string, string> }) {
  if (message.role === 'tool') return null;
  if (message.role === 'user') return <div class="chat-msg user">{message.content}</div>;
  return (
    <div class="chat-msg assistant">
      {message.reasoning !== undefined && (
        <details class="chat-reasoning">
          <summary>Thinking</summary>
          <pre>{message.reasoning}</pre>
        </details>
      )}
      {message.content.trim() !== '' && <div class="chat-text">{message.content}</div>}
      {(message.tool_calls ?? []).map((c) => (
        <ToolCallLine key={c.id} name={c.function.name} args={c.function.arguments} result={results.get(c.id)} />
      ))}
    </div>
  );
}

function Approval() {
  const pending = useApp((s) => s.chat.pending);
  const decisions = useApp((s) => s.chat.decisions);
  const busy = useApp((s) => s.chat.busy);
  const headed = useApp((s) => s.chatHeaded);
  if (pending.length === 0) return null;
  return (
    <div class="chat-approval" role="group" aria-label="Waiting for your approval">
      <div>
        <strong>Run this?</strong> <span class="muted">It takes minutes{headed ? ' and opens a browser window' : ''}.</span>
      </div>
      {pending.map((p) => (
        <div class="chat-pending" key={p.id}>
          <span>{describeCall(p)}</span>
          {decisions[p.id] === undefined ? (
            <span class="row">
              <button type="button" class="small" disabled={busy} onClick={() => void decide(p.id, true)}>
                Run it
              </button>
              <button type="button" class="small danger" disabled={busy} onClick={() => void decide(p.id, false)}>
                Don't
              </button>
            </span>
          ) : (
            <span class="muted">{decisions[p.id] ? 'will run' : 'declined'}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function Working() {
  const busy = useApp((s) => s.chat.busy);
  const tool = useApp((s) => s.chat.tool);
  const lines = useApp((s) => s.chat.lines);
  if (!busy) return null;
  return (
    <div class="chat-working" role="status">
      <span class="running">
        {tool === null ? 'The model is answering…' : `${tool}…`}
        <button type="button" class="danger small" onClick={() => void cancelChat()}>
          Stop
        </button>
      </span>
      {lines.length > 0 && <pre>{lines.slice(-6).join('\n')}</pre>}
    </div>
  );
}

export function ChatPanel() {
  const selected = useApp((s) => s.selected);
  const open = useApp((s) => s.chatOpen);
  const thinking = useApp((s) => s.chatThinking);
  const headed = useApp((s) => s.chatHeaded);
  const messages = useApp((s) => s.chat.messages);
  const busy = useApp((s) => s.chat.busy);
  const error = useApp((s) => s.chat.error);
  const pending = useApp((s) => s.chat.pending);
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => loadChatOptions(), []);
  useEffect(() => {
    void loadChat(selected);
  }, [selected]);
  useEffect(() => {
    const el = list.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy, open, pending.length]);

  if (!open) {
    return (
      <aside class="chat" aria-label="Chat">
        <button type="button" class="link" onClick={() => setChatOption({ chatOpen: true })}>
          « Chat
        </button>
      </aside>
    );
  }

  const results = toolResults(messages);
  const send = (): void => {
    if (busy || text.trim() === '') return;
    const value = text;
    setText('');
    void sendChat(value);
  };

  return (
    <aside class="chat open" aria-label="Chat">
      <div class="chat-head">
        <strong>Chat{selected !== null ? `: ${selected}` : ''}</strong>
        <button type="button" class="link" onClick={() => setChatOption({ chatOpen: false })}>
          Hide »
        </button>
      </div>
      {selected === null ? (
        <p class="muted">Choose a demo to chat about it.</p>
      ) : (
        <>
          <div class="chat-options">
            <label>
              <input type="checkbox" checked={thinking} onChange={(e) => setChatOption({ chatThinking: e.currentTarget.checked })} /> Thinking
            </label>
            <label>
              <input type="checkbox" checked={headed} onChange={(e) => setChatOption({ chatHeaded: e.currentTarget.checked })} /> Show browser
            </label>
            <span class="spacer" />
            <button type="button" class="link" disabled={messages.length === 0} onClick={() => exportChat()}>
              Export
            </button>
            <button type="button" class="link" disabled={busy} onClick={() => file.current?.click()}>
              Import
            </button>
            <button
              type="button"
              class="link"
              disabled={busy || messages.length === 0}
              onClick={() => {
                if (window.confirm('Delete the chat of this demo? The spec stays as it is.')) void clearChat();
              }}
            >
              Clear
            </button>
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              hidden
              aria-label="Import a chat file"
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (f !== undefined && (messages.length === 0 || window.confirm('Replace the chat of this demo with the imported one?'))) void importChat(f);
              }}
            />
          </div>
          <div class="chat-list" ref={list}>
            {messages.length === 0 && (
              <p class="muted">
                Ask about the demo or ask for a change, for example "make the caption of the second scene shorter" or "record the export scene again so
                it ends on the download dialog". Recording and rendering wait for your approval.
              </p>
            )}
            {messages.map((m, i) => (
              <Message key={i} message={m} results={results} />
            ))}
            <Approval />
            <Working />
            {error !== null && (
              <div class="chat-error" role="alert">
                {error}
              </div>
            )}
          </div>
          <form
            class="chat-input"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <textarea
              aria-label="Message"
              rows={3}
              value={text}
              placeholder={pending.length > 0 ? 'Or write instead (declines the waiting action)' : 'Message (Enter sends, Shift+Enter for a new line)'}
              onInput={(e) => setText(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button type="submit" disabled={busy || text.trim() === ''}>
              Send
            </button>
          </form>
        </>
      )}
    </aside>
  );
}
```

**Change 2:** `ui/src/styles.css`
Identifier: the block that starts near line 26 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
.main { grid-area: main; overflow: auto; display: flex; flex-direction: column; min-width: 0; }
.main.empty { padding: 24px; }
.chat { grid-area: chat; border-left: 1px solid var(--line); background: var(--panel); padding: 8px; width: 90px; }
.chat.open { width: 320px; }
.joblog { grid-area: log; border-top: 1px solid var(--line); background: var(--panel); }
.joblog-head { white-space: nowrap; display: flex; gap: 12px; align-items: center; padding: 6px 12px; }
```
Replace with:
```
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
```

**Verify:** `npm run ui:build` ends with a line that starts with `✓ built in`.

---

## Prompt 5: browser test and documentation

**Context:** The browser test starts a fake llama.cpp server, points `ai.narration.baseURL` of its temporary project at it and adds three chat tests. `docs/ui.md` describes the panel.
**Target Files:** `tests/ui-browser.test.ts`, `docs/ui.md`

**Change 1:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createUiServer, type UiServer } from '../src/ui/server';

// Drives the built interface (ui/dist) in Chromium against a real server and a temporary project.
```
Replace with:
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createUiServer, type UiServer } from '../src/ui/server';
import { parseChatExport } from '../ui/src/lib/chat';

// Drives the built interface (ui/dist) in Chromium against a real server and a temporary project.
```

**Change 2:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 27 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
let browser: Browser;
let page: Page;

describe.skipIf(!built)('the web interface', () => {
```
Replace with:
```ts
let browser: Browser;
let page: Page;
let llama: http.Server;
// the answers of the fake llama.cpp server, in order: text, tool calls or both
const answers: { content?: string; calls?: { name: string; args: unknown }[] }[] = [];
const llamaBodies: any[] = [];

async function startLlama(): Promise<string> {
  llama = http.createServer((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      llamaBodies.push(JSON.parse(text));
      const a = answers.shift() ?? { content: 'no more answers' };
      const tool_calls = (a.calls ?? []).map((c, i) => ({ id: `call-${llamaBodies.length}-${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: a.content ?? null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((resolve) => llama.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(llama.address() as AddressInfo).port}/v1`;
}

describe.skipIf(!built)('the web interface', () => {
```

**Change 3:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 33 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
```
Replace with:
```ts
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: await startLlama() } } }));
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
```

**Change 4:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 43 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    await browser?.close();
    await ui?.close();
  });

```
Replace with:
```ts
    await browser?.close();
    await ui?.close();
    await new Promise<void>((resolve) => (llama === undefined ? resolve() : llama.close(() => resolve())));
  });

```

**Change 5:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 81 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });
});
```
Replace with:
```ts
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });

  it('chats with the model, and its change lands in the spec', async () => {
    answers.push({ calls: [{ name: 'set_caption', args: { scene: 'intro', caption: 'Hello there' } }] }, { content: 'The caption of intro is now "Hello there".' });
    await page.getByRole('button', { name: '« Chat' }).click();
    await page.getByLabel('Message').fill('caption of intro: Hello there');
    await page.getByLabel('Message').press('Enter');
    await expect.poll(() => page.locator('.chat-msg.assistant .chat-text').last().textContent(), { timeout: 30000 }).toBe('The caption of intro is now "Hello there".');
    expect(await page.locator('.chat-call').first().textContent()).toContain('Set the caption of intro: "Hello there"');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("caption: 'Hello there'");
    expect(llamaBodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('asks before rendering, and keeps the chat after a reload', async () => {
    answers.push({ content: 'I can render a draft.', calls: [{ name: 'run_demo', args: { draft: true } }] }, { content: 'OK, no draft then.' });
    await page.getByLabel('Message').fill('render a draft');
    await page.getByLabel('Message').press('Enter');
    const approval = page.getByRole('group', { name: 'Waiting for your approval' });
    await expect.poll(() => approval.textContent(), { timeout: 10000 }).toContain('Render a quick draft video');
    await approval.getByRole('button', { name: "Don't" }).click();
    await expect.poll(() => page.locator('.chat-msg.assistant .chat-text').last().textContent(), { timeout: 10000 }).toBe('OK, no draft then.');
    expect(ui.runner.list().filter((j) => j.command === 'run')).toEqual([]);

    await page.reload();
    await expect.poll(() => page.locator('.chat-msg.user').count(), { timeout: 10000 }).toBe(2);
    expect(await page.locator('.chat-call.failed').textContent()).toContain('Render a quick draft video');
  });

  it('exports the chat and imports a chat file', async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export' }).click();
    const file = await (await download).path();
    const exported = parseChatExport(fs.readFileSync(file, 'utf8'));
    expect(exported.demo).toBe('demo-a');
    expect(exported.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['caption of intro: Hello there', 'render a draft']);

    const other = path.join(root, 'other-chat.json');
    fs.writeFileSync(other, JSON.stringify({ ...exported, messages: [{ role: 'user', content: 'from another machine' }] }));
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByLabel('Import a chat file').setInputFiles(other);
    await expect.poll(() => page.locator('.chat-msg.user').allTextContents(), { timeout: 10000 }).toEqual(['from another machine']);
  });
});
```

**Change 6:** `docs/ui.md`
Identifier: the block that starts near line 30 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right:** reserved for the chat of phase 2.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.
```
Replace with:
```markdown
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right, Chat:** talk with the model about the open demo (`« Chat` opens it). It reads the scenes and changes narrations, captions and pauses by itself; recording a scene, adding a scene and rendering the video wait for **Run it** or **Don't**. A message written instead counts as Don't. Each tool call shows as one line (✓ done, ✗ failed or not run); click it for the result. While it works, **Stop** cancels the answer and the job it started. **Thinking** lets the model think first (slower; its reasoning is folded above the answer); **Show browser** opens the browser window when it records or renders. The chat is kept per demo in this browser (IndexedDB), so it is still there after a reload; **Export** saves it as a JSON file, **Import** replaces the chat of the open demo with such a file, **Clear** deletes it. Clearing the site data of the browser deletes the chats too.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-browser.test.ts` ends with `Tests  8 passed (8)`. `grep -c "Right, Chat" docs/ui.md` prints `1`. `npm run check` shows no failed test and ends with `Tests  666 passed (666)`.

---

## Review gate (human)

Rebuild the interface (`npm run ui:build`), start `pdg ui` with your llama.cpp server running, open a demo and open the chat. Try:

1. A question ("what does the second scene say?") and a caption or narration change. The Scenes tab follows the change by itself.
2. "Record <scene> again so that ..." with Show browser on: the approval card appears; Run it records the scene, its output shows under the running tool, and Stop cancels it.
3. Reload the page: the chat is still there. Export it, Clear it, Import the file again.
4. Thinking on for one message: the answer is slower and a folded Thinking block shows the reasoning.

Report what felt slow or unclear, and which requests the model got wrong; those decide whether the tools or the system prompt need tuning before anything else is added.
