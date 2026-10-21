# prd-demo-gen — E0 Implementation Plan (Setup & Contracts)

**Scope:** repo scaffold, pinned dependencies, zod schemas for the 3 artifacts + config, committed fixtures, io helpers, `doctor`, CLI skeleton.
**Exit criteria:** `npm test` passes, `npm run typecheck` passes, `node bin/pdg.js --help` and `node bin/pdg.js doctor` work, invalid data is rejected by tests.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create only the Target File. Do not create or edit any other file.
2. Copy code exactly. Do not rename, reformat, "improve" or add comments/imports that are not shown.
3. Do not change any version number.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not try to fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS (no `"type": "module"`), TypeScript run through `tsx` (no build step), tests with Vitest.

Prompts must be run in order (each depends on the previous ones).

---

## Prompt 1: package.json

**Context:** Empty directory (the repo root). No files exist yet. This file pins exact dependency versions.
**Target File:** `package.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "name": "prd-demo-gen",
  "version": "0.1.0",
  "private": true,
  "description": "Automated narrated product demo videos from Playwright tests",
  "bin": { "pdg": "bin/pdg.js" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "pdg": "tsx src/cli.ts"
  },
  "dependencies": {
    "@playwright/test": "1.64.1",
    "commander": "15.0.0",
    "playwright-core": "1.64.1",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "tsx": "4.23.15",
    "typescript": "7.0.2",
    "vitest": "5.0.5"
  }
}
```

**Verify:** run in order:
```
git init
npm install
npm install --save-dev --save-exact @types/node@24
npx playwright install chromium
npx tsc --version
```
Expected: `npm install` succeeds; `npx tsc --version` prints `Version 7.0.2`; `package.json` now also lists `@types/node` with an exact version starting with `24.`; chromium downloads (or says it is already installed).

---

## Prompt 2: tsconfig.json

**Context:** `package.json` exists and dependencies are installed. TypeScript is only used for type-checking (`tsc --noEmit`); execution is done by `tsx`.
**Target File:** `tsconfig.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "tests", "demos", "playwright.config.ts", "vitest.config.ts"]
}
```

**Verify:** none yet (type-check runs after Prompt 5).

---

## Prompt 3: vitest.config.ts

**Context:** Vitest runs all `*.test.ts` files inside `tests/`. Playwright spec files (`*.spec.ts`, added in later epics) must NOT be picked up by Vitest.
**Target File:** `vitest.config.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
```

**Verify:** none yet.

---

## Prompt 4: .gitignore

**Context:** Generated output goes to `.build/`; it must never be committed.
**Target File:** `.gitignore` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```
node_modules/
.build/
test-results/
playwright-report/
*.log
```

**Verify:** none.

---

## Prompt 5: tests/smoke.test.ts

**Context:** First test. It proves the pinned dependencies are installed and behave as the rest of the plan assumes (especially zod 4 `.prefault`, which later prompts rely on).
**Target File:** `tests/smoke.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { Command } from 'commander';

function pkgVersion(name: string): string {
  const file = path.join(process.cwd(), 'node_modules', name, 'package.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).version;
}

describe('dependency smoke test', () => {
  it('has the pinned versions installed', () => {
    expect(pkgVersion('zod')).toBe('4.6.7');
    expect(pkgVersion('commander')).toBe('15.0.0');
    expect(pkgVersion('@playwright/test')).toBe('1.64.1');
    expect(pkgVersion('playwright-core')).toBe('1.64.1');
    expect(pkgVersion('vitest')).toBe('5.0.5');
    expect(pkgVersion('tsx')).toBe('4.23.15');
    expect(pkgVersion('typescript')).toBe('7.0.2');
  });

  it('zod parses an object', () => {
    expect(z.object({ a: z.number() }).parse({ a: 1 })).toEqual({ a: 1 });
  });

  it('zod prefault fills nested defaults', () => {
    const schema = z.object({
      inner: z.object({ n: z.number().default(5) }).prefault({}),
    });
    expect(schema.parse({})).toEqual({ inner: { n: 5 } });
  });

  it('commander parses an argument', () => {
    const program = new Command();
    let got = '';
    program.argument('<x>').action((x: string) => {
      got = x;
    });
    program.parse(['node', 'test', 'hi']);
    expect(got).toBe('hi');
  });
});
```

**Verify:**
```
npx vitest run
npx tsc --noEmit
```
Expected: `4 passed`; `tsc` prints nothing and exits 0. If anything fails, STOP and paste the output (this is the dependency-risk checkpoint).

---

## Prompt 6: src/schemas/narration.ts

**Context:** `narration.json` is the output of the `collect` stage: one entry per `demo.scene()` call. Times are integer milliseconds. A scene with `narration: null` is a silent scene. Scene ids are kebab-case and unique.
**Target File:** `src/schemas/narration.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';

export const SCENE_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const NarrationSceneSchema = z.object({
  id: z.string().regex(SCENE_ID_PATTERN, 'scene id must be kebab-case'),
  order: z.number().int().min(0),
  narration: z.string().min(1).nullable(),
  caption: z.string().min(1).nullable(),
  tts: z.string().min(1).nullable(),
  padMs: z.number().int().min(0).nullable(),
  offsetMs: z.number().int().min(0),
});

export const NarrationFileSchema = z
  .object({
    version: z.literal(1),
    demo: z.string().min(1),
    scenes: z.array(NarrationSceneSchema),
  })
  .refine((f) => new Set(f.scenes.map((s) => s.id)).size === f.scenes.length, {
    message: 'duplicate scene id',
    path: ['scenes'],
  });

export type NarrationScene = z.infer<typeof NarrationSceneSchema>;
export type NarrationFile = z.infer<typeof NarrationFileSchema>;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 7: src/schemas/durations.ts

**Context:** `durations.json` is the output of the `synthesize` stage. `hash` is `sha256:` followed by 64 lowercase hex characters. `scenes` is a map from scene id to its audio file entry.
**Target File:** `src/schemas/durations.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';

export const DurationEntrySchema = z.object({
  file: z.string().min(1),
  durationMs: z.number().int().positive(),
  hash: z.string().regex(/^sha256:[0-9a-f]{64}$/, 'hash must be sha256:<64 hex chars>'),
});

export const DurationsFileSchema = z.object({
  version: z.literal(1),
  tts: z.object({
    baseURL: z.string().min(1),
    model: z.string().min(1),
    voice: z.string().min(1),
    speed: z.number().positive(),
  }),
  scenes: z.record(z.string(), DurationEntrySchema),
});

export type DurationEntry = z.infer<typeof DurationEntrySchema>;
export type DurationsFile = z.infer<typeof DurationsFileSchema>;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: src/schemas/timeline.ts

**Context:** `timeline.json` is written by the `record` stage. Scenes are sequential and never overlap. A silent scene has `narrationStartMs: null`, `audioMs: 0`, `caption: null`, `text: null`.
**Target File:** `src/schemas/timeline.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';

export const TimelineSceneSchema = z
  .object({
    id: z.string().regex(SCENE_ID_PATTERN, 'scene id must be kebab-case'),
    startMs: z.number().int().min(0),
    narrationStartMs: z.number().int().min(0).nullable(),
    audioMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
    caption: z.string().nullable(),
    text: z.string().nullable(),
  })
  .refine((s) => s.endMs >= s.startMs, {
    message: 'endMs must be >= startMs',
    path: ['endMs'],
  });

export const TimelineFileSchema = z
  .object({
    version: z.literal(1),
    demo: z.string().min(1),
    video: z.string().min(1),
    size: z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
    preRollMs: z.number().int().min(0),
    scenes: z.array(TimelineSceneSchema),
  })
  .refine((f) => f.scenes.every((s, i) => i === 0 || s.startMs >= f.scenes[i - 1].endMs), {
    message: 'scenes overlap or are out of order',
    path: ['scenes'],
  });

export type TimelineScene = z.infer<typeof TimelineSceneSchema>;
export type TimelineFile = z.infer<typeof TimelineFileSchema>;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: src/schemas/config.ts

**Context:** Global tool configuration. Every field has a default, so `ConfigSchema.parse({})` returns a complete config. Nested objects use `.prefault({})` (zod 4) so their own field defaults apply when the object is omitted. `slowMo` is the baseline Playwright pacing (ms) used by record mode.
**Target File:** `src/schemas/config.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';

const TtsSchema = z.object({
  baseURL: z.string().min(1).default('http://localhost:8880/v1'),
  model: z.string().min(1).default('kokoro'),
  voice: z.string().min(1).default('af_heart'),
  format: z.literal('wav').default('wav'),
  speed: z.number().positive().default(1),
  extra: z.record(z.string(), z.unknown()).default({}),
  apiKey: z.string().optional(),
});

const VideoSchema = z.object({
  width: z.number().int().positive().default(1280),
  height: z.number().int().positive().default(800),
  fps: z.number().int().positive().default(30),
});

const CaptionsSchema = z.object({
  fontName: z.string().default('Arial'),
  fontSize: z.number().int().positive().default(24),
  primaryColour: z.string().default('&H00FFFFFF'),
  outlineColour: z.string().default('&H00000000'),
  borderStyle: z.number().int().default(1),
  marginV: z.number().int().min(0).default(40),
  maxCharsPerLine: z.number().int().positive().default(42),
  maxLines: z.number().int().positive().default(2),
  minCueMs: z.number().int().positive().default(800),
});

const AudioSchema = z.object({
  loudnessLUFS: z.number().default(-16),
  trimSilence: z.boolean().default(true),
});

export const ConfigSchema = z.object({
  tts: TtsSchema.prefault({}),
  padMs: z.number().int().min(0).default(400),
  slowMo: z.number().int().min(0).default(1000),
  video: VideoSchema.prefault({}),
  syncOffsetMs: z.number().int().default(0),
  captions: CaptionsSchema.prefault({}),
  audio: AudioSchema.prefault({}),
  pronunciations: z.record(z.string(), z.string()).default({}),
});

export type Config = z.output<typeof ConfigSchema>;
export type ConfigInput = z.input<typeof ConfigSchema>;

export function defineConfig(config: ConfigInput): ConfigInput {
  return config;
}

export function resolveConfig(raw: unknown = {}): Config {
  return ConfigSchema.parse(raw);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: src/schemas/index.ts

**Context:** Single import point for all schemas. Later code imports from `./schemas/index`.
**Target File:** `src/schemas/index.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export * from './narration';
export * from './durations';
export * from './timeline';
export * from './config';
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 11: src/io.ts

**Context:** All artifact files are read and written through these helpers, so every file is validated by its zod schema. Artifacts live in `<root>/.build/<demo>/`.
**Target File:** `src/io.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { z } from 'zod';

export const BUILD_ROOT = '.build';

export function buildDir(demo: string, root: string = process.cwd()): string {
  return path.join(root, BUILD_ROOT, demo);
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}

export function readJson<T>(file: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: cannot read JSON (${(e as Error).message})`);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(`${file}: invalid (${formatIssues(result.error)})`);
  }
  return result.data;
}

export function writeJson<T>(file: string, schema: z.ZodType<T>, data: T): void {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(`${file}: refusing to write invalid data (${formatIssues(result.error)})`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result.data, null, 2) + '\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: fixtures/gsc/narration.json

**Context:** Sample `collect` output for the "gsc-insight" demo: three narrated scenes (one with a `tts` override, one with a `caption` override) and one silent scene.
**Target File:** `fixtures/gsc/narration.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and the folders) with exactly this content.
```json
{
  "version": 1,
  "demo": "gsc-insight",
  "scenes": [
    {
      "id": "load-data",
      "order": 0,
      "narration": "First, we load the four Search Console exports.",
      "caption": null,
      "tts": null,
      "padMs": null,
      "offsetMs": 0
    },
    {
      "id": "date-range",
      "order": 1,
      "narration": "Next, we choose a date range and compare it with the previous period.",
      "caption": "Choose a date range and compare it with the previous period.",
      "tts": null,
      "padMs": 600,
      "offsetMs": 0
    },
    {
      "id": "page-filters",
      "order": 2,
      "narration": "Page filters let us focus on a group of pages, for example URLs containing \"tool\".",
      "caption": null,
      "tts": "Page filters let us focus on a group of pages, for example U R Ls containing tool.",
      "padMs": null,
      "offsetMs": 250
    },
    {
      "id": "outro",
      "order": 3,
      "narration": null,
      "caption": null,
      "tts": null,
      "padMs": null,
      "offsetMs": 0
    }
  ]
}
```

**Verify:** `node -e "JSON.parse(require('fs').readFileSync('fixtures/gsc/narration.json','utf8')); console.log('ok')"` → `ok`

---

## Prompt 13: fixtures/gsc/durations.json

**Context:** Sample `synthesize` output matching `narration.json` (three narrated scenes, none for the silent `outro`). Each hash is `sha256:` + exactly 64 hex characters (the 8-character groups below are repeated 8 times).
**Target File:** `fixtures/gsc/durations.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "version": 1,
  "tts": {
    "baseURL": "http://localhost:8880/v1",
    "model": "kokoro",
    "voice": "af_heart",
    "speed": 1
  },
  "scenes": {
    "load-data": {
      "file": "audio/load-data.wav",
      "durationMs": 2840,
      "hash": "sha256:deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
    },
    "date-range": {
      "file": "audio/date-range.wav",
      "durationMs": 4100,
      "hash": "sha256:cafebabecafebabecafebabecafebabecafebabecafebabecafebabecafebabe"
    },
    "page-filters": {
      "file": "audio/page-filters.wav",
      "durationMs": 5200,
      "hash": "sha256:0123abcd0123abcd0123abcd0123abcd0123abcd0123abcd0123abcd0123abcd"
    }
  }
}
```

**Verify:** `node -e "JSON.parse(require('fs').readFileSync('fixtures/gsc/durations.json','utf8')); console.log('ok')"` → `ok`

---

## Prompt 14: fixtures/gsc/timeline.json

**Context:** Sample `record` output. Scenes are consecutive (each `startMs` equals the previous `endMs`). The silent scene has null narration fields.
**Target File:** `fixtures/gsc/timeline.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "version": 1,
  "demo": "gsc-insight",
  "video": "video.webm",
  "size": { "width": 1280, "height": 800 },
  "preRollMs": 1200,
  "scenes": [
    {
      "id": "load-data",
      "startMs": 1200,
      "narrationStartMs": 1200,
      "audioMs": 2840,
      "endMs": 4440,
      "caption": "First, we load the four Search Console exports.",
      "text": "First, we load the four Search Console exports."
    },
    {
      "id": "date-range",
      "startMs": 4440,
      "narrationStartMs": 4440,
      "audioMs": 4100,
      "endMs": 9140,
      "caption": "Choose a date range and compare it with the previous period.",
      "text": "Next, we choose a date range and compare it with the previous period."
    },
    {
      "id": "page-filters",
      "startMs": 9140,
      "narrationStartMs": 9390,
      "audioMs": 5200,
      "endMs": 15190,
      "caption": "Page filters let us focus on a group of pages, for example URLs containing \"tool\".",
      "text": "Page filters let us focus on a group of pages, for example U R Ls containing tool."
    },
    {
      "id": "outro",
      "startMs": 15190,
      "narrationStartMs": null,
      "audioMs": 0,
      "endMs": 17190,
      "caption": null,
      "text": null
    }
  ]
}
```

**Verify:** `node -e "JSON.parse(require('fs').readFileSync('fixtures/gsc/timeline.json','utf8')); console.log('ok')"` → `ok`

---

## Prompt 15: tests/schemas-narration-durations.test.ts

**Context:** Tests for the narration and durations schemas using the committed fixtures. Invalid cases are built by mutating a valid fixture in memory.
**Target File:** `tests/schemas-narration-durations.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { NarrationFileSchema, DurationsFileSchema } from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const narration = () => readJson(fixture('narration.json'), NarrationFileSchema);
const durations = () => readJson(fixture('durations.json'), DurationsFileSchema);

describe('narration schema', () => {
  it('accepts the fixture', () => {
    expect(narration().scenes).toHaveLength(4);
  });

  it('allows null narration (silent scene)', () => {
    expect(narration().scenes[3].narration).toBeNull();
  });

  it('rejects a duplicate scene id', () => {
    const f = narration();
    f.scenes[1].id = f.scenes[0].id;
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a non-kebab-case id', () => {
    const f = narration();
    f.scenes[0].id = 'Load_Data';
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects an empty narration string', () => {
    const f = narration();
    f.scenes[0].narration = '';
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a negative offsetMs', () => {
    const f = narration();
    f.scenes[0].offsetMs = -1;
    expect(NarrationFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a wrong version', () => {
    expect(NarrationFileSchema.safeParse({ ...narration(), version: 2 }).success).toBe(false);
  });
});

describe('durations schema', () => {
  it('accepts the fixture', () => {
    expect(Object.keys(durations().scenes)).toEqual(['load-data', 'date-range', 'page-filters']);
  });

  it('rejects a bad hash', () => {
    const f = durations();
    f.scenes['load-data'].hash = 'md5:abc';
    expect(DurationsFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects durationMs of 0', () => {
    const f = durations();
    f.scenes['load-data'].durationMs = 0;
    expect(DurationsFileSchema.safeParse(f).success).toBe(false);
  });

  it('rejects a missing tts.voice', () => {
    const f = structuredClone(durations()) as Record<string, any>;
    delete f.tts.voice;
    expect(DurationsFileSchema.safeParse(f).success).toBe(false);
  });
});
```

**Verify:** `npx vitest run tests/schemas-narration-durations.test.ts` → `11 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 16: tests/schemas-timeline-config.test.ts

**Context:** Tests for the timeline and config schemas.
**Target File:** `tests/schemas-timeline-config.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { TimelineFileSchema, ConfigSchema, resolveConfig } from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const timeline = () => readJson(fixture('timeline.json'), TimelineFileSchema);

describe('timeline schema', () => {
  it('accepts the fixture (including the silent scene)', () => {
    const t = timeline();
    expect(t.scenes).toHaveLength(4);
    expect(t.scenes[3].narrationStartMs).toBeNull();
  });

  it('rejects endMs < startMs', () => {
    const t = timeline();
    t.scenes[0].endMs = t.scenes[0].startMs - 1;
    expect(TimelineFileSchema.safeParse(t).success).toBe(false);
  });

  it('rejects overlapping scenes', () => {
    const t = timeline();
    t.scenes[1].startMs = t.scenes[0].endMs - 1;
    expect(TimelineFileSchema.safeParse(t).success).toBe(false);
  });

  it('rejects a zero video width', () => {
    const t = timeline();
    t.size.width = 0;
    expect(TimelineFileSchema.safeParse(t).success).toBe(false);
  });
});

describe('config schema', () => {
  it('fills every default from an empty object', () => {
    const c = resolveConfig({});
    expect(c.padMs).toBe(400);
    expect(c.slowMo).toBe(1000);
    expect(c.syncOffsetMs).toBe(0);
    expect(c.tts.model).toBe('kokoro');
    expect(c.tts.voice).toBe('af_heart');
    expect(c.tts.format).toBe('wav');
    expect(c.video).toEqual({ width: 1280, height: 800, fps: 30 });
    expect(c.captions.maxCharsPerLine).toBe(42);
    expect(c.captions.maxLines).toBe(2);
    expect(c.audio.loudnessLUFS).toBe(-16);
    expect(c.pronunciations).toEqual({});
  });

  it('keeps other defaults when one nested field is overridden', () => {
    const c = resolveConfig({ tts: { voice: 'bf_emma' } });
    expect(c.tts.voice).toBe('bf_emma');
    expect(c.tts.model).toBe('kokoro');
  });

  it('rejects a negative padMs', () => {
    expect(ConfigSchema.safeParse({ padMs: -1 }).success).toBe(false);
  });

  it('rejects tts.format other than wav', () => {
    expect(ConfigSchema.safeParse({ tts: { format: 'mp3' } }).success).toBe(false);
  });
});
```

**Verify:** `npx vitest run tests/schemas-timeline-config.test.ts` → `8 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 17: tests/io.test.ts

**Context:** Tests for `src/io.ts` using a temporary directory.
**Target File:** `tests/io.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { NarrationFileSchema } from '../src/schemas/index';

const validFile = {
  version: 1 as const,
  demo: 'demo-a',
  scenes: [
    { id: 'one', order: 0, narration: 'Hello.', caption: null, tts: null, padMs: null, offsetMs: 0 },
  ],
};

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-io-'));
}

describe('io helpers', () => {
  it('buildDir joins root, .build and demo', () => {
    expect(buildDir('x', '/r')).toBe(path.join('/r', '.build', 'x'));
  });

  it('round-trips a valid file and creates parent folders', () => {
    const file = path.join(tmp(), 'a', 'b', 'narration.json');
    writeJson(file, NarrationFileSchema, validFile);
    expect(readJson(file, NarrationFileSchema)).toEqual(validFile);
  });

  it('refuses to write invalid data', () => {
    const file = path.join(tmp(), 'narration.json');
    const bad = { ...validFile, version: 2 as unknown as 1 };
    expect(() => writeJson(file, NarrationFileSchema, bad)).toThrow(/refusing to write/);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('throws a clear error for a missing file', () => {
    const file = path.join(tmp(), 'missing.json');
    expect(() => readJson(file, NarrationFileSchema)).toThrow(/cannot read JSON/);
  });

  it('throws a clear error for invalid content', () => {
    const file = path.join(tmp(), 'bad.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, demo: '', scenes: [] }));
    expect(() => readJson(file, NarrationFileSchema)).toThrow(/invalid/);
  });
});
```

**Verify:** `npx vitest run tests/io.test.ts` → `5 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 18: scripts/make-fixtures.sh

**Context:** Generates small media fixtures with ffmpeg (two sine-tone WAVs at 24 kHz mono, matching Kokoro's output rate, and a 20-second 1280x800 test video). The generated files are committed to git.
**Target File:** `scripts/make-fixtures.sh` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content, then make it executable (`chmod +x scripts/make-fixtures.sh`).
```bash
#!/usr/bin/env bash
set -euo pipefail

out="fixtures/media"
mkdir -p "$out"

ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=440:duration=1" -ar 24000 -ac 1 "$out/tone-1s.wav"
ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=660:duration=2" -ar 24000 -ac 1 "$out/tone-2s.wav"
ffmpeg -y -loglevel error -f lavfi -i "testsrc=size=1280x800:rate=25:duration=20" \
  -c:v libvpx -b:v 1M -pix_fmt yuv420p "$out/sample-20s.webm"

echo "fixtures written to $out"
```

**Verify:**
```
./scripts/make-fixtures.sh
ffprobe -v error -show_entries format=duration -of csv=p=0 fixtures/media/tone-2s.wav
ffprobe -v error -show_entries format=duration -of csv=p=0 fixtures/media/sample-20s.webm
```
Expected: last line of the script is `fixtures written to fixtures/media`; the two durations print roughly `2.0` and `20.0` (small deviations are fine). If ffmpeg reports an unknown encoder `libvpx`, STOP and paste the error.

---

## Prompt 19: src/doctor.ts

**Context:** `pdg doctor` checks the environment. Required checks (node, ffmpeg, ffprobe, ffmpeg `subtitles` filter, Playwright chromium) make the exit code 1 when they fail. The TTS endpoint check is optional (warning only). Formatting and exit code logic are pure functions so they can be tested.
**Target File:** `src/doctor.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 20: tests/doctor.test.ts

**Context:** Tests only the pure functions of `src/doctor.ts` (no real ffmpeg or network calls).
**Target File:** `tests/doctor.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { formatChecks, doctorExitCode, type Check } from '../src/doctor';

const good: Check = { name: 'a', ok: true, detail: 'x', required: true };
const badRequired: Check = { name: 'b', ok: false, detail: 'x', required: true };
const badOptional: Check = { name: 'c', ok: false, detail: 'x', required: false };

describe('doctor helpers', () => {
  it('formats ok, failed-required and failed-optional checks', () => {
    expect(formatChecks([good, badRequired, badOptional])).toBe('✓ a: x\n✗ b: x\n! c: x');
  });

  it('exit code is 0 when all required checks pass', () => {
    expect(doctorExitCode([good])).toBe(0);
    expect(doctorExitCode([good, badOptional])).toBe(0);
  });

  it('exit code is 1 when a required check fails', () => {
    expect(doctorExitCode([good, badRequired])).toBe(1);
  });
});
```

**Verify:** `npx vitest run tests/doctor.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 21: src/cli.ts

**Context:** CLI entry. Stage commands are placeholders for now (later epics replace them one by one): they print "not implemented yet" to stderr and set exit code 2. `doctor` is real. The TTS URL comes from the default config.
**Target File:** `src/cli.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { Command } from 'commander';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { resolveConfig } from './schemas/index';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'] as const;

for (const stage of STAGES) {
  program
    .command(`${stage} <demo>`)
    .description(`run the ${stage} stage`)
    .action((demo: string) => {
      console.error(`pdg ${stage} ${demo}: not implemented yet`);
      process.exitCode = 2;
    });
}

program
  .command('doctor')
  .description('check the environment')
  .action(async () => {
    const config = resolveConfig({});
    const checks = [...runChecks(), await checkTts(config.tts.baseURL)];
    console.log(formatChecks(checks));
    process.exitCode = doctorExitCode(checks);
  });

program.parseAsync(process.argv).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
```

**Verify:**
```
npx tsc --noEmit
npx tsx src/cli.ts --help
```
Expected: `tsc` no output; help lists `collect`, `synthesize`, `record`, `captions`, `audio`, `render`, `doctor`.

---

## Prompt 22: bin/pdg.js

**Context:** The executable. It registers `tsx` so the TypeScript sources run directly, then loads the CLI.
**Target File:** `bin/pdg.js` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content, then make it executable (`chmod +x bin/pdg.js`).
```js
#!/usr/bin/env node
require('tsx/cjs');
require('../src/cli.ts');
```

**Verify:**
```
node bin/pdg.js --help
node bin/pdg.js doctor
echo "exit: $?"
node bin/pdg.js collect demo-a
echo "exit: $?"
```
Expected:
- `--help` lists the commands.
- `doctor` prints 6 lines; each starts with `✓`, `✗` or `!`. The TTS line starting with `!` is fine while Kokoro is not running. Exit code is `0` if no required line has `✗`.
- `collect demo-a` prints `pdg collect demo-a: not implemented yet` and `exit: 2`.

---

## Review gate E0 (human)

Run:
```
npm test
npm run typecheck
node bin/pdg.js doctor
ls fixtures/gsc fixtures/media
git add -A && git commit -m "E0: setup and contracts"
```
Check:
1. `npm test`: 5 test files, 31 tests, all passed (4 + 11 + 8 + 5 + 3).
2. `npm run typecheck`: silent.
3. `doctor`: all five required lines show `✓`. If `playwright chromium` shows `✗`, run `npx playwright install chromium`. If `subtitles filter` shows `✗`, ffmpeg lacks libass (it should not, per your earlier check).
4. Fixtures exist: 3 JSON files and 3 media files; play `fixtures/media/tone-2s.wav` and `sample-20s.webm` once to confirm they are valid.

If anything fails, send me the failing prompt number and the full output. Do not continue to E1 until E0 is green.
