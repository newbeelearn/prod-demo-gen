# prd-demo-gen — UI-3 (the web interface: Preact, Zustand, Vite)

**Scope:** the frontend of `pdg ui`, built on the API of UI-2 (`docs/ui.md`). Phase 1 of the UI is complete with this step: everything of the authoring workflow can be done in the browser, and the CLI keeps working next to it. Needs UI-1 and UI-2.

**Layout:** three columns and a bottom bar. Left: the demos, and the scenes of the selected demo. Middle: five tabs for the selected demo: **Scenes** (one form per scene marker, saved with `pdg scene`; the recorded steps between them), **Spec** (the file as text, saved only when unchanged on disk), **Record & AI** (`author`, `codegen`, `propose`, `narrate`), **Run & preview** (`run`, `lint`, and the video, warnings and scenes of the last run), **Settings** (a form built from `pdg.config.schema.json`, for this demo or for all demos; empty fields are inherited). Right: a collapsed panel kept for the phase 2 chat. Bottom: the live output of the running job with Cancel, and the earlier jobs.

**Decisions:**

1. **A separate package in `ui/`** with its own `package.json`, so the CLI keeps its four runtime dependencies. Runtime: `preact` 11.3.0 and `zustand` 5.1.0; build: `vite` 8.4.1 and `typescript` 7.0.2 (the same as the root). No Vite plugin: TypeScript and Vite compile the JSX for Preact from `jsxImportSource` in `ui/tsconfig.json`.
2. **Zustand without React.** The store uses `zustand/vanilla` (`createStore`) and a ten-line `useApp(selector)` hook on Preact hooks, so no `react` alias or `preact/compat` is needed.
3. **The files stay the truth.** The interface keeps no data of its own (no IndexedDB needed in this phase): every view is loaded from the API, and changes on disk arrive through `/api/watch`. Edits that are not saved yet live only in the form.
4. **The pure logic is tested in the root test suite** (`ui/src/lib/`: settings form, scene changes), and one browser test drives the built interface against a real server. `ui/dist/` is built, not committed.

**Not in this step:** the phase 2 chat; the commands that stay CLI only (calibrate, verify-sync, eval, author-probe, tts-check, doctor, llm-check, observe, brief, the single stages).

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order, after UI-1 and UI-2. The test counts assume the end-to-end tests run, as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with UI-1 and UI-2 applied, installing, building and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: the ui package

**Context:** A separate npm package for the interface. `npm --prefix ui install` writes `ui/package-lock.json` (commit it). The root gets `npm run ui:build` and `npm run ui:dev`; `ui/dist/` is ignored by git.
**Target Files:** `ui/package.json` (new), `ui/tsconfig.json` (new), `ui/vite.config.ts` (new), `ui/index.html` (new), `ui/src/vite-env.d.ts` (new), `package.json`, `.gitignore`

**Change 1:** `ui/package.json`
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "name": "pdg-ui",
  "version": "0.1.0",
  "private": true,
  "description": "Web interface of pdg (served by pdg ui)",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "preact": "11.3.0",
    "zustand": "5.1.0"
  },
  "devDependencies": {
    "typescript": "7.0.2",
    "vite": "8.4.1"
  }
}
```

**Change 2:** `ui/tsconfig.json`
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "jsxImportSource": "preact",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "isolatedModules": true,
    "types": []
  },
  "include": ["src"]
}
```

**Change 3:** `ui/vite.config.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { defineConfig } from 'vite';

// pdg ui serves dist/. For live reloading while working on the interface:
// start "node bin/pdg.js ui" in the repository, then "npm run dev" here and open http://localhost:5173/.
export default defineConfig({
  base: '/',
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4321',
        changeOrigin: true,
        // pdg ui refuses other origins; the dev server is our own page, so drop its Origin header
        configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
      },
    },
  },
});
```

**Change 4:** `ui/index.html`
Identifier: whole file
Instruction: create the file with exactly this content.
```
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>pdg</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

**Change 5:** `ui/src/vite-env.d.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
/// <reference types="vite/client" />
```

**Change 6:** `package.json`
Identifier: the block that starts near line 11 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```json
    "typecheck": "tsc --noEmit",
    "check": "tsc --noEmit && vitest run",
    "pdg": "tsx src/cli.ts"
  },
  "dependencies": {
```
Replace with:
```json
    "typecheck": "tsc --noEmit",
    "check": "tsc --noEmit && vitest run",
    "pdg": "tsx src/cli.ts",
    "ui:build": "npm --prefix ui run build",
    "ui:dev": "npm --prefix ui run dev"
  },
  "dependencies": {
```

**Change 7:** `.gitignore`
Identifier: the block that starts near line 4 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
auth/
.build/
test-results/
playwright-report/
```
Replace with:
```
auth/
.build/
ui/dist/
test-results/
playwright-report/
```

**Change 8:** install the packages of the interface
Instruction: run exactly this command from the repository root:
```
npm --prefix ui install
```

**Verify:** `node -p "require('./ui/node_modules/preact/package.json').version"` prints `11.3.0`. `node -p "require('./ui/node_modules/zustand/package.json').version"` prints `5.1.0`. `ls ui/package-lock.json` prints `ui/package-lock.json`.

---

## Prompt 2: settings form and scene change logic

**Context:** Pure functions without DOM or Preact: `settings.ts` turns the JSON schema into form fields and edits settings objects by path; `format.ts` has the small text helpers and `sceneChange`, which turns an edited scene form into the body of `POST /api/demos/<demo>/scenes/<id>`. They are tested in the root test suite.
**Target Files:** `ui/src/lib/settings.ts` (new), `ui/src/lib/format.ts` (new), `tests/ui-lib.test.ts` (new)

**Change 1:** `ui/src/lib/settings.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
// Turns the JSON schema of the settings into form fields, and edits settings objects by path.
// Pure functions: no DOM, no Preact (tested in tests/ui-lib.test.ts).

export interface SchemaNode {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  additionalProperties?: unknown;
  items?: SchemaNode;
  enum?: unknown[];
  const?: unknown;
  anyOf?: SchemaNode[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
}

export type FieldKind = 'string' | 'number' | 'integer' | 'boolean' | 'enum' | 'lines' | 'json';

export interface SettingField {
  path: string;
  group: string;
  kind: FieldKind;
  description: string;
  options: string[];
  defaultValue: unknown;
  min: number | null;
  max: number | null;
}

export type Settings = Record<string, unknown>;

function kindOf(node: SchemaNode): FieldKind {
  if (node.enum !== undefined && node.enum.every((v) => typeof v === 'string')) return 'enum';
  if (node.const !== undefined && typeof node.const === 'string') return 'enum';
  if (node.type === 'string') return 'string';
  if (node.type === 'integer') return 'integer';
  if (node.type === 'number') return 'number';
  if (node.type === 'boolean') return 'boolean';
  if (node.type === 'array' && node.items?.type === 'string' && node.items.enum === undefined) return 'lines';
  return 'json';
}

export function settingFields(schema: SchemaNode): SettingField[] {
  const out: SettingField[] = [];
  const walk = (node: SchemaNode, prefix: string): void => {
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      if (prefix === '' && key === '$schema') continue;
      const path = prefix === '' ? key : `${prefix}.${key}`;
      if (child.type === 'object' && child.properties !== undefined && Object.keys(child.properties).length > 0) {
        walk(child, path);
        continue;
      }
      const kind = kindOf(child);
      out.push({
        path,
        group: prefix === '' ? 'general' : prefix,
        kind,
        description: child.description ?? '',
        options: kind === 'enum' ? ((child.enum ?? [child.const]) as string[]) : [],
        defaultValue: child.default,
        min: child.minimum ?? child.exclusiveMinimum ?? null,
        max: child.maximum ?? null,
      });
    }
  };
  walk(schema, '');
  return out;
}

export function getPath(obj: unknown, path: string): unknown {
  let node = obj;
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
    node = (node as Settings)[part];
  }
  return node;
}

export function setPath(obj: Settings, path: string, value: unknown): Settings {
  const [head, ...rest] = path.split('.');
  if (rest.length === 0) return { ...obj, [head]: value };
  const child = obj[head];
  const base = typeof child === 'object' && child !== null && !Array.isArray(child) ? (child as Settings) : {};
  return { ...obj, [head]: setPath(base, rest.join('.'), value) };
}

export function unsetPath(obj: Settings, path: string): Settings {
  const [head, ...rest] = path.split('.');
  if (!(head in obj)) return obj;
  const { [head]: child, ...others } = obj;
  if (rest.length === 0) return others;
  if (typeof child !== 'object' || child === null || Array.isArray(child)) return obj;
  const next = unsetPath(child as Settings, rest.join('.'));
  return Object.keys(next).length === 0 ? others : { ...others, [head]: next };
}

export function formatValue(field: SettingField, value: unknown): string {
  if (value === undefined) return '';
  if (field.kind === 'lines' && Array.isArray(value)) return value.join('\n');
  if (field.kind === 'json') return JSON.stringify(value, null, 2);
  return String(value);
}

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

export function parseInput(field: SettingField, text: string): Parsed {
  switch (field.kind) {
    case 'string':
    case 'enum':
      return { ok: true, value: text };
    case 'boolean':
      return text === 'true' || text === 'false' ? { ok: true, value: text === 'true' } : { ok: false, error: 'choose true or false' };
    case 'integer':
    case 'number': {
      const n = Number(text);
      if (text.trim() === '' || !Number.isFinite(n)) return { ok: false, error: 'enter a number' };
      if (field.kind === 'integer' && !Number.isInteger(n)) return { ok: false, error: 'enter a whole number' };
      if (field.min !== null && n < field.min) return { ok: false, error: `must be at least ${field.min}` };
      if (field.max !== null && n > field.max) return { ok: false, error: `must be at most ${field.max}` };
      return { ok: true, value: n };
    }
    case 'lines':
      return { ok: true, value: text.split('\n') };
    case 'json':
      try {
        return { ok: true, value: JSON.parse(text) };
      } catch {
        return { ok: false, error: 'not valid JSON' };
      }
  }
}

export function matchesFilter(field: SettingField, filter: string): boolean {
  const f = filter.trim().toLowerCase();
  return f === '' || field.path.toLowerCase().includes(f) || field.description.toLowerCase().includes(f);
}
```

**Change 2:** `ui/src/lib/format.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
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
  before: { id: string; narration: string | null; caption?: string; tts?: string; padMs?: number; offsetMs?: number; ai?: string },
  after: { id: string; narration: string; caption: string; tts: string; padMs: string; offsetMs: string; ai: string },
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
  for (const key of ['caption', 'tts', 'ai'] as const) {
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

**Change 3:** `tests/ui-lib.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { renderConfigSchema } from '../src/config-docs';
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
    const same = { id: 'intro', narration: 'Hi.', caption: 'Hello', tts: '', padMs: '300', offsetMs: '', ai: '' };
    expect(sceneChange(before, same)).toEqual({ change: {}, error: null });
    expect(sceneChange(before, { ...same, narration: 'Hello there.', caption: '', padMs: '', ai: 'greet' })).toEqual({
      change: { narration: 'Hello there.', ai: 'greet', clear: ['caption', 'padMs'] },
      error: null,
    });
    expect(sceneChange(before, { ...same, narration: '  ', id: 'start' }).change).toEqual({ rename: 'start', silent: true });
    expect(sceneChange(before, { ...same, id: 'Bad Id' }).error).toMatch(/kebab-case/);
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-lib.test.ts` ends with `Tests  6 passed (6)`.

---

## Prompt 3: API client and store

**Context:** `api.ts` mirrors the API of `docs/ui.md` (types and one function per endpoint). `store.ts` holds the state of the interface in a Zustand store with the `useApp` hook, and the actions: load demos, select a demo, start, follow and cancel jobs (server-sent events), and react to `/api/watch` (reload a spec, or flag it when the Spec tab has unsaved edits).
**Target Files:** `ui/src/api.ts` (new), `ui/src/store.ts` (new)

**Change 1:** `ui/src/api.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
// Types and calls of the pdg ui API (docs/ui.md).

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

export type Placement = { kind: 'append' } | { kind: 'after'; scene: string } | { kind: 'replace'; scene: string };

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

export const api = {
  demos: () => call<DemoSummary[]>('GET', '/api/demos'),
  demo: (demo: string) => call<DemoDetail>('GET', `/api/demos/${enc(demo)}`),
  saveSpec: (demo: string, text: string, basedOn: string) =>
    call<{ fileHash: string }>('PUT', `/api/demos/${enc(demo)}/spec`, { text, basedOn }),
  editScene: (demo: string, id: string, change: Record<string, unknown>) =>
    call<{ result: unknown; detail: DemoDetail }>('POST', `/api/demos/${enc(demo)}/scenes/${enc(id)}`, change),
  preview: (demo: string) => call<{ preview: PreviewData | null }>('GET', `/api/demos/${enc(demo)}/preview`),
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

**Change 2:** `ui/src/store.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { useEffect, useReducer, useRef } from 'preact/hooks';
import { createStore } from 'zustand/vanilla';
import { api, type DemoDetail, type DemoSummary, type JobInfo } from './api';

export type Tab = 'scenes' | 'spec' | 'settings' | 'ai' | 'run';

export interface Notice {
  kind: 'error' | 'info';
  text: string;
}

export interface AppState {
  demos: DemoSummary[];
  selected: string | null;
  detail: DemoDetail | null;
  tab: Tab;
  current: JobInfo | null;
  jobs: JobInfo[];
  viewedJob: string | null;
  jobLines: string[];
  logOpen: boolean;
  notice: Notice | null;
  specChangedOnDisk: boolean;
  specDirty: boolean;
  previewVersion: number;
  configVersion: number;
}

export const store = createStore<AppState>(() => ({
  demos: [],
  selected: null,
  detail: null,
  tab: 'scenes',
  current: null,
  jobs: [],
  viewedJob: null,
  jobLines: [],
  logOpen: false,
  notice: null,
  specChangedOnDisk: false,
  specDirty: false,
  previewVersion: 0,
  configVersion: 0,
}));

// Re-renders the component only when the selected value changes (compared with Object.is).
export function useApp<T>(selector: (state: AppState) => T): T {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const value = selector(store.getState());
  const latest = useRef({ selector, value });
  latest.current = { selector, value };
  useEffect(
    () =>
      store.subscribe((state) => {
        if (!Object.is(latest.current.selector(state), latest.current.value)) rerender(0);
      }),
    [],
  );
  return value;
}

const set = store.setState;
const get = store.getState;

export function showError(e: unknown): void {
  set({ notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } });
}

export function showInfo(text: string): void {
  set({ notice: { kind: 'info', text } });
}

export async function loadDemos(): Promise<void> {
  try {
    set({ demos: await api.demos() });
  } catch (e) {
    showError(e);
  }
}

export async function reloadDetail(): Promise<void> {
  const demo = get().selected;
  if (demo === null) return;
  try {
    const detail = await api.demo(demo);
    if (get().selected === demo) set({ detail, specChangedOnDisk: false });
  } catch (e) {
    set({ detail: null });
    showError(e);
  }
}

export async function selectDemo(demo: string | null): Promise<void> {
  set({ selected: demo, detail: null, specChangedOnDisk: false, specDirty: false, notice: null });
  if (demo !== null) {
    window.location.hash = `#/${demo}`;
    await reloadDetail();
  } else {
    window.location.hash = '';
  }
}

export function setTab(tab: Tab): void {
  set({ tab });
}

export function setDetail(detail: DemoDetail): void {
  set({ detail, specChangedOnDisk: false });
}

export function setSpecDirty(dirty: boolean): void {
  if (get().specDirty !== dirty) set({ specDirty: dirty });
}

async function specChangedOnDisk(demo: string): Promise<void> {
  try {
    const fresh = await api.demo(demo);
    if (get().selected !== demo || fresh.fileHash === get().detail?.fileHash) return;
    if (get().specDirty) set({ specChangedOnDisk: true });
    else set({ detail: fresh });
  } catch (e) {
    showError(e);
  }
}

let jobSource: EventSource | null = null;

export function viewJob(id: string): void {
  jobSource?.close();
  set({ viewedJob: id, jobLines: [], logOpen: true });
  const source = new EventSource(`/api/jobs/${encodeURIComponent(id)}/events`);
  jobSource = source;
  source.addEventListener('line', (event) => {
    if (get().viewedJob !== id) return;
    const lines = [...get().jobLines, JSON.parse((event as MessageEvent).data) as string];
    set({ jobLines: lines.length > 5000 ? lines.slice(-5000) : lines });
  });
  source.addEventListener('end', () => source.close());
  source.onerror = () => source.close();
}

export async function refreshJobs(): Promise<void> {
  try {
    const { current, jobs } = await api.jobs();
    set({ current, jobs });
  } catch (e) {
    showError(e);
  }
}

export async function startJob(command: string, options: Record<string, unknown>): Promise<JobInfo | null> {
  try {
    const job = await api.startJob(command, options);
    set({ current: job, notice: null });
    viewJob(job.id);
    await refreshJobs();
    return job;
  } catch (e) {
    showError(e);
    return null;
  }
}

export async function cancelJob(id: string): Promise<void> {
  try {
    await api.cancelJob(id);
  } catch (e) {
    showError(e);
  }
}

export function toggleLog(open?: boolean): void {
  set({ logOpen: open ?? !get().logOpen });
}

async function jobEnded(job: JobInfo): Promise<void> {
  await refreshJobs();
  if (job.command === 'new' && job.state === 'done') {
    await loadDemos();
    await selectDemo(job.demo);
    return;
  }
  if (job.demo !== null && job.demo === get().selected) {
    await reloadDetail();
    set({ previewVersion: get().previewVersion + 1 });
  }
  await loadDemos();
  if (job.state === 'failed') showError(`${job.command} failed: ${job.error ?? `exit code ${job.exitCode}`}`);
  else if (job.state === 'done') showInfo(`${job.command} finished`);
}

export function connectWatch(): () => void {
  const source = new EventSource('/api/watch');
  source.addEventListener('change', (event) => {
    const change = JSON.parse((event as MessageEvent).data) as { kind: 'spec' | 'config'; demo: string | null };
    if (change.kind === 'config') {
      set({ configVersion: get().configVersion + 1 });
      return;
    }
    void loadDemos();
    if (change.demo !== null && change.demo === get().selected) void specChangedOnDisk(change.demo);
  });
  source.addEventListener('job', (event) => {
    const job = JSON.parse((event as MessageEvent).data) as JobInfo;
    if (job.state === 'running') set({ current: job });
    else {
      if (get().current?.id === job.id) set({ current: null });
      void jobEnded(job);
    }
  });
  return () => source.close();
}

export async function startApp(): Promise<void> {
  await Promise.all([loadDemos(), refreshJobs()]);
  const fromHash = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  const demos = get().demos;
  const first = demos.find((d) => d.name === fromHash) ?? null;
  if (first !== null) await selectDemo(first.name);
  const current = get().current;
  if (current !== null) viewJob(current.id);
}
```

**Verify:** `npm --prefix ui run typecheck` ends without any line containing `error`.

---

## Prompt 4: side panels

**Context:** The demo list with the new-demo form and the scenes of the selected demo; the placeholder of the chat panel; the output bar of the jobs; the picker for where new steps go.
**Target Files:** `ui/src/components/Sidebar.tsx` (new), `ui/src/components/ChatPanel.tsx` (new), `ui/src/components/JobLog.tsx` (new), `ui/src/components/Placement.tsx` (new)

**Change 1:** `ui/src/components/Sidebar.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useState } from 'preact/hooks';
import { isKebab } from '../lib/format';
import { selectDemo, setTab, startJob, useApp } from '../store';

function NewDemoForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('http://localhost:3000/');
  const busy = useApp((s) => s.current !== null);
  const valid = isKebab(name) && /^(https?|file):\/\/\S+$/.test(url);
  return (
    <form
      class="new-demo"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        void startJob('new', { demo: name, url }).then((job) => job !== null && onDone());
      }}
    >
      <label>
        Name
        <input value={name} placeholder="my-demo" onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <label>
        Start URL
        <input value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
      </label>
      {name !== '' && !isKebab(name) && <p class="error-text">Use kebab-case: lowercase letters, digits and dashes.</p>}
      <div class="row">
        <button type="submit" disabled={!valid || busy}>
          Create
        </button>
        <button type="button" class="link" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Sidebar() {
  const demos = useApp((s) => s.demos);
  const selected = useApp((s) => s.selected);
  const detail = useApp((s) => s.detail);
  const [adding, setAdding] = useState(false);
  return (
    <nav class="sidebar" aria-label="Demos">
      <div class="sidebar-head">
        <h2>Demos</h2>
        <button type="button" class="small" onClick={() => setAdding(!adding)}>
          + New
        </button>
      </div>
      {adding && <NewDemoForm onDone={() => setAdding(false)} />}
      <ul class="demo-list">
        {demos.map((d) => (
          <li>
            <button type="button" class={d.name === selected ? 'demo active' : 'demo'} onClick={() => void selectDemo(d.name)}>
              {d.name}
              {d.video !== null && <span class="badge">video</span>}
            </button>
            {d.name === selected && detail !== null && (
              <ul class="scene-list">
                {detail.scenes.map((s) => (
                  <li>
                    <a
                      href={`#scene-${s.id}`}
                      onClick={() => setTab('scenes')}
                      class={s.fields !== null && s.fields.narration === null ? 'muted' : ''}
                    >
                      {s.id}
                    </a>
                  </li>
                ))}
                {detail.scenes.length === 0 && <li class="muted">no scenes yet</li>}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <button type="button" class="link settings-link" onClick={() => setTab('settings')}>
        Settings
      </button>
    </nav>
  );
}
```

**Change 2:** `ui/src/components/ChatPanel.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useState } from 'preact/hooks';

// Reserved for the phase 2 chat with the model.
export function ChatPanel() {
  const [open, setOpen] = useState(false);
  return (
    <aside class={open ? 'chat open' : 'chat'} aria-label="Chat">
      <button type="button" class="link" onClick={() => setOpen(!open)}>
        {open ? 'Hide chat »' : '« Chat'}
      </button>
      {open && <p class="muted">The chat with the model comes in phase 2. Everything it does will go through the same actions as the buttons in the middle.</p>}
    </aside>
  );
}
```

**Change 3:** `ui/src/components/JobLog.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useEffect, useRef, useState } from 'preact/hooks';
import { duration, jobTitle } from '../lib/format';
import { cancelJob, toggleLog, useApp, viewJob } from '../store';

export function JobLog() {
  const open = useApp((s) => s.logOpen);
  const current = useApp((s) => s.current);
  const jobs = useApp((s) => s.jobs);
  const viewed = useApp((s) => s.viewedJob);
  const lines = useApp((s) => s.jobLines);
  const [, tick] = useState(0);
  const pre = useRef<HTMLPreElement>(null);
  const job = jobs.find((j) => j.id === viewed) ?? (current !== null && current.id === viewed ? current : null);

  useEffect(() => {
    if (current === null) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [current?.id]);
  useEffect(() => {
    const el = pre.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [lines.length, open]);

  return (
    <footer class={open ? 'joblog open' : 'joblog'}>
      <div class="joblog-head">
        <button type="button" class="link" onClick={() => toggleLog()}>
          {open ? '▾ Output' : '▸ Output'}
        </button>
        {current !== null ? (
          <span class="running">
            running: {jobTitle(current)} ({duration(current.startedAt, null)})
            <button type="button" class="danger small" onClick={() => void cancelJob(current.id)}>
              Cancel
            </button>
          </span>
        ) : (
          <span class="muted">no job running</span>
        )}
        <span class="spacer" />
        {jobs.length > 0 && (
          <select aria-label="Job" value={viewed ?? ''} onChange={(e) => viewJob(e.currentTarget.value)}>
            {viewed === null && <option value="">earlier jobs</option>}
            {jobs.map((j) => (
              <option value={j.id}>
                {jobTitle(j)}: {j.state} ({duration(j.startedAt, j.endedAt)})
              </option>
            ))}
          </select>
        )}
      </div>
      {open && (
        <div class="joblog-body">
          {job !== null && job.state !== 'running' && (
            <p class={job.state === 'done' ? 'muted' : 'error-text'}>
              {job.state === 'done' ? 'finished' : job.state}
              {job.error !== null ? `: ${job.error}` : ''}
            </p>
          )}
          <pre ref={pre}>{lines.join('\n')}</pre>
          {job !== null && job.result !== null && job.result !== undefined && (
            <details>
              <summary>Result (JSON)</summary>
              <pre>{JSON.stringify(job.result, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
    </footer>
  );
}
```

**Change 4:** `ui/src/components/Placement.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import type { Placement } from '../api';

export function PlacementPicker({
  value,
  scenes,
  onChange,
}: {
  value: Placement;
  scenes: string[];
  onChange: (p: Placement) => void;
}) {
  const scene = value.kind === 'append' ? (scenes[scenes.length - 1] ?? '') : value.scene;
  return (
    <div class="row">
      <label>
        Put the new steps
        <select
          value={value.kind}
          onChange={(e) => {
            const kind = e.currentTarget.value as Placement['kind'];
            onChange(kind === 'append' ? { kind } : { kind, scene });
          }}
        >
          <option value="append">at the end</option>
          <option value="after" disabled={scenes.length === 0}>
            after the scene
          </option>
          <option value="replace" disabled={scenes.length === 0}>
            instead of the steps of the scene
          </option>
        </select>
      </label>
      {value.kind !== 'append' && (
        <select aria-label="Scene" value={value.scene} onChange={(e) => onChange({ kind: value.kind, scene: e.currentTarget.value })}>
          {scenes.map((s) => (
            <option value={s}>{s}</option>
          ))}
        </select>
      )}
    </div>
  );
}
```

**Verify:** `npm --prefix ui run typecheck` ends without any line containing `error`.

---

## Prompt 5: editing tabs

**Context:** Scenes (a form per marker, saved through the API with `pdg scene`), Spec (raw text, saved with the `fileHash` it started from) and Settings (the schema form, for one demo or for all demos).
**Target Files:** `ui/src/components/ScenesTab.tsx` (new), `ui/src/components/SpecTab.tsx` (new), `ui/src/components/SettingsTab.tsx` (new)

**Change 1:** `ui/src/components/ScenesTab.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useState } from 'preact/hooks';
import { api, type SceneEntry } from '../api';
import { sceneChange } from '../lib/format';
import { setDetail, setTab, showError, showInfo, useApp } from '../store';

interface Draft {
  id: string;
  narration: string;
  caption: string;
  tts: string;
  padMs: string;
  offsetMs: string;
  ai: string;
}

function draftOf(scene: SceneEntry): Draft {
  const f = scene.fields;
  return {
    id: scene.id,
    narration: f?.narration ?? '',
    caption: f?.caption ?? '',
    tts: f?.tts ?? '',
    padMs: f?.padMs === undefined ? '' : String(f.padMs),
    offsetMs: f?.offsetMs === undefined ? '' : String(f.offsetMs),
    ai: f?.ai ?? '',
  };
}

function SceneCard({ demo, scene, locked }: { demo: string; scene: SceneEntry; locked: boolean }) {
  const [draft, setDraft] = useState<Draft>(draftOf(scene));
  const [saving, setSaving] = useState(false);
  const original = draftOf(scene);
  const dirty = JSON.stringify(draft) !== JSON.stringify(original);
  const field = (key: keyof Draft) => ({
    value: draft[key],
    disabled: locked || saving,
    onInput: (e: Event) => setDraft({ ...draft, [key]: (e.currentTarget as HTMLInputElement).value }),
  });

  if (!scene.editable || scene.fields === null) {
    return (
      <article class="scene" id={`scene-${scene.id}`}>
        <h3>{scene.id}</h3>
        <p class="muted">{scene.reason}</p>
        <button type="button" onClick={() => setTab('spec')}>
          Edit in the spec
        </button>
      </article>
    );
  }

  const send = async (change: Record<string, unknown>, message: string): Promise<void> => {
    setSaving(true);
    try {
      const { detail } = await api.editScene(demo, scene.id, change);
      setDetail(detail);
      showInfo(message);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const save = (): void => {
    const { change, error } = sceneChange(scene.fields!, draft);
    if (error !== null) return showError(error);
    if (Object.keys(change).length === 0) return;
    void send(change, `scene ${scene.id} saved`);
  };

  return (
    <article class="scene" id={`scene-${scene.id}`}>
      <div class="scene-head">
        <input class="scene-id" aria-label="Scene id" {...field('id')} />
        <span class="muted">line {scene.line}</span>
      </div>
      <label>
        Narration <span class="muted">(empty: silent scene)</span>
        <textarea rows={2} {...field('narration')} />
      </label>
      <div class="grid">
        <label>
          Caption <span class="muted">(when it differs)</span>
          <input {...field('caption')} />
        </label>
        <label>
          Spoken text <span class="muted">(tts)</span>
          <input {...field('tts')} />
        </label>
        <label>
          Pause after, ms
          <input inputMode="numeric" {...field('padMs')} />
        </label>
        <label>
          Delay before, ms
          <input inputMode="numeric" {...field('offsetMs')} />
        </label>
      </div>
      <label>
        Hint for the AI
        <input {...field('ai')} />
      </label>
      <div class="row">
        <button type="button" disabled={!dirty || locked || saving} onClick={save}>
          Save
        </button>
        <button type="button" class="link" disabled={!dirty || saving} onClick={() => setDraft(original)}>
          Undo changes
        </button>
        <span class="spacer" />
        <button
          type="button"
          class="danger"
          disabled={locked || saving}
          onClick={() => {
            if (window.confirm(`Remove the marker of scene ${scene.id}? Its steps join the scene before it.`)) {
              void send({ remove: true }, `scene ${scene.id} removed`);
            }
          }}
        >
          Remove marker
        </button>
      </div>
    </article>
  );
}

export function ScenesTab() {
  const detail = useApp((s) => s.detail);
  const current = useApp((s) => s.current);
  if (detail === null) return <p class="muted">Loading…</p>;
  if (detail.parseError !== null) {
    return (
      <div>
        <p class="error-text">{detail.parseError}</p>
        <button type="button" onClick={() => setTab('spec')}>
          Fix it in the spec
        </button>
      </div>
    );
  }
  const locked = current !== null && current.demo === detail.name;
  const scenes = new Map(detail.scenes.map((s) => [s.id, s]));
  return (
    <div class="scenes">
      {locked && <p class="muted">A {current!.command} job is running for this demo; editing is paused until it ends.</p>}
      {detail.scenes.length === 0 && (
        <p class="muted">
          No scene markers yet. Record steps under Record &amp; AI, then let the model propose scenes, or add markers in the spec.
        </p>
      )}
      {detail.items.map((item) => {
        const scene = item.markerId === null ? undefined : scenes.get(item.markerId);
        if (scene !== undefined) {
          return <SceneCard key={`${scene.id}:${JSON.stringify(scene.fields)}`} demo={detail.name} scene={scene} locked={locked} />;
        }
        return (
          <div class="step" title={item.text}>
            <span class="muted">{item.line}</span> {item.summary}
            {item.warning !== undefined && <span class="error-text"> {item.warning}</span>}
          </div>
        );
      })}
    </div>
  );
}
```

**Change 2:** `ui/src/components/SpecTab.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from '../api';
import { reloadDetail, setSpecDirty, showError, showInfo, store, useApp } from '../store';

export function SpecTab() {
  const detail = useApp((s) => s.detail);
  const changedOnDisk = useApp((s) => s.specChangedOnDisk);
  const current = useApp((s) => s.current);
  const [text, setText] = useState(detail?.text ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setText(detail?.text ?? '');
  }, [detail?.fileHash]);

  const dirty = detail !== null && text !== detail.text;
  useEffect(() => {
    setSpecDirty(dirty);
    return () => setSpecDirty(false);
  }, [dirty]);

  if (detail === null) return <p class="muted">Loading…</p>;
  const locked = current !== null && current.demo === detail.name;

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await api.saveSpec(detail.name, text, detail.fileHash);
      store.setState({ specDirty: false });
      await reloadDetail();
      showInfo('spec saved');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.body.fileHash !== undefined) store.setState({ specChangedOnDisk: true });
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="spec">
      <p class="muted">{detail.file}</p>
      {detail.parseError !== null && <p class="error-text">{detail.parseError}</p>}
      {changedOnDisk && (
        <div class="notice error">
          <span>The spec changed on disk while you were editing it.</span>
          <button
            type="button"
            onClick={() => {
              store.setState({ specDirty: false });
              void reloadDetail();
            }}
          >
            Load the file from disk (drop my edits)
          </button>
        </div>
      )}
      <textarea class="code" spellcheck={false} value={text} disabled={locked} onInput={(e) => setText(e.currentTarget.value)} />
      <div class="row">
        <button type="button" disabled={!dirty || saving || locked || changedOnDisk} onClick={() => void save()}>
          Save
        </button>
        <button type="button" class="link" disabled={!dirty || saving} onClick={() => setText(detail.text)}>
          Undo changes
        </button>
      </div>
    </div>
  );
}
```

**Change 3:** `ui/src/components/SettingsTab.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, type ConfigData } from '../api';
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
  type Settings,
} from '../lib/settings';
import { showError, showInfo, useApp } from '../store';

function FieldInput({
  field,
  own,
  effective,
  onChange,
  onReset,
}: {
  field: SettingField;
  own: unknown;
  effective: unknown;
  onChange: (value: unknown) => void;
  onReset: () => void;
}) {
  const [text, setText] = useState(formatValue(field, own));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(formatValue(field, own));
    setError(null);
  }, [JSON.stringify(own)]);

  const commit = (value: string): void => {
    setText(value);
    if (value === '') {
      setError(null);
      onReset();
      return;
    }
    const parsed = parseInput(field, value);
    if (parsed.ok) {
      setError(null);
      onChange(parsed.value);
    } else setError(parsed.error);
  };
  const placeholder = formatValue(field, effective);
  const set = own !== undefined;
  const id = `setting-${field.path}`;

  let input;
  if (field.kind === 'boolean' || field.kind === 'enum') {
    const options = field.kind === 'boolean' ? ['true', 'false'] : field.options;
    input = (
      <select id={id} value={text} onChange={(e) => commit(e.currentTarget.value)}>
        <option value="">inherited ({placeholder})</option>
        {options.map((o) => (
          <option value={o}>{o}</option>
        ))}
      </select>
    );
  } else if (field.kind === 'lines' || field.kind === 'json') {
    input = (
      <textarea id={id} class="code" rows={Math.min(8, Math.max(2, placeholder.split('\n').length))} value={text} placeholder={placeholder} onInput={(e) => commit(e.currentTarget.value)} />
    );
  } else {
    input = <input id={id} value={text} placeholder={placeholder} onInput={(e) => commit(e.currentTarget.value)} />;
  }

  return (
    <div class={set ? 'setting set' : 'setting'}>
      <label for={id}>
        <code>{field.path}</code>
        {set && (
          <button type="button" class="link small" onClick={onReset}>
            reset
          </button>
        )}
      </label>
      {input}
      <p class="muted">{field.description}</p>
      {error !== null && <p class="error-text">{error}</p>}
    </div>
  );
}

export function SettingsTab() {
  const selected = useApp((s) => s.selected);
  const configVersion = useApp((s) => s.configVersion);
  const [scope, setScope] = useState<'demo' | 'global'>(selected === null ? 'global' : 'demo');
  const [schema, setSchema] = useState<SchemaNode | null>(null);
  const [data, setData] = useState<ConfigData | null>(null);
  const [draft, setDraft] = useState<Settings>({});
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const effectiveScope = selected === null ? 'global' : scope;

  useEffect(() => {
    api.schema().then((s) => setSchema(s as SchemaNode), showError);
  }, []);
  useEffect(() => {
    api.config(selected).then((d) => {
      setData(d);
      setDraft((effectiveScope === 'global' ? d.global : d.demo) ?? {});
    }, showError);
  }, [selected, effectiveScope, configVersion]);

  const fields = useMemo(() => (schema === null ? [] : settingFields(schema)), [schema]);
  if (schema === null || data === null) return <p class="muted">Loading…</p>;
  if (data.error !== null) return <p class="error-text">{data.error}</p>;

  const saved = (effectiveScope === 'global' ? data.global : data.demo) ?? {};
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const shown = fields.filter((f) => matchesFilter(f, filter));
  const groups = [...new Set(shown.map((f) => f.group))];

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const next = await api.saveConfig(effectiveScope, selected, draft);
      setData(next);
      setDraft((effectiveScope === 'global' ? next.global : next.demo) ?? {});
      showInfo(effectiveScope === 'global' ? 'pdg.config.json saved' : `demos/${selected}/demo.config.json saved`);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="settings">
      <div class="row sticky">
        {selected !== null && (
          <select value={scope} onChange={(e) => setScope(e.currentTarget.value as 'demo' | 'global')} aria-label="Which settings">
            <option value="demo">This demo ({selected})</option>
            <option value="global">All demos (pdg.config.json)</option>
          </select>
        )}
        <input class="grow" placeholder="Filter settings" value={filter} onInput={(e) => setFilter(e.currentTarget.value)} />
        <button type="button" disabled={!dirty || saving} onClick={() => void save()}>
          Save
        </button>
        <button type="button" class="link" disabled={!dirty || saving} onClick={() => setDraft(saved)}>
          Undo changes
        </button>
      </div>
      <p class="muted">Empty fields are inherited; the grey value is what the demo uses now. Only the values you set are written to the file.</p>
      {groups.map((group) => (
        <details open={filter !== '' || group === 'general'}>
          <summary>{group}</summary>
          {shown
            .filter((f) => f.group === group)
            .map((f) => (
              <FieldInput
                key={f.path}
                field={f}
                own={getPath(draft, f.path)}
                effective={getPath(data.effective, f.path)}
                onChange={(value) => setDraft(setPath(draft, f.path, value))}
                onReset={() => setDraft(unsetPath(draft, f.path))}
              />
            ))}
        </details>
      ))}
    </div>
  );
}
```

**Verify:** `npm --prefix ui run typecheck` ends without any line containing `error`.

---

## Prompt 6: action tabs, layout and build

**Context:** Record & AI and Run & preview, the layout (`App.tsx`), the entry point and the styles. After this prompt the interface builds.
**Target Files:** `ui/src/components/AiTab.tsx` (new), `ui/src/components/RunTab.tsx` (new), `ui/src/components/App.tsx` (new), `ui/src/main.tsx` (new), `ui/src/styles.css` (new)

**Change 1:** `ui/src/components/AiTab.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useState } from 'preact/hooks';
import type { Placement } from '../api';
import { goalsFromText } from '../lib/format';
import { startJob, useApp } from '../store';
import { PlacementPicker } from './Placement';

const LEVELS = ['steps', 'hint', 'text', 'facts', 'images'];

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} /> {label}
    </label>
  );
}

function optional(text: string): string | undefined {
  return text.trim() === '' ? undefined : text.trim();
}

export function AiTab() {
  const detail = useApp((s) => s.detail);
  const busy = useApp((s) => s.current !== null);
  const [goals, setGoals] = useState('');
  const [url, setUrl] = useState('');
  const [placement, setPlacement] = useState<Placement>({ kind: 'append' });
  const [steps, setSteps] = useState('');
  const [vision, setVision] = useState(false);
  const [headed, setHeaded] = useState(true);
  const [dryRun, setDryRun] = useState(false);
  const [narrateAfter, setNarrateAfter] = useState(false);
  const [loadStorage, setLoadStorage] = useState('');
  const [saveStorage, setSaveStorage] = useState('');
  const [level, setLevel] = useState('');
  const [samples, setSamples] = useState('1');
  const [regenerate, setRegenerate] = useState<string[]>([]);
  const [rewrite, setRewrite] = useState(false);
  if (detail === null) return <p class="muted">Loading…</p>;

  const demo = detail.name;
  const scenes = detail.scenes.map((s) => s.id);
  // without a placement, a spec that already has steps would make the command ask in the terminal
  const where = { placement };
  const goalList = goalsFromText(goals);
  const stepCount = steps.trim() === '' ? undefined : Number(steps);

  return (
    <div class="ai">
      <section class="card">
        <h3>Let the model operate the page (author)</h3>
        <p class="muted">One goal per line; each goal becomes a scene. Write the end state into the goal, for example "set the date range from September 1 to September 30".</p>
        <textarea rows={4} value={goals} placeholder="open the Countries filter and search for united" onInput={(e) => setGoals(e.currentTarget.value)} />
        {scenes.length > 0 && <PlacementPicker value={placement} scenes={scenes} onChange={setPlacement} />}
        <div class="row wrap">
          <label>
            Most steps per goal
            <input class="short" inputMode="numeric" value={steps} placeholder="config" onInput={(e) => setSteps(e.currentTarget.value)} />
          </label>
          <Check label="show the browser" value={headed} onChange={setHeaded} />
          <Check label="give the model screenshots" value={vision} onChange={setVision} />
          <Check label="narrate afterwards" value={narrateAfter} onChange={setNarrateAfter} />
          <Check label="dry run (do not change the spec)" value={dryRun} onChange={setDryRun} />
        </div>
        <button
          type="button"
          disabled={busy || goalList.length === 0 || (stepCount !== undefined && !(Number.isInteger(stepCount) && stepCount >= 1))}
          onClick={() =>
            void startJob('author', {
              demo,
              goals: goalList,
              steps: stepCount,
              vision: vision ? 'screenshot' : undefined,
              headed: headed || undefined,
              loadStorage: optional(loadStorage),
              dryRun: dryRun || undefined,
              narrate: narrateAfter || undefined,
              ...where,
            })
          }
        >
          Author {goalList.length > 0 ? `${goalList.length} goal${goalList.length > 1 ? 's' : ''}` : ''}
        </button>
      </section>

      <section class="card">
        <h3>Record by hand (codegen)</h3>
        <p class="muted">Opens the Playwright recorder in a browser window on your desktop. Close the browser when you are done; the steps are stitched into the spec.</p>
        <label>
          Start URL <span class="muted">(empty: the URL of the spec)</span>
          <input value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        </label>
        {scenes.length > 0 && <PlacementPicker value={placement} scenes={scenes} onChange={setPlacement} />}
        <div class="row wrap">
          <label>
            Start logged in with
            <input value={loadStorage} placeholder="auth.json" onInput={(e) => setLoadStorage(e.currentTarget.value)} />
          </label>
          <label>
            Save the login to
            <input value={saveStorage} placeholder="auth.json" onInput={(e) => setSaveStorage(e.currentTarget.value)} />
          </label>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void startJob('codegen', { demo, url: optional(url), loadStorage: optional(loadStorage), saveStorage: optional(saveStorage), ...where })
          }
        >
          Record
        </button>
      </section>

      <section class="card">
        <h3>Split the steps into scenes (propose)</h3>
        <div class="row">
          <button type="button" disabled={busy} onClick={() => void startJob('propose', { demo, dryRun: true })}>
            Show a proposal
          </button>
          <button type="button" disabled={busy} onClick={() => void startJob('propose', { demo, apply: true })}>
            Propose and insert the markers
          </button>
        </div>
      </section>

      <section class="card">
        <h3>Write the narration (narrate)</h3>
        <p class="muted">Writes scenes that have a hint for the AI and no narration yet, plus the scenes you tick.</p>
        <div class="row wrap">
          <label>
            Evidence
            <select value={level} onChange={(e) => setLevel(e.currentTarget.value)}>
              <option value="">from the settings</option>
              {LEVELS.map((l) => (
                <option value={l}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Alternatives per scene
            <input class="short" inputMode="numeric" value={samples} onInput={(e) => setSamples(e.currentTarget.value)} />
          </label>
          <Check label="also rewrite scenes that have a narration" value={rewrite} onChange={setRewrite} />
        </div>
        {scenes.length > 0 && (
          <fieldset class="row wrap">
            <legend>Also (re)write</legend>
            {scenes.map((id) => (
              <Check
                label={id}
                value={regenerate.includes(id)}
                onChange={(on) => setRegenerate(on ? [...regenerate, id] : regenerate.filter((r) => r !== id))}
              />
            ))}
          </fieldset>
        )}
        <div class="row">
          <button
            type="button"
            disabled={busy || !(Number(samples) >= 1)}
            onClick={() =>
              void startJob('narrate', {
                demo,
                level: level === '' ? undefined : level,
                samples: Number(samples) > 1 ? Number(samples) : undefined,
                regenerate: regenerate.length > 0 ? regenerate : undefined,
                rewrite: rewrite || undefined,
                dryRun: Number(samples) > 1 ? undefined : true,
              })
            }
          >
            Show narrations
          </button>
          <button
            type="button"
            disabled={busy || Number(samples) > 1}
            onClick={() =>
              void startJob('narrate', {
                demo,
                level: level === '' ? undefined : level,
                regenerate: regenerate.length > 0 ? regenerate : undefined,
                rewrite: rewrite || undefined,
              })
            }
          >
            Write narrations into the spec
          </button>
        </div>
      </section>
    </div>
  );
}
```

**Change 2:** `ui/src/components/RunTab.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type PreviewData } from '../api';
import { showError, startJob, useApp } from '../store';

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'];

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
      <Preview demo={demo} />
    </div>
  );
}
```

**Change 3:** `ui/src/components/App.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useEffect } from 'preact/hooks';
import { connectWatch, startApp, store, useApp, setTab, type Tab } from '../store';
import { AiTab } from './AiTab';
import { ChatPanel } from './ChatPanel';
import { JobLog } from './JobLog';
import { RunTab } from './RunTab';
import { ScenesTab } from './ScenesTab';
import { SettingsTab } from './SettingsTab';
import { Sidebar } from './Sidebar';
import { SpecTab } from './SpecTab';

const TABS: { id: Tab; label: string }[] = [
  { id: 'scenes', label: 'Scenes' },
  { id: 'spec', label: 'Spec' },
  { id: 'ai', label: 'Record & AI' },
  { id: 'run', label: 'Run & preview' },
  { id: 'settings', label: 'Settings' },
];

function NoticeBar() {
  const notice = useApp((s) => s.notice);
  if (notice === null) return null;
  return (
    <div class={`notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span>{notice.text}</span>
      <button type="button" class="link" onClick={() => store.setState({ notice: null })} aria-label="Close">
        ×
      </button>
    </div>
  );
}

function Main() {
  const selected = useApp((s) => s.selected);
  const tab = useApp((s) => s.tab);
  if (selected === null) {
    return (
      <main class="main empty">
        <p>Choose a demo on the left, or create a new one.</p>
        {tab === 'settings' ? <SettingsTab /> : <button type="button" onClick={() => setTab('settings')}>Settings for all demos</button>}
      </main>
    );
  }
  return (
    <main class="main">
      <nav class="tabs" role="tablist">
        {TABS.map((t) => (
          <button type="button" role="tab" aria-selected={tab === t.id} class={tab === t.id ? 'tab active' : 'tab'} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <section class="tab-body">
        {tab === 'scenes' && <ScenesTab />}
        {tab === 'spec' && <SpecTab />}
        {tab === 'ai' && <AiTab />}
        {tab === 'run' && <RunTab />}
        {tab === 'settings' && <SettingsTab />}
      </section>
    </main>
  );
}

export function App() {
  useEffect(() => {
    void startApp();
    return connectWatch();
  }, []);
  return (
    <div class="app">
      <header class="topbar">
        <strong>pdg</strong>
        <NoticeBar />
      </header>
      <Sidebar />
      <Main />
      <ChatPanel />
      <JobLog />
    </div>
  );
}
```

**Change 4:** `ui/src/main.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { render } from 'preact';
import { App } from './components/App';
import './styles.css';

render(<App />, document.getElementById('app') as HTMLElement);
```

**Change 5:** `ui/src/styles.css`
Identifier: whole file
Instruction: create the file with exactly this content.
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
.chat { grid-area: chat; border-left: 1px solid var(--line); background: var(--panel); padding: 8px; width: 90px; }
.chat.open { width: 320px; }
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
```

**Change 6:** build the interface
Instruction: run exactly this command from the repository root:
```
npm run ui:build
```

**Verify:** The build prints a line with `dist/index.html` and ends with a line starting with `✓ built in`. `ls ui/dist` prints `assets` and `index.html`.

---

## Prompt 7: browser test, placeholder and documentation

**Context:** A browser test drives the built interface against a real server and a temporary project (scene edit, setting, job output, a change made outside). The placeholder page says how to build the interface. `docs/ui.md` explains how to build, develop and use it.
**Target Files:** `tests/ui-browser.test.ts` (new), `src/ui/server.ts`, `docs/ui.md`

**Change 1:** `tests/ui-browser.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createUiServer, type UiServer } from '../src/ui/server';

// Drives the built interface (ui/dist) in Chromium against a real server and a temporary project.
// Build it first: npm run ui:build. Without ui/dist the test is skipped.
const dist = path.join(process.cwd(), 'ui', 'dist');
const built = fs.existsSync(path.join(dist, 'index.html'));

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

let root: string;
let ui: UiServer;
let browser: Browser;
let page: Page;

describe.skipIf(!built)('the web interface', () => {
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-browser-'));
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/#/demo-a`);
  });

  afterAll(async () => {
    await browser?.close();
    await ui?.close();
  });

  it('shows the demo and its scenes', async () => {
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Open the app.');
    expect(await page.getByRole('button', { name: 'demo-a' }).count()).toBe(1);
  });

  it('saves a scene into the spec', async () => {
    const card = page.locator('article#scene-intro');
    await card.locator('textarea').fill('Start the app.');
    await card.getByLabel('Pause after, ms').fill('500');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(() => fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8'), { timeout: 10000 })
      .toContain("await demo.scene('intro', 'Start the app.', { padMs: 500 });");
  });

  it('saves a setting into the demo config', async () => {
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.locator('#setting-padMs').fill('650');
    await page.getByRole('button', { name: 'Save' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    await expect.poll(() => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).padMs : null), { timeout: 10000 }).toBe(650);
  });

  it('runs a job and shows its output', async () => {
    await page.getByRole('tab', { name: 'Run & preview' }).click();
    await page.getByRole('button', { name: 'Lint' }).click();
    await expect.poll(() => page.locator('.joblog-body pre').first().textContent(), { timeout: 30000 }).toContain('narration.json not found');
    await expect.poll(() => page.locator('.notice.error').textContent(), { timeout: 10000 }).toContain('lint failed');
  });

  it('follows changes made outside the interface', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Start the app.', 'Changed in the editor.'));
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });
});
```

**Change 2:** `src/ui/server.ts`
Identifier: the block that starts near line 33 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  '<body style="font-family:sans-serif;margin:24px">',
  '<h1>pdg ui</h1>',
  '<p>The server is running, but the user interface is not built yet. The API is under <code>/api/</code>.</p>',
  '</body></html>',
  '',
```
Replace with:
```ts
  '<body style="font-family:sans-serif;margin:24px">',
  '<h1>pdg ui</h1>',
  '<p>The server is running, but the user interface is not built yet. Build it once with <code>npm --prefix ui install</code> and <code>npm run ui:build</code>, then reload this page. The API is under <code>/api/</code>.</p>',
  '</body></html>',
  '',
```

**Change 3:** `docs/ui.md`
Identifier: the block that starts near line 10 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
Everything the interface changes is a file of the repository (the spec, `pdg.config.json`, `demos/<demo>/demo.config.json`); the CLI and your editor keep working next to it, and `git diff` shows every change. Commands run as `node bin/pdg.js <command>` in a child process, exactly as from the terminal.

Until the interface is built (UI-3), `/` shows a placeholder page; the API below works.

## API
```
Replace with:
````markdown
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
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
- **Middle, Run & preview:** `run` with its options, `lint`, and the preview of the last run: the video, the lint warnings and every scene with its audio; the time button jumps the video to the scene.
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right:** reserved for the chat of phase 2.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.

## API
````

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-browser.test.ts tests/ui-server.test.ts` ends with `Tests  13 passed (13)`. `grep -c "^## " docs/ui.md` prints `4`. `npm run check` shows no failed test and ends with `Tests  629 passed (629)`.

---

## Review gate (human)

1. `node bin/pdg.js ui`, open `http://127.0.0.1:4321/` and go through one of your demos (the GSC demo): edit a narration on the Scenes tab and check `git diff`; change one setting and check `demos/<demo>/demo.config.json`.
2. Record & AI: author one goal with "show the browser" on, watch the output, cancel a second run halfway.
3. Run & preview: a draft run, then play the video and jump to a scene with its time button.
4. Edit the spec in your editor while the page is open: the Scenes tab follows; with unsaved edits in the Spec tab, the page warns instead.
5. Note what feels slow or missing for the iterative loop with the smaller models; that list decides which CLI-only commands move into the interface and shapes the phase 2 chat.
6. Commit `ui/` with `ui/package-lock.json`; `ui/dist/` stays out of git.
