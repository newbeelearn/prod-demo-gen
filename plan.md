# prd-demo-gen — AI-2 Implementation Plan (A2 foundation: `ai` scene option, observe mode, vision role)

**Apply AI-1-fixes-1 first** (this plan uses `reasoningChars` from it).
**Scope** (the approved design):
1. The `ai` option of `demo.scene`: `ai: 'hint text'` or `ai: { hint, context, instructions }`. It is ignored when recording and only used by the AI steps. Presence of `ai` is the opt-in for `pdg narrate` (AI-4).
2. The `observe` mode and `pdg observe <demo>`: a fast run (no video, `slowMo` 0) that captures the state of the application at every scene boundary: a screenshot (downscaled JPEG), the page text of every frame (iframes included), and an accessibility snapshot. Output: `.build/<demo>/observe/` and `observe.json`. For scene `i`, `states[before]` is the page when the scene starts and `states[after]` is the page when the next scene (or the end) starts, so the AI steps see what each scene changed. `observe` also writes `narration.json` like `collect`.
3. A third model role `ai.vision` (same settings as the other two), global `ai.context` text, and `ai.observe.imageWidth` (default 768) and `ai.observe.imageQuality` (default 70).
4. `pdg llm-check --image <file> --role vision`: tests a vision-capable model with a real image (system prompt recommended for LFM3-Omni: "Answer questions about the provided image. Base every answer only on what can be seen.").

**Evidence decision from your probe:** the stored page text is `innerText` of every frame (compact, contains real values like numbers and table rows, and includes iframe content). The accessibility snapshot is also stored (`*.aria.txt`, `mode: 'ai'` is the variant that includes iframe content) for later use; on your GSC page it is about 22k characters, so it is not used in prompts by default.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, ffmpeg installed.

Prompts must be run in order. Between Prompt 1 and Prompt 3 the tests `tests/config-docs.test.ts` and `tests/docs-drift.test.ts` are expected to fail (new settings without documentation); do not run the whole suite before Prompt 3.

---

## Prompt 1: src/schemas/config.ts

**Context:** Add the `vision` role, `ai.context` and the observe settings. Four edits.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: the line `const AiSchema = z.object({`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
const ObserveSchema = z.object({
  imageWidth: z.number().int().positive().default(768),
  imageQuality: z.number().int().min(1).max(100).default(70),
});
```

**Change 2:**
Identifier: inside `AiSchema`, the line `  implementer: LlmSchema.prefault({}),`
Instruction: add this line directly after it.
```ts
  vision: LlmSchema.prefault({}),
```

**Change 3:**
Identifier: inside `AiSchema`, the line `  description: z.string().optional(),`
Instruction: add this line directly after it.
```ts
  context: z.string().optional(),
```

**Change 4:**
Identifier: inside `AiSchema`, the line `  maxChars: z.number().int().positive().default(220),`
Instruction: add this line directly after it.
```ts
  observe: ObserveSchema.prefault({}),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/config-docs.ts

**Context:** Document the new settings. Four edits.
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: the line `for (const role of ['narration', 'implementer']) {`
Instruction: replace it with:
```ts
for (const role of ['narration', 'implementer', 'vision']) {
```

**Change 2:**
Identifier: inside `ROLE_NOTES`, the line `  implementer: 'implementer model (reserved for the scene-proposal step)',`
Instruction: add this line directly after it.
```ts
  vision: 'vision model (reads screenshots of the application)',
```

**Change 3:**
Identifier: inside `EXTRA_SETTINGS`, the line `  { path: 'ai.implementer.apiKey', example: "'your-api-key'", value: 'your-api-key' },`
Instruction: add these lines directly after it.
```ts
  { path: 'ai.vision.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  {
    path: 'ai.context',
    example: "'Facts about the product that the narration may use.'",
    value: 'Facts about the product that the narration may use.',
  },
```

**Change 4:**
Identifier: inside the `Object.assign(CONFIG_DOCS, { ... })` call, the line `  'ai.maxChars': 'longest accepted narration, in characters',`
Instruction: add these lines directly after it.
```ts
  'ai.context': 'facts about the product that the narration may use (longer than the description)',
  'ai.observe.imageWidth': 'width of the screenshots stored by "pdg observe", in px (smaller images cost fewer tokens)',
  'ai.observe.imageQuality': 'JPEG quality of those screenshots, 1 to 100',
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: docs/config-reference.md

**Context:** Generated file. Do not type it by hand.
**Target File:** `docs/config-reference.md` (generated)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
node bin/pdg.js config-docs > docs/config-reference.md
```

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → `6 passed`.

---

## Prompt 4: src/runtime/types.ts

**Context:** `SceneOptions` gets the `ai` option: a string (the hint) or an object with `hint`, `context` and `instructions`.
**Target File:** `src/runtime/types.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
export interface AiSceneOptions {
  hint?: string;
  context?: string;
  instructions?: string;
}

export interface SceneOptions {
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
  ai?: string | AiSceneOptions;
}

export interface Demo {
  scene(id: string, narration?: string | null, opts?: SceneOptions): Promise<void>;
  wait(ms: number): Promise<void>;
  end(): Promise<void>;
  elapsedMs(): number;
}

export interface DemoHandle extends Demo {
  start(): Promise<void>;
  finish(passed: boolean): Promise<void>;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 5: src/runtime/collector.ts

**Context:** Validation of the `ai` option for every mode. `normalizeAi(id, ai)` returns `null` when absent; a string becomes `{ hint }`; for an object each given field must be non-empty text (trimmed), unknown keys are ignored, and at least one of `hint`, `context`, `instructions` is required. `SceneCollector.add` calls it, so a bad `ai` option fails the test in every mode. The collected `narration.json` is unchanged (`ai` is not stored there; `observe.json` carries it). Three edits.
**Target File:** `src/runtime/collector.ts` (edit)

**Change 1:**
Identifier: the line `import type { SceneOptions } from './types';`
Instruction: replace it with:
```ts
import type { AiSceneOptions, SceneOptions } from './types';
```

**Change 2:**
Identifier: the line `export class SceneCollector {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
export function normalizeAi(id: string, ai: SceneOptions['ai']): AiSceneOptions | null {
  if (ai === undefined) return null;
  const fields: AiSceneOptions = typeof ai === 'string' ? { hint: ai } : ai;
  const out: AiSceneOptions = {};
  for (const key of ['hint', 'context', 'instructions'] as const) {
    const value = fields[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`demo.scene "${id}": ai.${key} must be non-empty text when given`);
    }
    out[key] = value.trim();
  }
  if (Object.keys(out).length === 0) {
    throw new Error(`demo.scene "${id}": ai needs at least one of hint, context, instructions`);
  }
  return out;
}
```

**Change 3:**
Identifier: the line `    this.scenes.push({` (inside `add`)
Instruction: insert this line directly BEFORE it.
```ts
    normalizeAi(id, opts.ai);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/collector.test.ts` → `10 passed`.

---

## Prompt 6: tests/collector-ai.test.ts

**Context:** Tests for `normalizeAi` and its use by the collector.
**Target File:** `tests/collector-ai.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { SceneCollector, normalizeAi } from '../src/runtime/collector';

describe('normalizeAi', () => {
  it('returns null when absent and turns a string into a hint', () => {
    expect(normalizeAi('x', undefined)).toBeNull();
    expect(normalizeAi('x', '  Show the page  ')).toEqual({ hint: 'Show the page' });
  });

  it('keeps and trims the given fields of an object', () => {
    expect(normalizeAi('x', { hint: ' a ', context: 'b', instructions: 'c ' })).toEqual({
      hint: 'a',
      context: 'b',
      instructions: 'c',
    });
    expect(normalizeAi('x', { context: 'only context' })).toEqual({ context: 'only context' });
  });

  it('rejects empty text and an object without any field', () => {
    expect(() => normalizeAi('x', '  ')).toThrow(/ai\.hint must be non-empty/);
    expect(() => normalizeAi('x', { hint: '' })).toThrow(/ai\.hint must be non-empty/);
    expect(() => normalizeAi('x', {})).toThrow(/ai needs at least one of hint, context, instructions/);
  });
});

describe('SceneCollector with ai', () => {
  it('accepts a valid ai option, rejects an invalid one, and does not store it in the narration file', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', null, { ai: 'What this scene shows' });
    expect(() => c.add('two', null, { ai: {} })).toThrow(/ai needs at least one/);
    expect(c.toFile().scenes).toEqual([
      { id: 'one', order: 0, narration: null, caption: null, tts: null, padMs: null, offsetMs: 0 },
    ]);
  });
});
```

**Verify:** `npx vitest run tests/collector-ai.test.ts` → `4 passed`.

---

## Prompt 7: src/schemas/observe.ts

**Context:** The schema of `observe.json`. `states` are the captured boundaries (file paths are relative to `.build/<demo>/`); `scenes` link to them: `before` is the state index when the scene starts, `after` the state index when the next scene or the end starts. Capture problems do not fail the run; they are recorded in the state's `error`.
**Target File:** `src/schemas/observe.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';

export const AiSceneSchema = z.object({
  hint: z.string().min(1).optional(),
  context: z.string().min(1).optional(),
  instructions: z.string().min(1).optional(),
});

export const ObserveStateSchema = z.object({
  index: z.number().int().min(0),
  label: z.string().min(1),
  url: z.string(),
  title: z.string(),
  screenshot: z.string().nullable(),
  text: z.string().nullable(),
  aria: z.string().nullable(),
  textChars: z.number().int().min(0),
  error: z.string().nullable(),
});

export const ObserveSceneSchema = z.object({
  id: z.string().regex(SCENE_ID_PATTERN),
  order: z.number().int().min(0),
  narration: z.string().nullable(),
  caption: z.string().nullable(),
  ai: AiSceneSchema.nullable(),
  before: z.number().int().min(0),
  after: z.number().int().min(0).nullable(),
});

export const ObserveFileSchema = z.object({
  version: z.literal(1),
  demo: z.string().regex(SCENE_ID_PATTERN),
  viewport: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  states: z.array(ObserveStateSchema),
  scenes: z.array(ObserveSceneSchema),
});

export type AiScene = z.output<typeof AiSceneSchema>;
export type ObserveState = z.output<typeof ObserveStateSchema>;
export type ObserveScene = z.output<typeof ObserveSceneSchema>;
export type ObserveFile = z.output<typeof ObserveFileSchema>;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: src/schemas/index.ts

**Context:** Export the observe schema.
**Target File:** `src/schemas/index.ts` (edit)

**Change 1:**
Identifier: the line `export * from './run';`
Instruction: add this line directly after it.
```ts
export * from './observe';
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: src/schemas/run.ts

**Context:** A third run mode.
**Target File:** `src/schemas/run.ts` (edit)

**Change 1:**
Identifier: the line `  mode: z.enum(['collect', 'record']),`
Instruction: replace it with:
```ts
  mode: z.enum(['collect', 'record', 'observe']),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: src/runner.ts

**Context:** `writeRunFile` accepts the new mode.
**Target File:** `src/runner.ts` (edit)

**Change 1:**
Identifier: the line `  mode: 'collect' | 'record',`
Instruction: replace it with:
```ts
  mode: 'collect' | 'record' | 'observe',
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 11: src/runtime/observe-demo.ts

**Context:** The observe-mode `demo`. It behaves like the collect demo (validation through `SceneCollector`, no waiting, `narration.json` written at the end) and additionally captures the state of the page at every `scene()` call and once at the end (`end()` or the end of the test):
- screenshot: JPEG of the viewport, downscaled with ffmpeg to `ai.observe.imageWidth` (never enlarged);
- text: `innerText` of every frame (main frame first, other frames after a `--- frame <url> ---` line), blank lines collapsed;
- aria snapshot: `page.ariaSnapshot({ mode: 'ai' })`;
- files: `observe/<NN>-<label>.jpg`, `.txt`, `.aria.txt`.
A failing capture never fails the test: the problem is stored in the state's `error`. Writes `observe.json` and `narration.json` only when the test passed.
**Target File:** `src/runtime/observe-demo.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { writeJson } from '../io';
import {
  NarrationFileSchema,
  ObserveFileSchema,
  type ObserveScene,
  type ObserveState,
  type Run,
} from '../schemas/index';
import { SceneCollector, normalizeAi } from './collector';
import type { DemoHandle } from './types';

export function tidyText(raw: string): string {
  return raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function resizeJpeg(input: string, output: string, width: number, quality: number): void {
  const qscale = Math.round(31 - (quality / 100) * 29);
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-i', input, '-vf', `scale='min(${width},iw)':-2`, '-q:v', String(qscale), output],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

async function captureState(page: Page, run: Run, index: number, label: string): Promise<ObserveState> {
  const dir = path.join(run.outDir, 'observe');
  fs.mkdirSync(dir, { recursive: true });
  const stem = `${String(index).padStart(2, '0')}-${label}`;
  const errors: string[] = [];
  const state: ObserveState = {
    index,
    label,
    url: '',
    title: '',
    screenshot: null,
    text: null,
    aria: null,
    textChars: 0,
    error: null,
  };

  try {
    state.url = page.url();
    state.title = await page.title();
  } catch (e) {
    errors.push(`page: ${(e as Error).message}`);
  }

  try {
    const full = path.join(dir, `${stem}.full.jpg`);
    fs.writeFileSync(full, await page.screenshot({ type: 'jpeg', quality: run.config.ai.observe.imageQuality }));
    resizeJpeg(full, path.join(dir, `${stem}.jpg`), run.config.ai.observe.imageWidth, run.config.ai.observe.imageQuality);
    fs.rmSync(full, { force: true });
    state.screenshot = `observe/${stem}.jpg`;
  } catch (e) {
    errors.push(`screenshot: ${(e as Error).message}`);
  }

  try {
    const frames = page.frames();
    const texts: string[] = [];
    for (let i = 0; i < frames.length; i++) {
      let text: string;
      try {
        text = await frames[i].evaluate(() => (document.body ? document.body.innerText : ''));
      } catch {
        continue;
      }
      const tidy = tidyText(text);
      texts.push(i === 0 ? tidy : `--- frame ${frames[i].url()} ---\n${tidy}`);
    }
    const joined = texts.join('\n\n');
    fs.writeFileSync(path.join(dir, `${stem}.txt`), joined);
    state.text = `observe/${stem}.txt`;
    state.textChars = joined.length;
  } catch (e) {
    errors.push(`text: ${(e as Error).message}`);
  }

  try {
    const aria: string = await (page as any).ariaSnapshot({ mode: 'ai' });
    fs.writeFileSync(path.join(dir, `${stem}.aria.txt`), aria);
    state.aria = `observe/${stem}.aria.txt`;
  } catch (e) {
    errors.push(`aria: ${(e as Error).message}`);
  }

  state.error = errors.length > 0 ? errors.join('; ') : null;
  return state;
}

export function createObserveDemo(run: Run, page: Page): DemoHandle {
  const collector = new SceneCollector(run.demo);
  const states: ObserveState[] = [];
  const scenes: ObserveScene[] = [];
  let ended = false;
  let endCaptured = false;

  async function captureEnd(): Promise<void> {
    if (endCaptured) return;
    endCaptured = true;
    states.push(await captureState(page, run, states.length, 'end'));
    const last = scenes[scenes.length - 1];
    if (last !== undefined) last.after = states.length - 1;
  }

  return {
    async start() {
      fs.rmSync(path.join(run.outDir, 'observe'), { recursive: true, force: true });
    },

    async scene(id, narration, opts) {
      if (ended) throw new Error('demo.scene: called after demo.end()');
      collector.add(id, narration, opts);
      const ai = normalizeAi(id, opts?.ai);
      const state = await captureState(page, run, states.length, id);
      states.push(state);
      const previous = scenes[scenes.length - 1];
      if (previous !== undefined) previous.after = state.index;
      scenes.push({
        id,
        order: scenes.length,
        narration: narration ?? null,
        caption: opts?.caption ?? null,
        ai,
        before: state.index,
        after: null,
      });
    },

    async wait() {},

    async end() {
      await captureEnd();
      ended = true;
    },

    elapsedMs: () => 0,

    async finish(passed) {
      if (!passed) return;
      if (scenes.length > 0) await captureEnd();
      writeJson(path.join(run.outDir, 'observe.json'), ObserveFileSchema, {
        version: 1,
        demo: run.demo,
        viewport: { width: run.config.video.width, height: run.config.video.height },
        states,
        scenes,
      });
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: tests/observe-demo.test.ts

**Context:** Unit tests with a fake page (a fake `screenshot` returns a real 1280x800 JPEG made with ffmpeg once; frames have fixed texts) and real ffmpeg/ffprobe for the resize.
**Target File:** `tests/observe-demo.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { readJson } from '../src/io';
import { createObserveDemo, tidyText } from '../src/runtime/observe-demo';
import { NarrationFileSchema, ObserveFileSchema, resolveConfig, type Run } from '../src/schemas/index';

const JPEG = path.join(os.tmpdir(), 'pdg-observe-1280x800.jpg');

beforeAll(() => {
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=1280x800', '-frames:v', '1', JPEG],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
});

function makeRun(): Run {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-observe-'));
  return { version: 1, mode: 'observe', demo: 'demo-a', outDir, config: resolveConfig({}) };
}

function fakePage(failScreenshot: boolean = false): Page {
  const frames = [
    { url: () => 'http://x/', evaluate: async () => 'Shop\n\n\n\nAdd' },
    { url: () => 'http://x/frame', evaluate: async () => 'Inside the frame' },
  ];
  return {
    url: () => 'http://x/',
    title: async () => 'Shop',
    screenshot: async () => {
      if (failScreenshot) throw new Error('boom');
      return fs.readFileSync(JPEG);
    },
    frames: () => frames,
    ariaSnapshot: async () => '- heading "Shop"',
  } as unknown as Page;
}

const observed = (run: Run) => readJson(path.join(run.outDir, 'observe.json'), ObserveFileSchema);

describe('tidyText', () => {
  it('trims trailing spaces and collapses blank lines', () => {
    expect(tidyText('a  \n\n\n\nb \n')).toBe('a\n\nb');
  });
});

describe('observe demo', () => {
  it('captures a state at every scene call and at the end and links before and after', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one', 'Hello.');
    await demo.scene('two', null, { ai: { hint: ' Add an item ' } });
    await demo.end();
    await demo.finish(true);
    const file = observed(run);
    expect(file.states.map((s) => s.label)).toEqual(['one', 'two', 'end']);
    expect(file.scenes).toEqual([
      { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: null, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'Add an item' }, before: 1, after: 2 },
    ]);
    for (const name of ['00-one.jpg', '00-one.txt', '00-one.aria.txt', '02-end.jpg']) {
      expect(fs.existsSync(path.join(run.outDir, 'observe', name))).toBe(true);
    }
    expect(file.states[0]).toMatchObject({ url: 'http://x/', title: 'Shop', error: null });
  });

  it('stores the text of every frame', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const text = fs.readFileSync(path.join(run.outDir, 'observe', '00-one.txt'), 'utf8');
    expect(text).toBe('Shop\n\nAdd\n\n--- frame http://x/frame ---\nInside the frame');
    expect(observed(run).states[0].textChars).toBe(text.length);
  });

  it('downscales screenshots to the configured width and never enlarges them', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const size = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', path.join(run.outDir, 'observe', '00-one.jpg')],
      { encoding: 'utf8' },
    ).trim();
    expect(size).toBe('768x480');
  });

  it('captures the end state once, also when end() was not called', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    expect(observed(run).states.map((s) => s.label)).toEqual(['one', 'end']);
    expect(observed(run).scenes[0].after).toBe(1);
  });

  it('writes nothing when the test failed', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(false);
    expect(fs.existsSync(path.join(run.outDir, 'observe.json'))).toBe(false);
  });

  it('keeps going when a capture fails and records the problem', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage(true));
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const state = observed(run).states[0];
    expect(state.screenshot).toBeNull();
    expect(state.error).toContain('screenshot: boom');
    expect(state.text).not.toBeNull();
  });

  it('rejects an invalid ai option', async () => {
    const demo = createObserveDemo(makeRun(), fakePage());
    await demo.start();
    await expect(demo.scene('one', null, { ai: {} })).rejects.toThrow(/ai needs at least one/);
  });

  it('also writes narration.json like collect', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one', 'Hello.');
    await demo.scene('two');
    await demo.finish(true);
    const narration = readJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema);
    expect(narration.scenes.map((s) => s.id)).toEqual(['one', 'two']);
  });
});
```

**Verify:** `npx vitest run tests/observe-demo.test.ts` → `9 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 13: src/runtime/demo.ts

**Context:** `createDemo` returns the observe demo for observe mode.
**Target File:** `src/runtime/demo.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { writeJson } from '../io';
import { NarrationFileSchema, type Run } from '../schemas/index';
import { SceneCollector } from './collector';
import { createObserveDemo } from './observe-demo';
import { createRecordDemo } from './record-demo';
import type { DemoHandle } from './types';

function offDemo(): DemoHandle {
  return {
    start: async () => {},
    scene: async () => {},
    wait: async () => {},
    end: async () => {},
    elapsedMs: () => 0,
    finish: async () => {},
  };
}

function collectDemo(run: Run): DemoHandle {
  const collector = new SceneCollector(run.demo);
  return {
    start: async () => {},
    scene: async (id, narration, opts) => {
      collector.add(id, narration, opts);
    },
    wait: async () => {},
    end: async () => {},
    elapsedMs: () => 0,
    finish: async (passed) => {
      if (!passed) return;
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}

export function createDemo(run: Run | null, page?: Page): DemoHandle {
  if (run === null) return offDemo();
  if (run.mode === 'record') {
    if (page === undefined) throw new Error('pdg: record mode needs a page');
    return createRecordDemo(run, page);
  }
  if (run.mode === 'observe') {
    if (page === undefined) throw new Error('pdg: observe mode needs a page');
    return createObserveDemo(run, page);
  }
  return collectDemo(run);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/demo-runtime.test.ts` → `7 passed`.

---

## Prompt 14: src/stages/observe.ts

**Context:** The observe stage: runs the spec in observe mode (fast, `slowMo` 0 because only record mode uses it), checks that `observe.json` was written and is valid, and returns it. `formatObserveSummary` prints one line per scene (does it have an `ai` option, does it have narration, how the page text length changed between the start and the end of the scene, and a marker when a capture had problems).
**Target File:** `src/stages/observe.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { runPlaywright, writeRunFile } from '../runner';
import { ObserveFileSchema, type Config, type ObserveFile } from '../schemas/index';

export interface ObserveOptions {
  root?: string;
  config?: Config;
}

export function observeStage(demo: string, opts: ObserveOptions = {}): ObserveFile {
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const config = opts.config ?? loadConfig(root, demo);

  const runFile = writeRunFile('observe', demo, config, root);
  const out = path.join(buildDir(demo, root), 'observe.json');
  fs.rmSync(out, { force: true });

  const status = runPlaywright(path.relative(root, spec), runFile, root);
  if (status !== 0) throw new Error(`playwright exited with status ${status}; observe.json not written`);
  if (!fs.existsSync(out)) {
    throw new Error('the test passed but observe.json was not written (does the test use the "demo" fixture?)');
  }
  const file = readJson(out, ObserveFileSchema);
  if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
  return file;
}

export function formatObserveSummary(file: ObserveFile): string {
  const lines = file.scenes.map((s, i) => {
    const before = file.states[s.before];
    const after = s.after === null ? undefined : file.states[s.after];
    const problems = [before, after].some((state) => state !== undefined && state.error !== null)
      ? '  (capture problems, see observe.json)'
      : '';
    return `  ${i + 1}. ${s.id}  ai ${s.ai !== null ? 'yes' : 'no'}  narration ${
      s.narration !== null ? 'yes' : 'no'
    }  page text ${before.textChars} -> ${after !== undefined ? after.textChars : '?'} chars${problems}`;
  });
  return [`${file.demo}: ${file.scenes.length} scenes, ${file.states.length} states captured`, ...lines].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 15: tests/observe-stage.test.ts

**Context:** Test of `formatObserveSummary`.
**Target File:** `tests/observe-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { formatObserveSummary } from '../src/stages/observe';
import type { ObserveFile } from '../src/schemas/index';

const state = (index: number, label: string, textChars: number, error: string | null = null) => ({
  index,
  label,
  url: 'http://x/',
  title: 'T',
  screenshot: `observe/0${index}-${label}.jpg`,
  text: `observe/0${index}-${label}.txt`,
  aria: null,
  textChars,
  error,
});

describe('formatObserveSummary', () => {
  it('prints one line per scene with ai, narration and text size change', () => {
    const file: ObserveFile = {
      version: 1,
      demo: 'demo-a',
      viewport: { width: 1280, height: 800 },
      states: [state(0, 'one', 100), state(1, 'two', 250, 'screenshot: boom'), state(2, 'end', 300)],
      scenes: [
        { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: null, before: 0, after: 1 },
        { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'x' }, before: 1, after: 2 },
      ],
    };
    const lines = formatObserveSummary(file).split('\n');
    expect(lines[0]).toBe('demo-a: 2 scenes, 3 states captured');
    expect(lines[1]).toBe('  1. one  ai no  narration yes  page text 100 -> 250 chars  (capture problems, see observe.json)');
    expect(lines[2]).toBe('  2. two  ai yes  narration no  page text 250 -> 300 chars  (capture problems, see observe.json)');
  });
});
```

**Verify:** `npx vitest run tests/observe-stage.test.ts` → `1 passed`.

---

## Prompt 16: src/stages/llm-check.ts

**Context:** `llm-check` now also supports the `vision` role and `--image <file>` (png, jpg or webp). With an image, the system prompt is "Answer questions about the provided image. Base every answer only on what can be seen. Answer with JSON only." and the user message has an `image_url` part (a base64 data URL) followed by the text part. This replaces the file written by AI-1 and edited by AI-1-fixes-1; it keeps everything those two had.
**Target File:** `src/stages/llm-check.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { loadConfig } from '../config-loader';
import { OpenAiChatClient, chatJson, type ChatMessage, type JsonMode, type LlmClient } from '../ai/llm';
import type { Config } from '../schemas/index';

export type LlmRole = 'narration' | 'implementer' | 'vision';

export const DEFAULT_LLM_CHECK_PROMPT =
  'Reply with a JSON object with two fields: "reply", one short friendly sentence, and "words", the number of words in that sentence.';

export const DEFAULT_IMAGE_CHECK_PROMPT =
  'Look at the image. Reply with a JSON object with two fields: "reply", one short sentence describing what the image shows, and "words", the number of words in that sentence.';

const IMAGE_SYSTEM_PROMPT =
  'Answer questions about the provided image. Base every answer only on what can be seen. Answer with JSON only.';

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function imageDataUrl(file: string): string {
  const mime = MIME[path.extname(file).toLowerCase()];
  if (mime === undefined) throw new Error(`unsupported image type: ${file} (use png, jpg or webp)`);
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

export interface LlmCheckOptions {
  root?: string;
  config?: Config;
  role?: LlmRole;
  prompt?: string;
  imagePath?: string;
  client?: LlmClient;
}

export interface LlmCheckResult {
  role: LlmRole;
  baseURL: string;
  model: string;
  jsonModeConfigured: JsonMode;
  jsonModeUsed: JsonMode;
  attempts: number;
  reply: string;
  words: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  tokensPerSecond: number;
  sawThinking: boolean;
  reasoningChars?: number;
  image: string | null;
  imageKb: number | null;
}

const AnswerSchema = z.object({ reply: z.string().min(1), words: z.number().int() });

export async function llmCheck(opts: LlmCheckOptions = {}): Promise<LlmCheckResult> {
  const role = opts.role ?? 'narration';
  const config = opts.config ?? loadConfig(opts.root ?? process.cwd());
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);

  const messages: ChatMessage[] =
    opts.imagePath === undefined
      ? [
          { role: 'system', content: 'You answer with JSON only.' },
          { role: 'user', content: opts.prompt ?? DEFAULT_LLM_CHECK_PROMPT },
        ]
      : [
          { role: 'system', content: IMAGE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageDataUrl(opts.imagePath) } },
              { type: 'text', text: opts.prompt ?? DEFAULT_IMAGE_CHECK_PROMPT },
            ],
          },
        ];

  const started = Date.now();
  const result = await chatJson(client, { messages, schema: AnswerSchema, retries: settings.retries });
  const latencyMs = Date.now() - started;

  return {
    role,
    baseURL: settings.baseURL,
    model: settings.model,
    jsonModeConfigured: settings.jsonMode,
    jsonModeUsed: client instanceof OpenAiChatClient ? client.currentMode() : settings.jsonMode,
    attempts: result.attempts,
    reply: result.value.reply,
    words: result.value.words,
    latencyMs,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    tokensPerSecond:
      result.completionTokens > 0 ? Math.round((result.completionTokens / (latencyMs / 1000)) * 10) / 10 : 0,
    sawThinking: result.raw.includes('<' + 'think>') || result.reasoningChars > 0,
    reasoningChars: result.reasoningChars,
    image: opts.imagePath ?? null,
    imageKb: opts.imagePath !== undefined ? Math.round(fs.statSync(opts.imagePath).size / 1024) : null,
  };
}

export function formatLlmCheck(r: LlmCheckResult): string {
  const thinking = r.sawThinking
    ? `seen (${r.reasoningChars ?? 0} chars outside the answer): set ai.${r.role}.extra to { chat_template_kwargs: { enable_thinking: false } } (if the server supports it) and keep maxTokens high`
    : 'not seen';
  const lines = [
    `llm check (${r.role})`,
    `  server:      ${r.baseURL}  model ${r.model}`,
  ];
  if (r.image !== null) lines.push(`  image:       ${r.image} (${r.imageKb} KB)`);
  lines.push(
    `  json mode:   ${r.jsonModeConfigured} (configured) -> ${r.jsonModeUsed} (used)`,
    `  attempts:    ${r.attempts}`,
    `  latency:     ${r.latencyMs} ms`,
    `  tokens:      prompt ${r.promptTokens}, completion ${r.completionTokens} (${r.tokensPerSecond} tokens/s)`,
    `  thinking:    ${thinking}`,
    `  reply:       "${r.reply}" (the model counted ${r.words} words)`,
  );
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (the old `tests/llm-check.test.ts` still compiles; Prompt 17 replaces it).

---

## Prompt 17: tests/llm-check.test.ts

**Context:** The previous tests plus the vision role, the reasoning size, the image message and the unsupported image type.
**Target File:** `tests/llm-check.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import {
  DEFAULT_IMAGE_CHECK_PROMPT,
  formatLlmCheck,
  llmCheck,
} from '../src/stages/llm-check';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: ChatResponse[];
  constructor(answers: ChatResponse[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return this.answers.shift() as ChatResponse;
  }
}

const config = resolveConfig({});
const ANSWER = '{"reply":"Hello there!","words":2}';

describe('llmCheck', () => {
  it('reports the answer, the attempts and the token speed', async () => {
    const client = new ScriptedClient([{ content: ANSWER, promptTokens: 40, completionTokens: 12 }]);
    const result = await llmCheck({ config, client });
    expect(result).toMatchObject({
      role: 'narration',
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      promptTokens: 40,
      completionTokens: 12,
      sawThinking: false,
      jsonModeUsed: 'json_schema',
      image: null,
    });
    expect(result.tokensPerSecond).toBeGreaterThan(0);
  });

  it('notices a think block and checks the implementer role with its own settings', async () => {
    const cfg = resolveConfig({ ai: { implementer: { model: 'big-model' } } });
    const client = new ScriptedClient([
      { content: '<' + 'think>hm<' + '/think>{"reply":"Hi.","words":1}', promptTokens: 5, completionTokens: 30 },
    ]);
    const result = await llmCheck({ config: cfg, client, role: 'implementer' });
    expect(result.role).toBe('implementer');
    expect(result.model).toBe('big-model');
    expect(result.sawThinking).toBe(true);
  });

  it('notices reasoning that the server keeps outside the answer', async () => {
    const client = new ScriptedClient([{ content: ANSWER, reasoningChars: 400 }]);
    const result = await llmCheck({ config, client });
    expect(result.sawThinking).toBe(true);
    expect(result.reasoningChars).toBe(400);
  });

  it('uses the settings of the vision role', async () => {
    const cfg = resolveConfig({ ai: { vision: { baseURL: 'http://localhost:8090/v1', model: 'lfm3-omni' } } });
    const client = new ScriptedClient([{ content: ANSWER }]);
    const result = await llmCheck({ config: cfg, client, role: 'vision' });
    expect(result).toMatchObject({ role: 'vision', baseURL: 'http://localhost:8090/v1', model: 'lfm3-omni' });
  });

  it('sends the image as a data URL with the image system prompt', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-img-')), 'shot.jpg');
    fs.writeFileSync(file, Buffer.from('fakejpegbytes'));
    const client = new ScriptedClient([{ content: ANSWER }]);
    const result = await llmCheck({ config, client, role: 'vision', imagePath: file });
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('Base every answer only on what can be seen');
    const parts = user.content as { type: string; image_url?: { url: string }; text?: string }[];
    expect(parts[0].type).toBe('image_url');
    expect(parts[0].image_url?.url).toBe(`data:image/jpeg;base64,${Buffer.from('fakejpegbytes').toString('base64')}`);
    expect(parts[1]).toEqual({ type: 'text', text: DEFAULT_IMAGE_CHECK_PROMPT });
    expect(result.image).toBe(file);
    expect(result.imageKb).toBe(0);
  });

  it('rejects an unsupported image type', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-img-')), 'shot.gif');
    fs.writeFileSync(file, 'x');
    await expect(
      llmCheck({ config, client: new ScriptedClient([{ content: ANSWER }]), imagePath: file }),
    ).rejects.toThrow(/unsupported image type/);
  });
});

describe('formatLlmCheck', () => {
  it('prints one line per fact, the image line and advice when the model thinks', () => {
    const base = {
      role: 'narration' as const,
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      jsonModeConfigured: 'json_schema' as const,
      jsonModeUsed: 'json_object' as const,
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      latencyMs: 1850,
      promptTokens: 61,
      completionTokens: 24,
      tokensPerSecond: 13,
      sawThinking: false,
      image: null,
      imageKb: null,
    };
    const text = formatLlmCheck(base);
    expect(text).toContain('llm check (narration)');
    expect(text).toContain('json_schema (configured) -> json_object (used)');
    expect(text).toContain('prompt 61, completion 24 (13 tokens/s)');
    expect(text).toContain('thinking:    not seen');
    expect(text).not.toContain('image:');
    expect(formatLlmCheck({ ...base, sawThinking: true, reasoningChars: 12 })).toContain('enable_thinking: false');
    expect(formatLlmCheck({ ...base, image: 'a/b.jpg', imageKb: 42 })).toContain('image:       a/b.jpg (42 KB)');
  });
});
```

**Verify:** `npx vitest run tests/llm-check.test.ts` → `7 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 18: src/cli.ts

**Context:** Update the `llm-check` command (vision role, `--image`) and add `observe`. Two edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatLlmCheck, llmCheck } from './stages/llm-check';`
Instruction: add this line directly after it.
```ts
import { formatObserveSummary, observeStage } from './stages/observe';
```

**Change 2:**
Identifier: the whole existing `llm-check` command block (from the line `program` that is followed by `  .command('llm-check')` down to its closing `  });` right after `console.log(formatLlmCheck(result));`)
Instruction: replace that whole block with these two commands.
```ts
program
  .command('llm-check')
  .description('ask the configured language model a tiny JSON question (optionally about an image) and report latency, tokens per second and JSON mode')
  .option('--role <role>', 'narration, implementer or vision', 'narration')
  .option('--prompt <text>', 'your own question (the answer must be a JSON object with reply and words)')
  .option('--image <file>', 'send this image (png, jpg or webp) with the question; use with --role vision')
  .option('--demo <name>', 'use the settings of this demo (demo.config.ts)')
  .action(async (options: { role: string; prompt?: string; image?: string; demo?: string }) => {
    if (options.role !== 'narration' && options.role !== 'implementer' && options.role !== 'vision') {
      throw new Error('--role must be narration, implementer or vision');
    }
    const root = process.cwd();
    const result = await llmCheck({
      config: loadConfig(root, options.demo),
      role: options.role,
      prompt: options.prompt,
      imagePath: options.image,
    });
    console.log(formatLlmCheck(result));
  });

program
  .command('observe <demo>')
  .description('run the test fast and capture screenshots and page text at every scene boundary (input for the AI steps)')
  .action((demo: string) => {
    console.log(formatObserveSummary(observeStage(demo)));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js --help
```
Expected: `tsc` no output; the help lists `observe` and `llm-check`.

---

## Prompt 19: tests/e2e-observe.test.ts

**Context:** Real end-to-end test of `pdg observe` on a tiny page: a scene with a hint string and a scene with an `ai` object; the click happens inside the first scene, so the first scene's "after" text contains the confirmation that its "before" text does not. It creates a temporary demo folder `demos/observe-check/` (own name, so it does not collide with other end-to-end tests) and always removes it. It also checks that the same spec passes as a normal test.
**Target File:** `tests/e2e-observe.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { ObserveFileSchema } from '../src/schemas/index';

const root = process.cwd();
const demo = 'observe-check';
const dir = path.join(root, 'demos', demo);
const spec = path.join(dir, `${demo}.spec.ts`);
const buildDir = path.join(root, '.build', demo);

const SPEC = `import { test, expect } from '../../src/demo-fixture';

test('observe-check', async ({ page, demo }) => {
  await page.setContent('<h1>Shop</h1><button>Add</button><p id="r"></p><script>document.querySelector("button").onclick = () => { document.getElementById("r").textContent = "Added to cart"; };</script>');
  await demo.scene('open', 'We start on the shop page.', { ai: 'Show the shop page' });
  await page.getByRole('button', { name: 'Add' }).click();
  await demo.scene('add', null, { ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' } });
  await expect(page.locator('#r')).toHaveText('Added to cart');
  await demo.end();
});
`;

function pdg(args: string[]): { status: number | null; out: string } {
  const r = spawnSync('node', ['bin/pdg.js', ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe('pdg observe end to end', () => {
  it('captures states with screenshots, page text and ai options', () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(spec, SPEC);

      const result = pdg(['observe', demo]);
      expect(result.status, result.out).toBe(0);
      expect(result.out).toContain('observe-check: 2 scenes, 3 states captured');

      const file = readJson(path.join(buildDir, 'observe.json'), ObserveFileSchema);
      expect(file.scenes.map((s) => s.id)).toEqual(['open', 'add']);
      expect(file.scenes[0].ai).toEqual({ hint: 'Show the shop page' });
      expect(file.scenes[1].ai).toEqual({ hint: 'Add an item', context: 'The cart shows a confirmation.' });
      expect(file.states.map((s) => s.label)).toEqual(['open', 'add', 'end']);

      const text = (i: number): string => fs.readFileSync(path.join(buildDir, file.states[i].text as string), 'utf8');
      expect(text(0)).toContain('Shop');
      expect(text(0)).not.toContain('Added to cart');
      expect(text(1)).toContain('Added to cart');
      for (const state of file.states) {
        expect(fs.existsSync(path.join(buildDir, state.screenshot as string))).toBe(true);
        expect(state.error).toBeNull();
      }

      const plain = spawnSync('npx', ['playwright', 'test', `demos/${demo}/${demo}.spec.ts`], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, PDG_RUN: '' },
      });
      expect(plain.status, plain.stdout + plain.stderr).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(buildDir, { recursive: true, force: true });
    }
  }, 180_000);
});
```

**Verify:** `npx vitest run tests/e2e-observe.test.ts` → `1 passed`; afterwards `ls demos` must not list `observe-check`.

---

## Prompt 20: docs/spec-reference.md

**Context:** Document the `ai` option. Two edits.
**Target File:** `docs/spec-reference.md` (edit)

**Change 1:**
Identifier: the table row that starts ``| `options.offsetMs` |``
Instruction: add this row directly after it.
```
| `options.ai` | Input for the AI steps, ignored when recording: a string (the hint) or `{ hint, context, instructions }`. A scene that has `ai` and no narration is filled in by `pdg narrate`. |
```

**Change 2:**
Identifier: the line that starts with ``Settings: `docs/config-reference.md`.``
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
````markdown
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

````

**Verify:** `npx vitest run tests/docs-drift.test.ts` → `2 passed`.

---

## Prompt 21: src/scaffold.ts

**Context:** The spec skeleton documents the `ai` option. Two edits.
**Target File:** `src/scaffold.ts` (edit)

**Change 1:**
Identifier: the line `    '//     offsetMs  delay before the narration starts, inside the scene',`
Instruction: add these two lines directly after it.
```ts
    '//     ai        input for the AI steps, ignored when recording: a hint string,',
    '//               or { hint, context, instructions }',
```

**Change 2:**
Identifier: the line `    "  // await demo.scene('slow-step', 'Take your time.', { padMs: 1000, offsetMs: 500 });",`
Instruction: add this line directly after it.
```ts
    "  // await demo.scene('ai-scene', null, { ai: 'What this scene shows, in a few words' });",
```

**Verify:** `npx vitest run tests/scaffold.test.ts` → `5 passed`.

---

## Prompt 22: docs/ai.md

**Context:** Documentation only.
**Target File:** `docs/ai.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# AI input and observe

## What the AI steps will use

| Level | Where it lives |
|---|---|
| The product | `ai.title`, `ai.description`, `ai.context`, `ai.style` in `pdg.config.ts` |
| One demo | the same settings in `demos/<name>/demo.config.ts` |
| One scene | the `ai` option of `demo.scene(...)` in the spec (`hint`, `context`, `instructions`) |
| What is on screen | captured by `pdg observe`: screenshots and page text at every scene boundary |

The spec is the single source of truth: nothing AI-related is kept in a separate file.

## The ai option

```ts
await demo.scene('dates', null, { ai: 'Change the range to September and compare with the previous period' });
```

A string is the hint. The object form adds `context` (facts for this scene) and `instructions` (steering for this scene only). The option is ignored by collect, record and the normal test run. A scene with an `ai` option and no narration is the opt-in for `pdg narrate` (coming in AI-4); scenes without `ai` are never filled in automatically.

## pdg observe

```
node bin/pdg.js observe <demo>
```

Runs the test fast (no video, no `slowMo`) and writes, in `.build/<demo>/`:

- `observe/NN-<scene>.jpg`: screenshot of the viewport when scene `<scene>` starts (the last one, `end`, when the test ends), downscaled to `ai.observe.imageWidth` pixels;
- `observe/NN-<scene>.txt`: the text of the page and of every iframe (`innerText`);
- `observe/NN-<scene>.aria.txt`: accessibility snapshot of the page including iframes (long, for later use);
- `observe.json`: the list of states and scenes. A scene's `before` is the state when it starts and its `after` the state when the next scene starts, so the AI sees what the scene changed;
- `narration.json`: the same file `collect` writes.

A capture that fails (for example a closed page) does not fail the run: the problem is stored in the state's `error`.

## Models

`ai.narration` writes the text, `ai.vision` reads screenshots, `ai.implementer` is reserved for later steps. All three have the same settings (`baseURL`, `model`, `apiKey`, `temperature`, `maxTokens`, `timeoutMs`, `retries`, `jsonMode`, `extra`). They can point to the same server.

```
node bin/pdg.js llm-check                                    # narration model
node bin/pdg.js llm-check --role vision --image .build/<demo>/observe/00-<scene>.jpg
```

A model that thinks before answering needs `extra: { chat_template_kwargs: { enable_thinking: false } }` (check with `llm-check`). Images are sent as base64 data URLs; keep `ai.observe.imageWidth` small, because every image costs tokens.
````

**Verify:** none.

---

## Review gate AI-2 (human)

1. `npm run check`: all tests pass. If AI-1-fixes-1 is applied, the totals are 57 test files and 333 tests (315 + 4 + 9 + 1 + 4 + 1; the collector, observe-demo, observe-stage, llm-check and e2e-observe tests).
2. Add `ai` options to two or three scenes of `demos/gsc-demo/gsc-demo.spec.ts`, for example `await demo.scene('dates-intro', 'your narration', { ai: 'Change the date range to September and compare with the previous period' });`, then run:
```
node bin/pdg.js observe gsc-demo
ls .build/gsc-demo/observe
```
   Paste the summary. Open two of the JPEG files and one `.txt` file: tell me whether the screenshot shows what the scene is about (your GSC page is long, a viewport screenshot shows only the top part unless the page scrolled to the element), whether the page text contains the numbers and labels a narrator would mention, and how large the text files are.
3. Vision check. Start your LFM3-Omni server (any port) and put it in the config:
```ts
ai: { vision: { baseURL: 'http://localhost:8090/v1', model: 'lfm3-omni', temperature: 0 } },
```
   then run `node bin/pdg.js llm-check --role vision --image .build/gsc-demo/observe/00-dates-intro.jpg` (use any file that exists) and paste the output: whether images are accepted by your build, the sentence it produces about your screenshot, latency and prompt tokens (they show what one image costs).
4. Tell me the result of AI-1-fixes-1 (the `llm-check` for the narration role).

If anything fails, send me the failing prompt number and the full output. Do not continue to AI-3 until AI-2 is green. AI-3 builds the brief (evidence compaction, context budget), the narration generator with its quality checks and the evaluation harness that compares the levels (steps only, plus hint and context, plus page text, plus vision), using your reference narrations.
