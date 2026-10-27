# prd-demo-gen — E6 Implementation Plan (Orchestration & hygiene)

**Scope:** per-demo config overrides, `pdg run <demo>` (whole pipeline, skipping stages whose inputs did not change, `--from/--to/--force`, log file), `pdg lint <demo>`, `pdg preview <demo>` (static review page), `pdg new <name>` (scaffold), secrets/PII guidance.
**Exit criteria:** one command (`pdg run <demo>`) produces the final video from a marked-up test and a second run skips everything; `lint` flags long narration, unspelled acronyms, emails, missing/stale audio, overruns and long silent tails; `preview` writes a page with the narration, audio players and warnings.

## Design rules (already decided)

- **Per-demo override:** `demos/<name>/demo.config.ts` (default export, partial config) is deep-merged over `pdg.config.ts` (objects merge, arrays and primitives are replaced). All stage commands load the merged config for their demo.
- **Skipping:** `.build/<demo>/manifest.json` stores, per stage, a hash of its inputs (file contents + the relevant config values). A stage is skipped when its input hash matches and its output files exist. `--from <stage>` always re-runs that stage (use it after the application under test changed, because the app itself is not an input); `--force` re-runs every selected stage.
- **Stage inputs:** collect = spec; synthesize = narration.json + tts/pronunciations/audio config + mock flag; record = spec + durations.json + video/slowMo/padMs/trace config; captions = timeline.json + captions config + syncOffsetMs; audio = timeline.json + durations.json + syncOffsetMs; render = video.webm + timeline.json + narration.wav + captions.srt + fps/captions config + draft flag.
- **Lint** only warns (exit code 1 only with `--strict`). Checks: narration longer than `lint.maxNarrationMs` at `lint.msPerChar` (measured speech rate 54 ms per character), all-caps words not in `pronunciations`, email addresses in narration, missing or stale audio, audio overrunning its scene, actions running more than `lint.maxTailMs` after the narration ended, silent scenes longer than `lint.maxSilentSceneMs`. Duplicate scene ids are already rejected at collect time.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any file from E0 to E5 unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest.

Prompts must be run in order.

---

## Prompt 1: src/schemas/config.ts

**Context:** Add the lint thresholds to the config. Two edits.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: the line `export const ConfigSchema = z.object({`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
const LintSchema = z.object({
  msPerChar: z.number().positive().default(54),
  maxNarrationMs: z.number().int().positive().default(20000),
  maxTailMs: z.number().int().positive().default(4000),
  maxSilentSceneMs: z.number().int().positive().default(10000),
});
```

**Change 2:**
Identifier: inside `ConfigSchema`, the line `  audio: AudioSchema.prefault({}),`
Instruction: add this line directly after it.
```ts
  lint: LintSchema.prefault({}),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/deep-merge.ts

**Context:** Merges a per-demo config over the global config: plain objects are merged key by key, everything else (including arrays) from the override replaces the base; `undefined` overrides are ignored; inputs are not mutated.
**Target File:** `src/deep-merge.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepMerge(base: unknown, override: unknown): unknown {
  if (override === undefined) return base;
  if (isPlainObject(base) && isPlainObject(override)) {
    const out: Record<string, unknown> = { ...base };
    for (const key of Object.keys(override)) {
      out[key] = deepMerge(base[key], override[key]);
    }
    return out;
  }
  return override;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: tests/deep-merge.test.ts

**Context:** Tests for `deepMerge`.
**Target File:** `tests/deep-merge.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { deepMerge } from '../src/deep-merge';

describe('deepMerge', () => {
  it('merges nested objects and keeps untouched keys', () => {
    expect(deepMerge({ tts: { voice: 'a', speed: 1 }, padMs: 400 }, { tts: { voice: 'b' } })).toEqual({
      tts: { voice: 'b', speed: 1 },
      padMs: 400,
    });
  });

  it('replaces arrays instead of merging them', () => {
    expect(deepMerge({ list: [1, 2, 3] }, { list: [9] })).toEqual({ list: [9] });
  });

  it('ignores an undefined override', () => {
    expect(deepMerge({ a: 1 }, undefined)).toEqual({ a: 1 });
    expect(deepMerge({ a: 1 }, { a: undefined })).toEqual({ a: 1 });
  });

  it('lets a primitive override replace an object', () => {
    expect(deepMerge({ a: { b: 1 } }, { a: 5 })).toEqual({ a: 5 });
  });

  it('does not mutate its inputs', () => {
    const base = { a: { b: 1 } };
    const override = { a: { c: 2 } };
    deepMerge(base, override);
    expect(base).toEqual({ a: { b: 1 } });
    expect(override).toEqual({ a: { c: 2 } });
  });
});
```

**Verify:** `npx vitest run tests/deep-merge.test.ts` → `5 passed`.

---

## Prompt 4: src/config-loader.ts

**Context:** `loadConfig(root, demo?)` now merges `demos/<demo>/demo.config.ts` over `pdg.config.ts`. Both files are optional.
**Target File:** `src/config-loader.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { deepMerge } from './deep-merge';
import { resolveConfig, type Config } from './schemas/index';

export const CONFIG_FILE = 'pdg.config.ts';
export const DEMO_CONFIG_FILE = 'demo.config.ts';

function loadRaw(file: string): unknown {
  if (!fs.existsSync(file)) return {};
  const mod = require(file);
  return mod.default ?? mod;
}

export function loadConfig(root: string = process.cwd(), demo?: string): Config {
  const global = loadRaw(path.join(root, CONFIG_FILE));
  const local = demo === undefined ? {} : loadRaw(path.join(root, 'demos', demo, DEMO_CONFIG_FILE));
  return resolveConfig(deepMerge(global, local));
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 5: src/stages/collect.ts

**Context:** Use the per-demo config.
**Target File:** `src/stages/collect.ts` (edit)

**Change 1:**
Identifier: the line `  const runFile = writeRunFile('collect', demo, loadConfig(root), root);`
Instruction: replace it with:
```ts
  const runFile = writeRunFile('collect', demo, loadConfig(root, demo), root);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: src/stages/synthesize.ts

**Context:** Use the per-demo config.
**Target File:** `src/stages/synthesize.ts` (edit)

**Change 1:**
Identifier: the line `  const config = opts.config ?? loadConfig(root);`
Instruction: replace it with:
```ts
  const config = opts.config ?? loadConfig(root, demo);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 7: src/stages/record.ts

**Context:** Use the per-demo config (inside `recordStage` only; `runRecording` takes the config as an argument).
**Target File:** `src/stages/record.ts` (edit)

**Change 1:**
Identifier: the line `  const config = opts.config ?? loadConfig(root);`
Instruction: replace it with:
```ts
  const config = opts.config ?? loadConfig(root, demo);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: src/stages/captions.ts

**Context:** Use the per-demo config.
**Target File:** `src/stages/captions.ts` (edit)

**Change 1:**
Identifier: the line `  const config = opts.config ?? loadConfig(root);`
Instruction: replace it with:
```ts
  const config = opts.config ?? loadConfig(root, demo);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: src/stages/audio.ts

**Context:** Use the per-demo config.
**Target File:** `src/stages/audio.ts` (edit)

**Change 1:**
Identifier: the line `  const config = opts.config ?? loadConfig(root);`
Instruction: replace it with:
```ts
  const config = opts.config ?? loadConfig(root, demo);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: src/stages/render.ts

**Context:** Use the per-demo config.
**Target File:** `src/stages/render.ts` (edit)

**Change 1:**
Identifier: the line `  const config = opts.config ?? loadConfig(root);`
Instruction: replace it with:
```ts
  const config = opts.config ?? loadConfig(root, demo);
```

**Verify:**
```
npx tsc --noEmit
npx vitest run
```
Expected: `tsc` no output; all tests still pass (the per-demo change must not break anything).

---

## Prompt 11: src/pipeline/hash.ts

**Context:** Hash helpers for the skip logic. `hashFile` throws a helpful error when the file is missing (the earlier stage has not run). `hashJson` ignores key order. `combineHashes` is order-sensitive.
**Target File:** `src/pipeline/hash.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { stableStringify } from '../tts/cache';

export function hashFile(file: string): string {
  if (!fs.existsSync(file)) {
    throw new Error(`${file} not found; run the earlier pipeline stage first`);
  }
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function hashJson(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

export function combineHashes(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: src/pipeline/manifest.ts

**Context:** The manifest maps stage name to the input hash of its last successful run. A missing or corrupt manifest counts as empty. `appendLog` appends a line to `pipeline.log`.
**Target File:** `src/pipeline/manifest.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';

export type Manifest = Record<string, string>;

export function readManifest(dir: string): Manifest {
  const file = path.join(dir, 'manifest.json');
  if (!fs.existsSync(file)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Manifest) : {};
  } catch {
    return {};
  }
}

export function writeManifest(dir: string, manifest: Manifest): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

export function appendLog(dir: string, text: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'pipeline.log'), text.endsWith('\n') ? text : text + '\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 13: tests/pipeline-hash-manifest.test.ts

**Context:** Tests for the hash and manifest helpers.
**Target File:** `tests/pipeline-hash-manifest.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { combineHashes, hashFile, hashJson } from '../src/pipeline/hash';
import { appendLog, readManifest, writeManifest } from '../src/pipeline/manifest';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-manifest-'));

describe('hash helpers', () => {
  it('hashFile depends on the content only', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'same');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'same');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'other');
    expect(hashFile(path.join(dir, 'a.txt'))).toBe(hashFile(path.join(dir, 'b.txt')));
    expect(hashFile(path.join(dir, 'a.txt'))).not.toBe(hashFile(path.join(dir, 'c.txt')));
  });

  it('hashFile names the problem when the file is missing', () => {
    expect(() => hashFile(path.join(tmp(), 'missing.json'))).toThrow(/not found/);
  });

  it('hashJson ignores key order', () => {
    expect(hashJson({ a: 1, b: { c: 2, d: 3 } })).toBe(hashJson({ b: { d: 3, c: 2 }, a: 1 }));
    expect(hashJson({ a: 1 })).not.toBe(hashJson({ a: 2 }));
  });

  it('combineHashes is order sensitive', () => {
    expect(combineHashes(['a', 'b'])).not.toBe(combineHashes(['b', 'a']));
    expect(combineHashes(['a', 'b'])).toBe(combineHashes(['a', 'b']));
  });
});

describe('manifest and log', () => {
  it('round-trips a manifest', () => {
    const dir = tmp();
    writeManifest(dir, { collect: 'abc' });
    expect(readManifest(dir)).toEqual({ collect: 'abc' });
  });

  it('treats a missing manifest as empty', () => {
    expect(readManifest(tmp())).toEqual({});
  });

  it('treats a corrupt manifest as empty', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{ not json');
    expect(readManifest(dir)).toEqual({});
  });

  it('appends log lines', () => {
    const dir = tmp();
    appendLog(dir, 'one');
    appendLog(dir, 'two\n');
    expect(fs.readFileSync(path.join(dir, 'pipeline.log'), 'utf8')).toBe('one\ntwo\n');
  });
});
```

**Verify:** `npx vitest run tests/pipeline-hash-manifest.test.ts` → `8 passed`.

---

## Prompt 14: src/pipeline/orchestrator.ts

**Context:** The generic pipeline runner. Stages are objects with `inputs()` (hashes), `outputs()` (files), optional `before()` and `run()`. Rules: only stages between `from` and `to` are considered; a stage is skipped if not forced, its input key equals the manifest entry and all outputs exist; the stage named by `from` is always forced; `force` forces all; after each successful run the manifest is saved (so a failure keeps the earlier progress). Reasons: `forced`, `first run`, `output missing`, `inputs changed`, `inputs unchanged`.
**Target File:** `src/pipeline/orchestrator.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { combineHashes } from './hash';
import { readManifest, writeManifest } from './manifest';

export const STAGE_NAMES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export interface StageDef {
  name: StageName;
  inputs(): string[];
  outputs(): string[];
  before?(): void;
  run(): Promise<void> | void;
}

export interface RunOptions {
  from?: StageName;
  to?: StageName;
  force?: boolean;
}

export interface RunRow {
  stage: StageName;
  status: 'ran' | 'skipped';
  reason: string;
}

export async function runPipeline(stages: StageDef[], dir: string, opts: RunOptions = {}): Promise<RunRow[]> {
  const orderOf = (name: StageName): number => STAGE_NAMES.indexOf(name);
  const fromIndex = opts.from !== undefined ? orderOf(opts.from) : 0;
  const toIndex = opts.to !== undefined ? orderOf(opts.to) : STAGE_NAMES.length - 1;
  if (fromIndex > toIndex) throw new Error(`--from ${opts.from} comes after --to ${opts.to}`);

  const manifest = readManifest(dir);
  const rows: RunRow[] = [];

  for (const stage of stages) {
    const index = orderOf(stage.name);
    if (index < fromIndex || index > toIndex) continue;

    const key = combineHashes(stage.inputs());
    const forced = opts.force === true || (opts.from !== undefined && stage.name === opts.from);
    const outputsExist = stage.outputs().every((file) => fs.existsSync(file));

    if (!forced && manifest[stage.name] === key && outputsExist) {
      rows.push({ stage: stage.name, status: 'skipped', reason: 'inputs unchanged' });
      continue;
    }

    const reason = forced
      ? 'forced'
      : manifest[stage.name] === undefined
        ? 'first run'
        : !outputsExist
          ? 'output missing'
          : 'inputs changed';

    stage.before?.();
    await stage.run();
    manifest[stage.name] = key;
    writeManifest(dir, manifest);
    rows.push({ stage: stage.name, status: 'ran', reason });
  }
  return rows;
}

export function formatRunReport(rows: RunRow[]): string {
  return rows.map((r) => `${r.stage.padEnd(10)} ${r.status.padEnd(7)} ${r.reason}`).join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 15: tests/pipeline-orchestrator.test.ts

**Context:** Tests for `runPipeline` with fake stages that write marker files.
**Target File:** `tests/pipeline-orchestrator.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  STAGE_NAMES,
  formatRunReport,
  runPipeline,
  type RunRow,
  type StageDef,
} from '../src/pipeline/orchestrator';
import { readManifest } from '../src/pipeline/manifest';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-pipe-'));
  const log: string[] = [];
  const inputs: Record<string, string[]> = {};
  const failing = new Set<string>();
  const stages: StageDef[] = STAGE_NAMES.map((name) => ({
    name,
    inputs: () => inputs[name] ?? ['same'],
    outputs: () => [path.join(dir, `${name}.out`)],
    before: () => {
      log.push(`before:${name}`);
    },
    run: () => {
      if (failing.has(name)) throw new Error(`boom ${name}`);
      fs.writeFileSync(path.join(dir, `${name}.out`), 'ok');
      log.push(`run:${name}`);
    },
  }));
  return { dir, log, inputs, failing, stages };
}

const statuses = (rows: RunRow[]): string[] => rows.map((r) => `${r.stage}:${r.status}`);

describe('runPipeline', () => {
  it('runs every stage in order on the first run', async () => {
    const t = setup();
    const rows = await runPipeline(t.stages, t.dir);
    expect(rows.every((r) => r.status === 'ran' && r.reason === 'first run')).toBe(true);
    expect(t.log.filter((l) => l.startsWith('run:'))).toEqual(STAGE_NAMES.map((n) => `run:${n}`));
  });

  it('skips everything on the second run', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const rows = await runPipeline(t.stages, t.dir);
    expect(rows.every((r) => r.status === 'skipped' && r.reason === 'inputs unchanged')).toBe(true);
  });

  it('re-runs only the stage whose inputs changed', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    t.inputs.synthesize = ['changed'];
    const rows = await runPipeline(t.stages, t.dir);
    expect(statuses(rows)).toEqual([
      'collect:skipped',
      'synthesize:ran',
      'record:skipped',
      'captions:skipped',
      'audio:skipped',
      'render:skipped',
    ]);
    expect(rows[1].reason).toBe('inputs changed');
  });

  it('re-runs a stage whose output is missing', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    fs.rmSync(path.join(t.dir, 'record.out'));
    const rows = await runPipeline(t.stages, t.dir);
    const record = rows.find((r) => r.stage === 'record');
    expect(record).toEqual({ stage: 'record', status: 'ran', reason: 'output missing' });
  });

  it('--from forces that stage and only considers later stages', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const rows = await runPipeline(t.stages, t.dir, { from: 'record' });
    expect(statuses(rows)).toEqual(['record:ran', 'captions:skipped', 'audio:skipped', 'render:skipped']);
    expect(rows[0].reason).toBe('forced');
  });

  it('--to stops after the given stage', async () => {
    const t = setup();
    const rows = await runPipeline(t.stages, t.dir, { to: 'synthesize' });
    expect(statuses(rows)).toEqual(['collect:ran', 'synthesize:ran']);
  });

  it('--force re-runs every selected stage', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const rows = await runPipeline(t.stages, t.dir, { force: true });
    expect(rows.every((r) => r.status === 'ran' && r.reason === 'forced')).toBe(true);
  });

  it('rejects --from after --to', async () => {
    const t = setup();
    await expect(runPipeline(t.stages, t.dir, { from: 'audio', to: 'record' })).rejects.toThrow(/comes after/);
  });

  it('keeps progress when a stage fails and resumes afterwards', async () => {
    const t = setup();
    t.failing.add('record');
    await expect(runPipeline(t.stages, t.dir)).rejects.toThrow(/boom record/);
    expect(Object.keys(readManifest(t.dir))).toEqual(['collect', 'synthesize']);
    t.failing.clear();
    const rows = await runPipeline(t.stages, t.dir);
    expect(statuses(rows)).toEqual([
      'collect:skipped',
      'synthesize:skipped',
      'record:ran',
      'captions:ran',
      'audio:ran',
      'render:ran',
    ]);
  });

  it('calls before() only when a stage actually runs', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const beforeCount = t.log.filter((l) => l.startsWith('before:')).length;
    expect(beforeCount).toBe(6);
    await runPipeline(t.stages, t.dir);
    expect(t.log.filter((l) => l.startsWith('before:')).length).toBe(6);
  });
});

describe('formatRunReport', () => {
  it('prints one aligned line per stage', () => {
    const lines = formatRunReport([
      { stage: 'collect', status: 'ran', reason: 'first run' },
      { stage: 'synthesize', status: 'skipped', reason: 'inputs unchanged' },
    ]).split('\n');
    expect(lines[0]).toMatch(/^collect\s+ran\s+first run$/);
    expect(lines[1]).toMatch(/^synthesize\s+skipped\s+inputs unchanged$/);
  });
});
```

**Verify:** `npx vitest run tests/pipeline-orchestrator.test.ts` → `11 passed`.

---

## Prompt 16: src/lint.ts

**Context:** Pure lint checks. `lintNarration` (text only): estimated speech length (`normalised length * lint.msPerChar`) over `lint.maxNarrationMs`; all-caps words of 2 to 6 letters (`\b[A-Z]{2,6}\b`) that are not keys of `pronunciations` (checked on the spoken text, `tts` override if present); email addresses. `lintAudio`: narrated scenes without a durations entry (`missing-audio`) or with a hash that no longer matches (`stale-audio`). `lintRecording`: `overrun` (audio ends after the scene), `long-tail` (the scene continues more than `lint.maxTailMs` after the narration ended), `long-silent` (a scene without narration longer than `lint.maxSilentSceneMs`).
**Target File:** `src/lint.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { Config, DurationsFile, NarrationFile, TimelineFile } from './schemas/index';
import { sceneHash, speechText } from './tts/scene-hash';

export type LintCode =
  | 'long-narration'
  | 'acronym'
  | 'pii'
  | 'missing-audio'
  | 'stale-audio'
  | 'overrun'
  | 'long-tail'
  | 'long-silent';

export interface LintIssue {
  code: LintCode;
  scene: string;
  message: string;
}

export function lintNarration(narration: NarrationFile, config: Config): LintIssue[] {
  const issues: LintIssue[] = [];
  const known = new Set(Object.keys(config.pronunciations));
  for (const scene of narration.scenes) {
    if (scene.narration === null) continue;
    const spoken = scene.tts ?? scene.narration;

    const estimateMs = Math.round(speechText(spoken, config).length * config.lint.msPerChar);
    if (estimateMs > config.lint.maxNarrationMs) {
      issues.push({
        code: 'long-narration',
        scene: scene.id,
        message: `narration is about ${Math.round(estimateMs / 1000)} s long; consider splitting the scene`,
      });
    }

    for (const word of new Set(spoken.match(/\b[A-Z]{2,6}\b/g) ?? [])) {
      if (!known.has(word)) {
        issues.push({
          code: 'acronym',
          scene: scene.id,
          message: `"${word}" may not be pronounced as intended; add it to pronunciations or spell it out`,
        });
      }
    }

    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(spoken)) {
      issues.push({ code: 'pii', scene: scene.id, message: 'narration contains an email address' });
    }
  }
  return issues;
}

export function lintAudio(narration: NarrationFile, durations: DurationsFile | null, config: Config): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const scene of narration.scenes) {
    if (scene.narration === null) continue;
    const entry = durations?.scenes[scene.id];
    if (entry === undefined) {
      issues.push({ code: 'missing-audio', scene: scene.id, message: 'no synthesized audio; run "pdg synthesize"' });
      continue;
    }
    const expected = sceneHash(speechText(scene.tts ?? scene.narration, config), config);
    if (entry.hash !== expected) {
      issues.push({
        code: 'stale-audio',
        scene: scene.id,
        message: 'audio is out of date (text or settings changed); run "pdg synthesize"',
      });
    }
  }
  return issues;
}

export function lintRecording(timeline: TimelineFile, config: Config): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const scene of timeline.scenes) {
    if (scene.narrationStartMs !== null && scene.audioMs > 0) {
      const narrationEnd = scene.narrationStartMs + scene.audioMs;
      if (narrationEnd > scene.endMs) {
        issues.push({
          code: 'overrun',
          scene: scene.id,
          message: `audio ends ${narrationEnd - scene.endMs} ms after the scene ends`,
        });
      }
      const tail = scene.endMs - narrationEnd;
      if (tail > config.lint.maxTailMs) {
        issues.push({
          code: 'long-tail',
          scene: scene.id,
          message: `actions continue ${Math.round(tail / 1000)} s after the narration ends; consider a longer narration`,
        });
      }
    } else if (scene.endMs - scene.startMs > config.lint.maxSilentSceneMs) {
      issues.push({
        code: 'long-silent',
        scene: scene.id,
        message: `silent scene lasts ${Math.round((scene.endMs - scene.startMs) / 1000)} s`,
      });
    }
  }
  return issues;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 17: tests/lint.test.ts

**Context:** Tests for the three pure lint functions.
**Target File:** `tests/lint.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { lintAudio, lintNarration, lintRecording } from '../src/lint';
import { sceneHash, speechText } from '../src/tts/scene-hash';
import { resolveConfig, type DurationsFile, type NarrationFile, type TimelineFile } from '../src/schemas/index';

const config = resolveConfig({});

function narrationOf(scenes: { id: string; narration: string | null; tts?: string | null }[]): NarrationFile {
  return {
    version: 1,
    demo: 'd',
    scenes: scenes.map((s, i) => ({
      id: s.id,
      order: i,
      narration: s.narration,
      caption: null,
      tts: s.tts ?? null,
      padMs: null,
      offsetMs: 0,
    })),
  };
}

function timelineOf(
  scenes: { id: string; startMs: number; endMs: number; narrationStartMs: number | null; audioMs: number }[],
): TimelineFile {
  return {
    version: 1,
    demo: 'd',
    video: 'video.webm',
    size: { width: 1280, height: 800 },
    preRollMs: 0,
    scenes: scenes.map((s) => ({ ...s, caption: null, text: null })),
  };
}

describe('lintNarration', () => {
  it('flags a narration that would take too long to speak', () => {
    const long = narrationOf([{ id: 'one', narration: 'word '.repeat(100) }]);
    const issues = lintNarration(long, config);
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe('long-narration');
    expect(issues[0].message).toContain('27 s');
    expect(lintNarration(narrationOf([{ id: 'one', narration: 'Hello.' }]), config)).toEqual([]);
  });

  it('flags all-caps words unless they are in the pronunciation dictionary', () => {
    const n = narrationOf([{ id: 'one', narration: 'Open GSC now.' }]);
    const issues = lintNarration(n, config);
    expect(issues.map((i) => i.code)).toEqual(['acronym']);
    expect(issues[0].message).toContain('"GSC"');
    expect(lintNarration(n, resolveConfig({ pronunciations: { GSC: 'G S C' } }))).toEqual([]);
    expect(lintNarration(narrationOf([{ id: 'one', narration: 'Open URLs now.' }]), config)).toEqual([]);
  });

  it('checks the tts override instead of the narration text', () => {
    const n = narrationOf([{ id: 'one', narration: 'Open GSC.', tts: 'Open G S C.' }]);
    expect(lintNarration(n, config)).toEqual([]);
  });

  it('flags an email address', () => {
    const n = narrationOf([{ id: 'one', narration: 'Mail me at alice@example.com please.' }]);
    expect(lintNarration(n, config).map((i) => i.code)).toEqual(['pii']);
  });

  it('ignores silent scenes', () => {
    expect(lintNarration(narrationOf([{ id: 'one', narration: null }]), config)).toEqual([]);
  });
});

describe('lintAudio', () => {
  const n = narrationOf([{ id: 'one', narration: 'Hello there.' }]);
  const durations = (hash: string): DurationsFile => ({
    version: 1,
    tts: { baseURL: 'http://x/v1', model: 'kokoro', voice: 'af_heart', speed: 1 },
    scenes: { one: { file: 'audio/one.wav', durationMs: 1000, hash } },
  });

  it('reports missing, stale and fine audio', () => {
    expect(lintAudio(n, null, config).map((i) => i.code)).toEqual(['missing-audio']);
    const good = sceneHash(speechText('Hello there.', config), config);
    expect(lintAudio(n, durations(good), config)).toEqual([]);
    expect(lintAudio(n, durations('sha256:' + '0'.repeat(64)), config).map((i) => i.code)).toEqual(['stale-audio']);
  });
});

describe('lintRecording', () => {
  it('reports overruns, long tails and long silent scenes', () => {
    const t = timelineOf([
      { id: 'a', startMs: 0, endMs: 4000, narrationStartMs: 0, audioMs: 5000 },
      { id: 'b', startMs: 4000, endMs: 12000, narrationStartMs: 5000, audioMs: 1000 },
      { id: 'c', startMs: 12000, endMs: 25000, narrationStartMs: null, audioMs: 0 },
    ]);
    const issues = lintRecording(t, config);
    expect(issues.map((i) => [i.code, i.scene])).toEqual([
      ['overrun', 'a'],
      ['long-tail', 'b'],
      ['long-silent', 'c'],
    ]);
    expect(issues[0].message).toBe('audio ends 1000 ms after the scene ends');
  });
});
```

**Verify:** `npx vitest run tests/lint.test.ts` → `7 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 18: src/stages/lint.ts

**Context:** The lint stage reads `.build/<demo>/` files: `narration.json` (required), `durations.json` and `timeline.json` (used only if present). With `textOnly` only the narration text checks run (used by `run` right before synthesis, when old audio would only produce noise). `formatLint` prints one line per warning plus a count.
**Target File:** `src/stages/lint.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { lintAudio, lintNarration, lintRecording, type LintIssue } from '../lint';
import { DurationsFileSchema, NarrationFileSchema, TimelineFileSchema, type Config } from '../schemas/index';

export interface LintOptions {
  root?: string;
  config?: Config;
  textOnly?: boolean;
}

export function lintDemo(demo: string, opts: LintOptions = {}): LintIssue[] {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const narrationPath = path.join(dir, 'narration.json');
  if (!fs.existsSync(narrationPath)) {
    throw new Error(`${narrationPath} not found; run "pdg collect ${demo}" first`);
  }
  const narration = readJson(narrationPath, NarrationFileSchema);
  const config = opts.config ?? loadConfig(root, demo);
  const issues = lintNarration(narration, config);
  if (opts.textOnly) return issues;

  const durationsPath = path.join(dir, 'durations.json');
  if (fs.existsSync(durationsPath)) {
    issues.push(...lintAudio(narration, readJson(durationsPath, DurationsFileSchema), config));
  }
  const timelinePath = path.join(dir, 'timeline.json');
  if (fs.existsSync(timelinePath)) {
    issues.push(...lintRecording(readJson(timelinePath, TimelineFileSchema), config));
  }
  return issues;
}

export function formatLint(issues: LintIssue[]): string {
  if (issues.length === 0) return 'lint: no issues';
  return [
    ...issues.map((i) => `warning [${i.code}] ${i.scene}: ${i.message}`),
    `lint: ${issues.length} warning${issues.length === 1 ? '' : 's'}`,
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 19: tests/lint-stage.test.ts

**Context:** Tests for `lintDemo` and `formatLint` using the committed fixtures. The fixture `durations.json` has fake hashes, so every narrated scene counts as `stale-audio`; the fixture timeline has no overruns or long tails.
**Target File:** `tests/lint-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { formatLint, lintDemo } from '../src/stages/lint';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  TimelineFileSchema,
  resolveConfig,
} from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);
const config = resolveConfig({});

function makeRoot(withDurations: boolean): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-lint-'));
  const dir = buildDir('gsc-insight', root);
  writeJson(path.join(dir, 'narration.json'), NarrationFileSchema, readJson(fixture('narration.json'), NarrationFileSchema));
  writeJson(path.join(dir, 'timeline.json'), TimelineFileSchema, readJson(fixture('timeline.json'), TimelineFileSchema));
  if (withDurations) {
    writeJson(path.join(dir, 'durations.json'), DurationsFileSchema, readJson(fixture('durations.json'), DurationsFileSchema));
  }
  return root;
}

describe('lintDemo', () => {
  it('reports stale audio for the fixture durations (fake hashes)', () => {
    const issues = lintDemo('gsc-insight', { root: makeRoot(true), config });
    expect(issues.map((i) => [i.code, i.scene])).toEqual([
      ['stale-audio', 'load-data'],
      ['stale-audio', 'date-range'],
      ['stale-audio', 'page-filters'],
    ]);
  });

  it('skips the audio checks when durations.json does not exist', () => {
    expect(lintDemo('gsc-insight', { root: makeRoot(false), config })).toEqual([]);
  });

  it('textOnly ignores audio and recording files', () => {
    expect(lintDemo('gsc-insight', { root: makeRoot(true), config, textOnly: true })).toEqual([]);
  });

  it('fails clearly when narration.json is missing', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-lint-'));
    expect(() => lintDemo('gsc-insight', { root: empty, config })).toThrow(/pdg collect/);
  });
});

describe('formatLint', () => {
  it('says so when there are no issues', () => {
    expect(formatLint([])).toBe('lint: no issues');
  });

  it('prints one line per warning and a count', () => {
    expect(formatLint([{ code: 'acronym', scene: 'one', message: 'msg' }])).toBe(
      'warning [acronym] one: msg\nlint: 1 warning',
    );
  });
});
```

**Verify:** `npx vitest run tests/lint-stage.test.ts` → `6 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 20: src/pipeline/real-stages.ts

**Context:** Wires the real stages into `StageDef` objects with their input hashes (see "Stage inputs" at the top). `log` receives a short human summary of every stage that runs. Before `synthesize` the text-only lint warnings are logged. `apiKey` is excluded from the synthesize hash.
**Target File:** `src/pipeline/real-stages.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as path from 'node:path';
import { buildDir } from '../io';
import { specFile } from '../project';
import { audioStage } from '../stages/audio';
import { captionsStage } from '../stages/captions';
import { collectStage, formatCollectSummary } from '../stages/collect';
import { formatLint, lintDemo } from '../stages/lint';
import { findOverruns, formatRecordSummary, recordStage } from '../stages/record';
import { renderStage } from '../stages/render';
import { formatSynthesizeTable, synthesizeStage } from '../stages/synthesize';
import { MockProvider } from '../tts/mock-provider';
import { hashFile, hashJson } from './hash';
import type { StageDef } from './orchestrator';
import type { Config } from '../schemas/index';

export interface PipelineOptions {
  root: string;
  config: Config;
  mock?: boolean;
  draft?: boolean;
  headed?: boolean;
  log?: (line: string) => void;
}

export function buildStages(demo: string, o: PipelineOptions): StageDef[] {
  const dir = buildDir(demo, o.root);
  const file = (name: string): string => path.join(dir, name);
  const c = o.config;
  const { apiKey: _apiKey, ...tts } = c.tts;
  const log = o.log ?? ((): void => {});
  const spec = (): string => specFile(demo, o.root);

  return [
    {
      name: 'collect',
      inputs: () => [hashFile(spec())],
      outputs: () => [file('narration.json')],
      run: () => {
        log(formatCollectSummary(collectStage(demo, o.root)));
      },
    },
    {
      name: 'synthesize',
      inputs: () => [
        hashFile(file('narration.json')),
        hashJson({ tts, pronunciations: c.pronunciations, audio: c.audio, mock: o.mock === true }),
      ],
      outputs: () => [file('durations.json')],
      before: () => {
        log(formatLint(lintDemo(demo, { root: o.root, config: c, textOnly: true })));
      },
      run: async () => {
        const rows = await synthesizeStage(demo, {
          root: o.root,
          config: c,
          provider: o.mock ? new MockProvider() : undefined,
        });
        log(formatSynthesizeTable(rows));
      },
    },
    {
      name: 'record',
      inputs: () => [
        hashFile(spec()),
        hashFile(file('durations.json')),
        hashJson({ video: c.video, slowMo: c.slowMo, padMs: c.padMs, trace: c.trace }),
      ],
      outputs: () => [file('video.webm'), file('timeline.json')],
      run: () => {
        const timeline = recordStage(demo, { root: o.root, config: c, headed: o.headed });
        log(formatRecordSummary(timeline));
        for (const warning of findOverruns(timeline)) log(`warning: ${warning}`);
      },
    },
    {
      name: 'captions',
      inputs: () => [
        hashFile(file('timeline.json')),
        hashJson({ captions: c.captions, syncOffsetMs: c.syncOffsetMs }),
      ],
      outputs: () => [file('captions.srt')],
      run: () => {
        const result = captionsStage(demo, { root: o.root, config: c });
        log(`${demo}: ${result.cues.length} caption cues`);
      },
    },
    {
      name: 'audio',
      inputs: () => [
        hashFile(file('timeline.json')),
        hashFile(file('durations.json')),
        hashJson({ syncOffsetMs: c.syncOffsetMs }),
      ],
      outputs: () => [file('narration.wav')],
      run: () => {
        const result = audioStage(demo, { root: o.root, config: c });
        log(`${demo}: narration track ${result.totalMs} ms from ${result.clips} clips`);
      },
    },
    {
      name: 'render',
      inputs: () => [
        hashFile(file('video.webm')),
        hashFile(file('timeline.json')),
        hashFile(file('narration.wav')),
        hashFile(file('captions.srt')),
        hashJson({ fps: c.video.fps, captions: c.captions, draft: o.draft === true }),
      ],
      outputs: () => [file(o.draft ? 'demo.draft.mp4' : 'demo.mp4')],
      run: () => {
        const result = renderStage(demo, { root: o.root, config: c, draft: o.draft });
        for (const warning of result.warnings) log(`warning: ${warning}`);
        log(`${demo}: rendered ${result.file}`);
      },
    },
  ];
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 21: src/preview.ts

**Context:** Builds the static review page (a single self-contained HTML string, no network). It shows the demo video if one exists (buttons jump to a scene's start in video time = timeline start + `syncOffsetMs`), the lint warnings, and a table with, for every scene: number, id, narration (`(silent)` for silent scenes), caption, spoken text override, an audio player with the clip duration, and the time range. All text is HTML-escaped.
**Target File:** `src/preview.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { LintIssue } from './lint';
import type { DurationsFile, NarrationFile, TimelineFile } from './schemas/index';

export interface PreviewData {
  demo: string;
  narration: NarrationFile;
  durations: DurationsFile | null;
  timeline: TimelineFile | null;
  issues: LintIssue[];
  video: string | null;
  syncOffsetMs: number;
}

export function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPreviewHtml(d: PreviewData): string {
  const rows = d.narration.scenes.map((s) => {
    const entry = d.durations?.scenes[s.id];
    const tl = d.timeline?.scenes.find((t) => t.id === s.id);
    const audio = entry
      ? `<audio controls preload="none" src="${esc(entry.file)}"></audio> ${entry.durationMs} ms`
      : '-';
    let time = '-';
    if (tl) {
      time =
        d.video !== null
          ? `<button type="button" data-start="${(tl.startMs + d.syncOffsetMs) / 1000}">&#9654; ${tl.startMs}-${tl.endMs} ms</button>`
          : `${tl.startMs}-${tl.endMs} ms`;
    }
    const caption = s.narration === null ? '' : (s.caption ?? s.narration);
    return [
      '<tr>',
      `<td>${s.order + 1}</td>`,
      `<td>${esc(s.id)}</td>`,
      `<td>${s.narration === null ? '(silent)' : esc(s.narration)}</td>`,
      `<td>${esc(caption)}</td>`,
      `<td>${s.tts === null ? '' : esc(s.tts)}</td>`,
      `<td>${audio}</td>`,
      `<td>${time}</td>`,
      '</tr>',
    ].join('');
  });

  const warnings =
    d.issues.length === 0
      ? '<p>No lint warnings.</p>'
      : `<ul class="warn">${d.issues
          .map((i) => `<li>[${esc(i.code)}] ${esc(i.scene)}: ${esc(i.message)}</li>`)
          .join('')}</ul>`;
  const video =
    d.video !== null ? `<video id="v" controls src="${esc(d.video)}" width="640"></video>` : '<p>No rendered video yet.</p>';

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>Preview: ${esc(d.demo)}</title>`,
    '<style>body{font-family:sans-serif;margin:24px}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:6px;vertical-align:top}.warn{color:#a40}</style>',
    '</head>',
    '<body>',
    `<h1>${esc(d.demo)}</h1>`,
    video,
    '<h2>Warnings</h2>',
    warnings,
    '<h2>Scenes</h2>',
    '<table>',
    '<thead><tr><th>#</th><th>Scene</th><th>Narration</th><th>Caption</th><th>Spoken text</th><th>Audio</th><th>Time</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
    '<script>',
    "document.querySelectorAll('button[data-start]').forEach(function (b) {",
    "  b.addEventListener('click', function () {",
    "    var v = document.getElementById('v');",
    '    if (v) { v.currentTime = parseFloat(b.dataset.start); v.play(); }',
    '  });',
    '});',
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 22: src/stages/preview.ts

**Context:** Writes `.build/<demo>/preview.html`. Uses `narration.json` (required), `durations.json` and `timeline.json` if present, the full lint result, and links the rendered video (`demo.mp4`, else `demo.draft.mp4`, else none).
**Target File:** `src/stages/preview.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { renderPreviewHtml } from '../preview';
import { lintDemo } from './lint';
import { DurationsFileSchema, NarrationFileSchema, TimelineFileSchema, type Config } from '../schemas/index';

export interface PreviewOptions {
  root?: string;
  config?: Config;
}

export function previewStage(demo: string, opts: PreviewOptions = {}): string {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const narrationPath = path.join(dir, 'narration.json');
  if (!fs.existsSync(narrationPath)) {
    throw new Error(`${narrationPath} not found; run "pdg collect ${demo}" first`);
  }
  const config = opts.config ?? loadConfig(root, demo);
  const durationsPath = path.join(dir, 'durations.json');
  const timelinePath = path.join(dir, 'timeline.json');
  const video = fs.existsSync(path.join(dir, 'demo.mp4'))
    ? 'demo.mp4'
    : fs.existsSync(path.join(dir, 'demo.draft.mp4'))
      ? 'demo.draft.mp4'
      : null;

  const html = renderPreviewHtml({
    demo,
    narration: readJson(narrationPath, NarrationFileSchema),
    durations: fs.existsSync(durationsPath) ? readJson(durationsPath, DurationsFileSchema) : null,
    timeline: fs.existsSync(timelinePath) ? readJson(timelinePath, TimelineFileSchema) : null,
    issues: lintDemo(demo, { root, config }),
    video,
    syncOffsetMs: config.syncOffsetMs,
  });
  const file = path.join(dir, 'preview.html');
  fs.writeFileSync(file, html);
  return file;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 23: tests/preview.test.ts

**Context:** Tests for the preview HTML and the preview stage.
**Target File:** `tests/preview.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { renderPreviewHtml, type PreviewData } from '../src/preview';
import { previewStage } from '../src/stages/preview';
import {
  DurationsFileSchema,
  NarrationFileSchema,
  TimelineFileSchema,
  resolveConfig,
} from '../src/schemas/index';

const fixture = (name: string): string => path.join(process.cwd(), 'fixtures', 'gsc', name);

function data(overrides: Partial<PreviewData> = {}): PreviewData {
  return {
    demo: 'gsc-insight',
    narration: readJson(fixture('narration.json'), NarrationFileSchema),
    durations: readJson(fixture('durations.json'), DurationsFileSchema),
    timeline: readJson(fixture('timeline.json'), TimelineFileSchema),
    issues: [],
    video: null,
    syncOffsetMs: 60,
    ...overrides,
  };
}

describe('renderPreviewHtml', () => {
  it('lists every scene with an audio player for narrated scenes', () => {
    const html = renderPreviewHtml(data());
    expect(html).toContain('src="audio/load-data.wav"');
    expect(html).toContain('2840 ms');
    expect(html).toContain('(silent)');
    expect(html).toContain('No lint warnings.');
  });

  it('escapes HTML in narration text', () => {
    const narration = readJson(fixture('narration.json'), NarrationFileSchema);
    narration.scenes[0].narration = '<b>"x"&</b>';
    const html = renderPreviewHtml(data({ narration }));
    expect(html).toContain('&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;');
    expect(html).not.toContain('<b>"x"');
  });

  it('has no video element without a rendered video', () => {
    expect(renderPreviewHtml(data())).not.toContain('<video');
  });

  it('adds a video and jump buttons in video time (timeline start + sync offset)', () => {
    const html = renderPreviewHtml(data({ video: 'demo.mp4' }));
    expect(html).toContain('<video id="v" controls src="demo.mp4"');
    expect(html).toContain('data-start="1.26"');
  });

  it('lists lint warnings', () => {
    const html = renderPreviewHtml(data({ issues: [{ code: 'acronym', scene: 'load-data', message: 'msg' }] }));
    expect(html).toContain('[acronym] load-data: msg');
  });
});

describe('previewStage', () => {
  it('writes preview.html next to the artifacts', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-preview-'));
    writeJson(
      path.join(buildDir('gsc-insight', root), 'narration.json'),
      NarrationFileSchema,
      readJson(fixture('narration.json'), NarrationFileSchema),
    );
    const file = previewStage('gsc-insight', { root, config: resolveConfig({}) });
    expect(path.basename(file)).toBe('preview.html');
    expect(fs.readFileSync(file, 'utf8')).toContain('load-data');
  });
});
```

**Verify:** `npx vitest run tests/preview.test.ts` → `6 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 24: src/scaffold.ts

**Context:** `pdg new <name> --url <url>` creates `demos/<name>/<name>.spec.ts` (fixture import, goto, two marker lines with TODO narration, `demo.end()`) and `demos/<name>/demo.config.ts` (empty per-demo override). It refuses to overwrite an existing demo and validates the name.
**Target File:** `src/scaffold.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertDemoName } from './project';

export function specTemplate(name: string, url: string): string {
  return [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    '// Paste the codegen statements between the scene markers and do not edit them.',
    `test('${name}', async ({ page, demo }) => {`,
    `  await page.goto(${JSON.stringify(url)});`,
    "  await demo.scene('intro', 'TODO: say what this demo shows.');",
    '  // ...codegen lines for the first part...',
    "  await demo.scene('step-one', 'TODO: describe the first step.');",
    '  // ...codegen lines for the first step...',
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
}

export const DEMO_CONFIG_TEMPLATE = [
  "import { defineConfig } from '../../src/schemas/index';",
  '',
  '// Settings for this demo only. Anything omitted comes from pdg.config.ts.',
  'export default defineConfig({});',
  '',
].join('\n');

export function scaffoldDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  if (fs.existsSync(dir)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  fs.writeFileSync(spec, specTemplate(name, url));
  fs.writeFileSync(config, DEMO_CONFIG_TEMPLATE);
  return [spec, config];
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 25: tests/scaffold.test.ts

**Context:** Tests for the scaffold.
**Target File:** `tests/scaffold.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DEMO_CONFIG_TEMPLATE, scaffoldDemo, specTemplate } from '../src/scaffold';

describe('specTemplate', () => {
  it('has the fixture import, the goto, the markers and the end call', () => {
    const text = specTemplate('my-demo', 'http://localhost:3000/');
    expect(text).toContain("import { test, expect } from '../../src/demo-fixture';");
    expect(text).toContain("test('my-demo', async ({ page, demo }) => {");
    expect(text).toContain('await page.goto("http://localhost:3000/");');
    expect(text).toContain("await demo.scene('intro'");
    expect(text).toContain('await demo.end();');
  });
});

describe('scaffoldDemo', () => {
  it('creates the spec and the demo config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    const [spec, config] = scaffoldDemo('my-demo', 'http://localhost:3000/', root);
    expect(spec).toBe(path.join(root, 'demos', 'my-demo', 'my-demo.spec.ts'));
    expect(fs.readFileSync(config, 'utf8')).toBe(DEMO_CONFIG_TEMPLATE);
    expect(fs.existsSync(spec)).toBe(true);
  });

  it('refuses to overwrite an existing demo', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    scaffoldDemo('my-demo', 'http://x/', root);
    expect(() => scaffoldDemo('my-demo', 'http://x/', root)).toThrow(/already exists/);
  });

  it('rejects an invalid name', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    expect(() => scaffoldDemo('My_Demo', 'http://x/', root)).toThrow(/invalid demo name/);
  });
});
```

**Verify:** `npx vitest run tests/scaffold.test.ts` → `4 passed`.

---

## Prompt 26: .gitignore

**Context:** Keep secrets and sessions out of git.
**Target File:** `.gitignore` (edit)

**Change 1:**
Identifier: the last line of the file (`*.log`)
Instruction: add these lines after it.
```
.env
storage-state*.json
auth/
```

**Verify:** `cat .gitignore` shows the original 5 lines followed by the 3 new lines (8 lines in total).

---

## Prompt 27: src/cli.ts

**Context:** Final CLI for this epic: adds `run`, `lint`, `preview` and `new` to the existing commands (the existing commands are unchanged). Replace the whole file.
**Target File:** `src/cli.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { Command } from 'commander';
import { loadConfig } from './config-loader';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { buildDir } from './io';
import { appendLog } from './pipeline/manifest';
import { STAGE_NAMES, formatRunReport, runPipeline, type StageName } from './pipeline/orchestrator';
import { buildStages } from './pipeline/real-stages';
import { scaffoldDemo } from './scaffold';
import { resolveConfig } from './schemas/index';
import { audioStage } from './stages/audio';
import { calibrateStage, formatCalibration } from './stages/calibrate';
import { captionsStage } from './stages/captions';
import { collectStage, formatCollectSummary } from './stages/collect';
import { formatLint, lintDemo } from './stages/lint';
import { previewStage } from './stages/preview';
import { findOverruns, formatRecordSummary, recordStage } from './stages/record';
import { renderStage } from './stages/render';
import { formatSynthesizeTable, synthesizeStage } from './stages/synthesize';
import { formatSyncReport, verifySyncStage } from './stages/verify-sync';
import { MockProvider } from './tts/mock-provider';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

program
  .command('new <name>')
  .description('create demos/<name>/ with a spec skeleton and a per-demo config')
  .option('--url <url>', 'start URL of the demo', 'http://localhost:3000/')
  .action((name: string, options: { url: string }) => {
    for (const file of scaffoldDemo(name, options.url)) console.log(`created ${file}`);
    console.log(`next: paste your codegen lines into demos/${name}/${name}.spec.ts, then run: pdg run ${name}`);
  });

program
  .command('run <demo>')
  .description('run the whole pipeline, skipping stages whose inputs did not change')
  .option('--from <stage>', 'start at this stage (it is always re-run)')
  .option('--to <stage>', 'stop after this stage')
  .option('--force', 're-run every selected stage')
  .option('--mock', 'use the offline mock TTS')
  .option('--draft', 'render a quick low-resolution preview')
  .option('--headed', 'show the browser while recording')
  .action(
    async (
      demo: string,
      options: { from?: string; to?: string; force?: boolean; mock?: boolean; draft?: boolean; headed?: boolean },
    ) => {
      const stageName = (value: string | undefined, flag: string): StageName | undefined => {
        if (value === undefined) return undefined;
        if (!(STAGE_NAMES as readonly string[]).includes(value)) {
          throw new Error(`${flag}: unknown stage "${value}" (use ${STAGE_NAMES.join(', ')})`);
        }
        return value as StageName;
      };
      const from = stageName(options.from, '--from');
      const to = stageName(options.to, '--to');

      const root = process.cwd();
      const config = loadConfig(root, demo);
      const dir = buildDir(demo, root);
      const log = (line: string): void => {
        console.log(line);
        appendLog(dir, line);
      };
      appendLog(dir, `--- run ${new Date().toISOString()} ---`);
      const stages = buildStages(demo, {
        root,
        config,
        mock: options.mock,
        draft: options.draft,
        headed: options.headed,
        log,
      });
      const rows = await runPipeline(stages, dir, { from, to, force: options.force });
      log(formatRunReport(rows));
    },
  );

program
  .command('lint <demo>')
  .description('check narration, audio and recording for problems')
  .option('--strict', 'exit with code 1 when there are warnings')
  .action((demo: string, options: { strict?: boolean }) => {
    const issues = lintDemo(demo);
    console.log(formatLint(issues));
    if (options.strict && issues.length > 0) process.exitCode = 1;
  });

program
  .command('preview <demo>')
  .description('write .build/<demo>/preview.html for reviewing narration, audio and video')
  .action((demo: string) => {
    console.log(`wrote ${previewStage(demo)}`);
  });

program
  .command('collect <demo>')
  .description('run the test fast and extract scenes and narration into narration.json')
  .action((demo: string) => {
    console.log(formatCollectSummary(collectStage(demo)));
  });

program
  .command('synthesize <demo>')
  .description('turn narration.json into audio clips and durations.json (cached)')
  .option('--force', 're-synthesize every scene')
  .option('--only <id>', 're-synthesize one scene')
  .option('--mock', 'use the offline mock TTS (test tones, no server)')
  .action(async (demo: string, options: { force?: boolean; only?: string; mock?: boolean }) => {
    const rows = await synthesizeStage(demo, {
      force: options.force,
      only: options.only,
      provider: options.mock ? new MockProvider() : undefined,
    });
    console.log(formatSynthesizeTable(rows));
  });

program
  .command('record <demo>')
  .description('record video.webm and timeline.json (needs collected narration and synthesized audio)')
  .option('--headed', 'show the browser window')
  .action((demo: string, options: { headed?: boolean }) => {
    const timeline = recordStage(demo, { headed: options.headed });
    console.log(formatRecordSummary(timeline));
    for (const warning of findOverruns(timeline)) console.warn(`warning: ${warning}`);
  });

program
  .command('calibrate')
  .description('measure the video/timeline sync offset and suggest syncOffsetMs')
  .option('--runs <n>', 'number of recordings', '3')
  .action((options: { runs: string }) => {
    const runs = Number.parseInt(options.runs, 10);
    if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
    console.log(formatCalibration(calibrateStage(runs)));
  });

program
  .command('captions <demo>')
  .description('build captions.srt from timeline.json')
  .action((demo: string) => {
    const result = captionsStage(demo);
    console.log(`${demo}: ${result.cues.length} cues -> ${result.file}`);
    if (result.cues.length === 0) console.warn('warning: no narrated scenes, captions.srt is empty');
  });

program
  .command('audio <demo>')
  .description('build narration.wav: the audio clips placed on the recorded timeline')
  .action((demo: string) => {
    const result = audioStage(demo);
    console.log(`${demo}: ${result.clips} clips -> ${result.file} (${result.totalMs} ms)`);
  });

program
  .command('render <demo>')
  .description('burn captions, add the narration and encode demo.mp4')
  .option('--draft', 'fast low-resolution preview (demo.draft.mp4)')
  .option('--dry-run', 'print the ffmpeg command without running it')
  .action((demo: string, options: { draft?: boolean; dryRun?: boolean }) => {
    const result = renderStage(demo, { draft: options.draft, dryRun: options.dryRun });
    for (const warning of result.warnings) console.warn(`warning: ${warning}`);
    if (result.ran) console.log(`${demo}: rendered ${result.file} (${result.totalMs} ms)`);
    else console.log(result.command);
  });

program
  .command('verify-sync')
  .description('record a flash+beep demo and check that video and narration audio line up')
  .action(async () => {
    console.log(formatSyncReport(await verifySyncStage()));
  });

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
node bin/pdg.js --help
node bin/pdg.js lint sample-site
```
Expected: `tsc` no output; help lists `new`, `run`, `lint`, `preview` plus all earlier commands; `lint sample-site` prints either `lint: no issues` or warnings in the format `warning [code] scene: message` (it needs the `.build/sample-site/narration.json` from earlier gates).

---

## Prompt 28: demos/pipeline-check/pipeline-check.spec.ts

**Context:** A tiny dedicated demo for the end-to-end pipeline test. It must not share a build folder with the `sample-site` end-to-end test from E1, because Vitest runs test files in parallel.
**Target File:** `demos/pipeline-check/pipeline-check.spec.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import { test, expect } from '../../src/demo-fixture';

test('pipeline-check', async ({ page, demo }) => {
  await page.setContent('<button id="b" onclick="this.textContent=\'Done\'">Start</button>');
  await demo.scene('first', 'This is the first step.');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  await demo.scene('second', 'And this is the second step.');
  await demo.wait(300);
  await demo.end();
});
```

**Verify:**
```
npx tsc --noEmit
npx playwright test demos/pipeline-check/pipeline-check.spec.ts
```
Expected: `tsc` no output; `1 passed`.

---

## Prompt 29: tests/e2e-run.test.ts

**Context:** Real end-to-end test of `pdg run` with the offline mock TTS and a draft render. It deletes `.build/pipeline-check/` first. Run 1 executes all six stages; run 2 skips all six; run 3 with `--from captions` re-runs only `captions`.
**Target File:** `tests/e2e-run.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const root = process.cwd();
const buildDir = path.join(root, '.build', 'pipeline-check');

function pdg(args: string[]): { status: number | null; out: string } {
  const r = spawnSync('node', ['bin/pdg.js', ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

const reportLines = (out: string, status: 'ran' | 'skipped'): string[] =>
  out.split('\n').filter((line) => new RegExp(`^(collect|synthesize|record|captions|audio|render)\\s+${status}\\s`).test(line));

describe('pdg run end to end', () => {
  it('runs everything, then skips unchanged stages, then honours --from', () => {
    fs.rmSync(buildDir, { recursive: true, force: true });

    const first = pdg(['run', 'pipeline-check', '--mock', '--draft']);
    expect(first.status, first.out).toBe(0);
    expect(reportLines(first.out, 'ran')).toHaveLength(6);
    expect(fs.existsSync(path.join(buildDir, 'demo.draft.mp4'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'pipeline.log'))).toBe(true);

    const second = pdg(['run', 'pipeline-check', '--mock', '--draft']);
    expect(second.status, second.out).toBe(0);
    expect(reportLines(second.out, 'skipped')).toHaveLength(6);

    const third = pdg(['run', 'pipeline-check', '--mock', '--draft', '--from', 'captions']);
    expect(third.status, third.out).toBe(0);
    expect(reportLines(third.out, 'ran').map((l) => l.split(/\s+/)[0])).toEqual(['captions']);
    expect(reportLines(third.out, 'skipped').map((l) => l.split(/\s+/)[0])).toEqual(['audio', 'render']);
  }, 300_000);
});
```

**Verify:** `npx vitest run tests/e2e-run.test.ts` → `1 passed` (takes about 30 to 60 seconds).

---

## Prompt 30: docs/security.md

**Context:** Documentation only: what can leak into a demo and how to prevent it.
**Target File:** `docs/security.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# Secrets and personal data

What ends up where:
- The **video** shows whatever the browser shows. Anything visible on screen is published.
- The **Playwright trace** (`.build/<demo>/test-results/**/trace.zip`, recorded in record mode) contains DOM snapshots, screenshots, network requests with cookies and headers, and typed text. Never share or publish a trace.
- The **narration text** is sent to the TTS server (a local Docker container by default, nothing leaves your machine).
- `.build/` is ignored by git. Keep it that way.

Rules
1. Record against a dedicated demo account and a demo dataset, never a real customer or your own account.
2. Do not put passwords, API keys or tokens in a spec file. Read them from environment variables or an untracked file (`.env`, `storage-state*.json` and `auth/` are in `.gitignore`).
3. If a login is needed, create a Playwright storage state once with a demo account, keep the file untracked, and never copy it into `.build/` or a report.
4. Hide sensitive values on screen before recording, for example blur them:
   ```ts
   await page.addStyleTag({ content: '.user-email, .account-id { filter: blur(6px); }' });
   ```
   or replace data with `page.route(...)` fixtures.
5. If a recording must contain sensitive data, switch the trace off for that demo in `demos/<name>/demo.config.ts`: `export default defineConfig({ trace: false });`.
6. `pdg lint <demo>` warns when a narration contains an email address. It cannot see the screen: always watch the finished video once before publishing it.
7. Never put credentials into prompts or files that are sent to a language model (AI phase).
````

**Verify:** none.

---

## Prompt 31: docs/workflow.md

**Context:** Documentation only: the day-to-day workflow.
**Target File:** `docs/workflow.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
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

Settings: `pdg.config.ts` (all demos) and `demos/my-demo/demo.config.ts` (this demo only; objects are merged, arrays and values are replaced). The log of every run is `.build/my-demo/pipeline.log`.
````

**Verify:** none.

---

## Review gate E6 (human)

Run:
```
npm test
npm run typecheck
node bin/pdg.js new scratch-demo --url http://localhost:3000/
node bin/pdg.js run sample-site --draft
node bin/pdg.js run sample-site --draft
node bin/pdg.js lint sample-site
node bin/pdg.js preview sample-site
```
Check:
1. `npm test`: 37 test files, 221 tests, all passed (173 from E0 to E5, plus 5 + 8 + 11 + 7 + 6 + 6 + 4 + 1 = 48). The new end-to-end test needs about a minute.
2. `typecheck` is silent.
3. `new scratch-demo` creates `demos/scratch-demo/scratch-demo.spec.ts` and `demo.config.ts`; delete the folder afterwards (`rm -r demos/scratch-demo`). Do not run `playwright test` while it exists: its spec still points at a placeholder URL.
4. The first `run sample-site --draft` has no manifest yet, so all six stages run (`first run`; it uses the real Kokoro server, so keep it running; synthesis is cached per scene and will be quick). The second run prints six `skipped` lines. Paste both reports if anything looks off.
5. Open `.build/sample-site/preview.html` in a browser: the video plays, the scene buttons jump to the right places, and each narrated scene has a working audio player.
6. Per-demo override: create `demos/sample-site/demo.config.ts` with `import { defineConfig } from '../../src/schemas/index'; export default defineConfig({ captions: { fontSize: 36 } });`, run `node bin/pdg.js run sample-site --draft`: only `captions` and `render` must run. Delete the file afterwards.
7. Set `syncOffsetMs: 62` in `pdg.config.ts` (if it is not set yet), then re-run `verify-sync` three times and paste the three deltas.

If anything fails, send me the failing prompt number and the full output. Do not continue to E7 until E6 is green. E7 is the manual acceptance epic: a runbook, your real GSC demo and one more demo of a different type (a tutorial), fixing whatever blocks them, and a written sign-off before the AI phase can begin.
