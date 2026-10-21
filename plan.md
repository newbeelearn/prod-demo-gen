# prd-demo-gen — E1 Implementation Plan (Helper & collect)

**Scope:** the `demo` Playwright fixture (modes `off` and `collect`; `record` is added in E3), scene validation, `narration.json` writer, generated-config plumbing (`PDG_RUN` / `run.json`), `playwright.config.ts`, a local sample site (plain page + iframe), a sample demo spec, and the real `pdg collect <demo>` command.
**Exit criteria:** the sample spec (with `demo.scene(...)` markers, including an iframe scene) runs unchanged as a normal Playwright test in `off` mode, and `pdg collect sample-site` produces a valid `narration.json`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any file from E0 unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, Playwright 1.64.1.

Prompts must be run in order.

---

## Prompt 1: src/schemas/run.ts

**Context:** `run.json` is written by the CLI before it starts Playwright. The test process finds it through the env var `PDG_RUN`. It carries the mode, the demo name, the absolute output directory and the fully resolved config. If `PDG_RUN` is absent, the mode is `off`.
**Target File:** `src/schemas/run.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';
import { ConfigSchema } from './config';

export const RunSchema = z.object({
  version: z.literal(1),
  mode: z.enum(['collect', 'record']),
  demo: z.string().regex(SCENE_ID_PATTERN, 'demo name must be kebab-case'),
  outDir: z.string().min(1),
  config: ConfigSchema,
});

export type Run = z.output<typeof RunSchema>;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/schemas/index.ts

**Context:** The schemas barrel file must also export the run schema.
**Target File:** `src/schemas/index.ts` (edit)

**Change 1:**
Identifier: last line of the file (`export * from './config';`)
Instruction: add one new line after it.
```ts
export * from './run';
```

**Verify:** `npx tsc --noEmit` → no output, exit 0. The file now has exactly 5 lines.

---

## Prompt 3: src/runtime/types.ts

**Context:** Public types of the `demo` helper. `scene` starts a scene; narration is optional (omitted or `null` = silent scene). `finish` is called by the fixture at teardown, never by tests.
**Target File:** `src/runtime/types.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface SceneOptions {
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
}

export interface Demo {
  scene(id: string, narration?: string | null, opts?: SceneOptions): Promise<void>;
  wait(ms: number): Promise<void>;
  end(): Promise<void>;
}

export interface DemoHandle extends Demo {
  finish(passed: boolean): Promise<void>;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: src/runtime/run-file.ts

**Context:** Reads the run description from the file named by `PDG_RUN`. Returns `null` when the variable is not set (off mode: the test runs as a normal Playwright test).
**Target File:** `src/runtime/run-file.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { readJson } from '../io';
import { RunSchema, type Run } from '../schemas/index';

export const RUN_ENV = 'PDG_RUN';

export function loadRun(env: NodeJS.ProcessEnv = process.env): Run | null {
  const file = env[RUN_ENV];
  if (!file) return null;
  return readJson(file, RunSchema);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 5: src/runtime/collector.ts

**Context:** Pure class that validates `demo.scene()` calls and builds the `narration.json` content. Errors must be clear because they fail the test run. Rules: id is kebab-case and unique; narration is non-empty text or omitted/`null`; `caption`/`tts` are non-empty if given; `padMs`/`offsetMs` are non-negative integers if given. Stored defaults: missing narration/caption/tts/padMs become `null`, missing `offsetMs` becomes `0`.
**Target File:** `src/runtime/collector.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { SCENE_ID_PATTERN, type NarrationFile, type NarrationScene } from '../schemas/index';
import type { SceneOptions } from './types';

export class SceneCollector {
  private readonly demo: string;
  private readonly scenes: NarrationScene[] = [];

  constructor(demo: string) {
    this.demo = demo;
  }

  add(id: string, narration?: string | null, opts: SceneOptions = {}): void {
    if (!SCENE_ID_PATTERN.test(id)) {
      throw new Error(`demo.scene: invalid id "${id}" (use kebab-case, e.g. "load-data")`);
    }
    if (this.scenes.some((s) => s.id === id)) {
      throw new Error(`demo.scene: duplicate id "${id}"`);
    }
    if (narration !== undefined && narration !== null && narration.trim() === '') {
      throw new Error(`demo.scene "${id}": narration must be non-empty text, or omitted/null for a silent scene`);
    }
    for (const key of ['caption', 'tts'] as const) {
      const value = opts[key];
      if (value !== undefined && value.trim() === '') {
        throw new Error(`demo.scene "${id}": ${key} must be non-empty text when given`);
      }
    }
    for (const key of ['padMs', 'offsetMs'] as const) {
      const value = opts[key];
      if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
        throw new Error(`demo.scene "${id}": ${key} must be a non-negative integer`);
      }
    }
    this.scenes.push({
      id,
      order: this.scenes.length,
      narration: narration ?? null,
      caption: opts.caption ?? null,
      tts: opts.tts ?? null,
      padMs: opts.padMs ?? null,
      offsetMs: opts.offsetMs ?? 0,
    });
  }

  toFile(): NarrationFile {
    return { version: 1, demo: this.demo, scenes: this.scenes.map((s) => ({ ...s })) };
  }
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/collector.test.ts

**Context:** Unit tests for `SceneCollector`.
**Target File:** `tests/collector.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { SceneCollector } from '../src/runtime/collector';
import { NarrationFileSchema } from '../src/schemas/index';

describe('SceneCollector', () => {
  it('stores scenes in order with defaults', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.');
    c.add('two', 'World.');
    const f = c.toFile();
    expect(f.demo).toBe('demo-a');
    expect(f.scenes.map((s) => [s.id, s.order])).toEqual([['one', 0], ['two', 1]]);
    expect(f.scenes[0]).toEqual({
      id: 'one', order: 0, narration: 'Hello.', caption: null, tts: null, padMs: null, offsetMs: 0,
    });
  });

  it('stores option overrides', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.', { caption: 'Hi', tts: 'Hell oh', padMs: 100, offsetMs: 250 });
    expect(c.toFile().scenes[0]).toMatchObject({ caption: 'Hi', tts: 'Hell oh', padMs: 100, offsetMs: 250 });
  });

  it('treats omitted narration as a silent scene', () => {
    const c = new SceneCollector('demo-a');
    c.add('quiet');
    c.add('quiet-two', null);
    expect(c.toFile().scenes.map((s) => s.narration)).toEqual([null, null]);
  });

  it('rejects an invalid id', () => {
    expect(() => new SceneCollector('d').add('Load_Data', 'x')).toThrow(/invalid id/);
  });

  it('rejects a duplicate id', () => {
    const c = new SceneCollector('d');
    c.add('one', 'x');
    expect(() => c.add('one', 'y')).toThrow(/duplicate id/);
  });

  it('rejects empty narration', () => {
    expect(() => new SceneCollector('d').add('one', '  ')).toThrow(/narration must be non-empty/);
  });

  it('rejects an empty caption', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { caption: '' })).toThrow(/caption must be non-empty/);
  });

  it('rejects a negative padMs', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { padMs: -5 })).toThrow(/padMs must be a non-negative integer/);
  });

  it('rejects a non-integer offsetMs', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { offsetMs: 1.5 })).toThrow(/offsetMs must be a non-negative integer/);
  });

  it('produces output that passes the narration schema', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.');
    c.add('two');
    expect(NarrationFileSchema.safeParse(c.toFile()).success).toBe(true);
  });
});
```

**Verify:** `npx vitest run tests/collector.test.ts` → `10 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 7: src/runtime/demo.ts

**Context:** Creates the `demo` object for a run. `off` (no run): every call is a no-op and nothing is validated. `collect`: calls are validated and recorded; `finish(true)` writes `narration.json` into `run.outDir`; `finish(false)` (the test failed) writes nothing. `record` is not implemented until epic E3 and must fail with a clear message.
**Target File:** `src/runtime/demo.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as path from 'node:path';
import { writeJson } from '../io';
import { NarrationFileSchema, type Run } from '../schemas/index';
import { SceneCollector } from './collector';
import type { DemoHandle } from './types';

function offDemo(): DemoHandle {
  return {
    scene: async () => {},
    wait: async () => {},
    end: async () => {},
    finish: async () => {},
  };
}

function collectDemo(run: Run): DemoHandle {
  const collector = new SceneCollector(run.demo);
  return {
    scene: async (id, narration, opts) => {
      collector.add(id, narration, opts);
    },
    wait: async () => {},
    end: async () => {},
    finish: async (passed) => {
      if (!passed) return;
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}

export function createDemo(run: Run | null): DemoHandle {
  if (run === null) return offDemo();
  if (run.mode === 'record') {
    throw new Error('pdg: record mode is not implemented yet (epic E3)');
  }
  return collectDemo(run);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: tests/demo-runtime.test.ts

**Context:** Tests for `loadRun` and `createDemo`, using a temporary directory.
**Target File:** `tests/demo-runtime.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readJson, writeJson } from '../src/io';
import { loadRun } from '../src/runtime/run-file';
import { createDemo } from '../src/runtime/demo';
import { NarrationFileSchema, RunSchema, resolveConfig, type Run } from '../src/schemas/index';

function makeRun(mode: 'collect' | 'record' = 'collect'): Run {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-demo-'));
  return { version: 1, mode, demo: 'demo-a', outDir, config: resolveConfig({}) };
}

describe('loadRun', () => {
  it('returns null when PDG_RUN is not set', () => {
    expect(loadRun({})).toBeNull();
  });

  it('reads and validates the run file', () => {
    const run = makeRun();
    const file = path.join(run.outDir, 'run.json');
    writeJson(file, RunSchema, run);
    expect(loadRun({ PDG_RUN: file })).toEqual(run);
  });
});

describe('createDemo', () => {
  it('off mode accepts any call without validating', async () => {
    const demo = createDemo(null);
    await demo.scene('Not_Valid', '');
    await demo.wait(100);
    await demo.end();
    await demo.finish(true);
  });

  it('collect mode writes narration.json when the test passed', async () => {
    const run = makeRun();
    const demo = createDemo(run);
    await demo.scene('one', 'Hello.');
    await demo.scene('two');
    await demo.wait(500);
    await demo.end();
    await demo.finish(true);
    const f = readJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema);
    expect(f.scenes.map((s) => s.id)).toEqual(['one', 'two']);
  });

  it('collect mode writes nothing when the test failed', async () => {
    const run = makeRun();
    const demo = createDemo(run);
    await demo.scene('one', 'Hello.');
    await demo.finish(false);
    expect(fs.existsSync(path.join(run.outDir, 'narration.json'))).toBe(false);
  });

  it('collect mode rejects an invalid scene id', async () => {
    const demo = createDemo(makeRun());
    await expect(demo.scene('Bad_Id', 'x')).rejects.toThrow(/invalid id/);
  });

  it('record mode is not implemented yet', () => {
    expect(() => createDemo(makeRun('record'))).toThrow(/not implemented/);
  });
});
```

**Verify:** `npx vitest run tests/demo-runtime.test.ts` → `7 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 9: src/demo-fixture.ts

**Context:** The one-line import swap for demo specs: `import { test, expect } from '../../src/demo-fixture';` instead of `'@playwright/test'`. The fixture is lazy: it only runs when a test lists `demo` among its arguments (`async ({ page, demo }) => ...`). After the test, it calls `finish(true)` only when the test passed.
**Target File:** `src/demo-fixture.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { test as base, expect } from '@playwright/test';
import { loadRun } from './runtime/run-file';
import { createDemo } from './runtime/demo';
import type { DemoHandle } from './runtime/types';

export const test = base.extend<{ demo: DemoHandle }>({
  demo: async ({}, use, testInfo) => {
    const demo = createDemo(loadRun());
    await use(demo);
    await demo.finish(testInfo.status === 'passed');
  },
});

export { expect };
export type { Demo, SceneOptions } from './runtime/types';
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: playwright.config.ts

**Context:** Playwright config for all demos in `demos/`. Without `PDG_RUN` (plain `npx playwright test`) it behaves like a normal fast test run. With a `run.json`: viewport comes from the config's video size; `slowMo` applies only in record mode (collect runs fast); in record mode the test timeout is disabled and the trace is on. Always one worker, no retries (a retry must not overwrite artifacts).
**Target File:** `playwright.config.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as path from 'node:path';
import { defineConfig } from '@playwright/test';
import { loadRun } from './src/runtime/run-file';

const run = loadRun();
const recording = run !== null && run.mode === 'record';

export default defineConfig({
  testDir: 'demos',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: recording ? 0 : 60_000,
  outputDir: run ? path.join(run.outDir, 'test-results') : 'test-results',
  use: {
    viewport: run
      ? { width: run.config.video.width, height: run.config.video.height }
      : { width: 1280, height: 800 },
    launchOptions: { slowMo: recording && run ? run.config.slowMo : 0 },
    trace: recording ? 'on' : 'off',
  },
});
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 11: site/page.html

**Context:** Local test page (opened through a `file://` URL, no server needed). It has a main-frame button and an iframe (`title="Sample Widget"`) so both the plain case and the iframe case can be tested.
**Target File:** `site/page.html` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Sample Page</title>
</head>
<body>
  <h1>Sample Page</h1>
  <p id="count">Count: 0</p>
  <button id="inc" type="button">Increment</button>
  <iframe title="Sample Widget" src="widget.html" width="600" height="240"></iframe>
  <script>
    var n = 0;
    document.getElementById('inc').addEventListener('click', function () {
      n += 1;
      document.getElementById('count').textContent = 'Count: ' + n;
    });
  </script>
</body>
</html>
```

**Verify:** none yet.

---

## Prompt 12: site/widget.html

**Context:** The page that is embedded in the iframe of `site/page.html`.
**Target File:** `site/widget.html` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Widget</title>
</head>
<body>
  <h2>Widget</h2>
  <button id="add" type="button">Add item</button>
  <ul id="items"></ul>
  <script>
    document.getElementById('add').addEventListener('click', function () {
      var li = document.createElement('li');
      li.textContent = 'Item';
      document.getElementById('items').appendChild(li);
    });
  </script>
</body>
</html>
```

**Verify:** none yet.

---

## Prompt 13: demos/sample-site/sample-site.spec.ts

**Context:** Sample demo used as the acceptance fixture for E1 (and later E3/E5). It uses the fixture import swap, a main-frame scene, an iframe scene with a constant `frameLocator` (the readable alternative to the repeated `locator('iframe...').contentFrame()` chain), a caption override, a `demo.wait`, and a silent scene. Codegen-style statements stay untouched; only `demo.scene(...)` marker lines are added.
**Target File:** `demos/sample-site/sample-site.spec.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folders) with exactly this content.
```ts
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '../../src/demo-fixture';

const pageUrl = pathToFileURL(path.join(__dirname, '../../site/page.html')).href;

test('sample-site', async ({ page, demo }) => {
  await page.goto(pageUrl);
  await demo.scene('open-page', 'First, we open the sample page and press the main button.');
  await page.getByRole('button', { name: 'Increment' }).click();
  await expect(page.locator('#count')).toHaveText('Count: 1');

  await demo.scene('framed-widget', 'Next, the same works inside an embedded frame.', {
    caption: 'Works inside an iframe too.',
  });
  const widget = page.frameLocator('iframe[title="Sample Widget"]');
  await widget.getByRole('button', { name: 'Add item' }).click();
  await expect(widget.locator('#items li')).toHaveCount(1);
  await demo.wait(500);

  await demo.scene('wrap-up');
  await demo.end();
});
```

**Verify:**
```
npx tsc --noEmit
npx playwright test demos/sample-site/sample-site.spec.ts
```
Expected: `tsc` no output; Playwright prints `1 passed` (this is OFF mode: the spec runs as a normal test).

---

## Prompt 14: pdg.config.ts

**Context:** Global tool config at the repo root. An empty object means "all defaults". Edit this file later to change TTS voice, captions, padding, `slowMo`, pronunciations, etc.
**Target File:** `pdg.config.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { defineConfig } from './src/schemas/index';

export default defineConfig({});
```

**Verify:** `npx tsc --noEmit` → no output, exit 0. Also add `"pdg.config.ts"` is already covered by tsconfig only if listed; do NOT edit tsconfig — ignore if not type-checked.

---

## Prompt 15: src/config-loader.ts

**Context:** Loads `pdg.config.ts` from the repo root (it runs under `tsx`, so `require` of a `.ts` file works) and resolves it through the config schema. If the file is missing, defaults are used.
**Target File:** `src/config-loader.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveConfig, type Config } from './schemas/index';

export const CONFIG_FILE = 'pdg.config.ts';

export function loadConfig(root: string = process.cwd()): Config {
  const file = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(file)) return resolveConfig({});
  const mod = require(file);
  return resolveConfig(mod.default ?? mod);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 16: src/project.ts

**Context:** Project layout rules: demo `<name>` lives in `demos/<name>/<name>.spec.ts`; one test per spec file; demo names are kebab-case.
**Target File:** `src/project.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as path from 'node:path';
import { SCENE_ID_PATTERN } from './schemas/index';

export function assertDemoName(demo: string): void {
  if (!SCENE_ID_PATTERN.test(demo)) {
    throw new Error(`invalid demo name "${demo}" (use kebab-case, e.g. "gsc-insight")`);
  }
}

export function specFile(demo: string, root: string = process.cwd()): string {
  assertDemoName(demo);
  return path.join(root, 'demos', demo, `${demo}.spec.ts`);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 17: src/runner.ts

**Context:** Writes `run.json` and starts Playwright with `PDG_RUN` pointing at it. Playwright's own output is shown in the terminal. Returns the exit status.
**Target File:** `src/runner.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { buildDir, writeJson } from './io';
import { RunSchema, type Config } from './schemas/index';
import { RUN_ENV } from './runtime/run-file';

export function writeRunFile(
  mode: 'collect' | 'record',
  demo: string,
  config: Config,
  root: string = process.cwd(),
): string {
  const outDir = buildDir(demo, root);
  const file = path.join(outDir, 'run.json');
  writeJson(file, RunSchema, { version: 1, mode, demo, outDir, config });
  return file;
}

export function runPlaywright(specRelPath: string, runFile: string, root: string = process.cwd()): number {
  const result = spawnSync('npx', ['playwright', 'test', specRelPath], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, [RUN_ENV]: runFile },
  });
  return result.status ?? 1;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 18: src/stages/collect.ts

**Context:** The `collect` stage: run the spec in collect mode (fast, no video), then read and validate `narration.json`. A stale `narration.json` is deleted first. Fails with a clear message if the test fails, if the file was not written (e.g. the test never used the `demo` fixture), or if there are no scenes.
**Target File:** `src/stages/collect.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { runPlaywright, writeRunFile } from '../runner';
import { NarrationFileSchema, type NarrationFile } from '../schemas/index';

export function collectStage(demo: string, root: string = process.cwd()): NarrationFile {
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);

  const runFile = writeRunFile('collect', demo, loadConfig(root), root);
  const out = path.join(buildDir(demo, root), 'narration.json');
  fs.rmSync(out, { force: true });

  const status = runPlaywright(path.relative(root, spec), runFile, root);
  if (status !== 0) {
    throw new Error(`playwright exited with status ${status}; narration.json not written`);
  }
  if (!fs.existsSync(out)) {
    throw new Error('the test passed but narration.json was not written (does the test use the "demo" fixture?)');
  }
  const file = readJson(out, NarrationFileSchema);
  if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
  return file;
}

export function formatCollectSummary(file: NarrationFile): string {
  const lines = file.scenes.map((s, i) => {
    const detail = s.narration === null ? 'silent' : `${s.narration.length} chars`;
    return `  ${i + 1}. ${s.id} (${detail})`;
  });
  return [`${file.demo}: ${file.scenes.length} scenes`, ...lines].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 19: tests/project-collect.test.ts

**Context:** Unit tests for `assertDemoName`, `specFile` and `formatCollectSummary` (no Playwright run here).
**Target File:** `tests/project-collect.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { assertDemoName, specFile } from '../src/project';
import { formatCollectSummary } from '../src/stages/collect';
import { NarrationFileSchema } from '../src/schemas/index';

describe('project layout', () => {
  it('accepts kebab-case demo names', () => {
    expect(() => assertDemoName('gsc-insight')).not.toThrow();
  });

  it('rejects bad demo names', () => {
    expect(() => assertDemoName('GSC_Insight')).toThrow(/invalid demo name/);
    expect(() => assertDemoName('../evil')).toThrow(/invalid demo name/);
  });

  it('builds the spec path', () => {
    expect(specFile('gsc-insight', '/r')).toBe(path.join('/r', 'demos', 'gsc-insight', 'gsc-insight.spec.ts'));
  });
});

describe('formatCollectSummary', () => {
  it('lists scenes with char counts and marks silent scenes', () => {
    const f = readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'narration.json'), NarrationFileSchema);
    const first = f.scenes[0].narration as string;
    const lines = formatCollectSummary(f).split('\n');
    expect(lines[0]).toBe('gsc-insight: 4 scenes');
    expect(lines[1]).toBe(`  1. load-data (${first.length} chars)`);
    expect(lines[4]).toBe('  4. outro (silent)');
  });
});
```

**Verify:** `npx vitest run tests/project-collect.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 20: src/cli.ts

**Context:** Replace the `collect` placeholder with the real command. Three edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the import line `import { resolveConfig } from './schemas/index';`
Instruction: add one new line directly after it.
```ts
import { collectStage, formatCollectSummary } from './stages/collect';
```

**Change 2:**
Identifier: the line starting `const STAGES = [`
Instruction: replace that whole line with the following (the only difference is that `'collect'` is removed).
```ts
const STAGES = ['synthesize', 'record', 'captions', 'audio', 'render'] as const;
```

**Change 3:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('collect <demo>')
  .description('run the test fast and extract scenes and narration into narration.json')
  .action((demo: string) => {
    console.log(formatCollectSummary(collectStage(demo)));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js --help
node bin/pdg.js collect sample-site
cat .build/sample-site/narration.json
```
Expected: `tsc` no output; help still lists `collect`; the collect run prints Playwright's `1 passed` and then:
```
sample-site: 3 scenes
  1. open-page (56 chars)
  2. framed-widget (45 chars)
  3. wrap-up (silent)
```
(char counts may differ by a few only if the spec text differs); the JSON file contains 3 scenes with ids `open-page`, `framed-widget`, `wrap-up`.

---

## Prompt 21: tests/e2e-collect.test.ts

**Context:** Real end-to-end tests. They run the actual CLI and Playwright (about 5–15 seconds each). They prove: (1) collect mode produces `narration.json`, including the iframe scene and the caption override; (2) the same spec passes as a plain Playwright test in off mode and writes no artifacts.
**Target File:** `tests/e2e-collect.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { NarrationFileSchema } from '../src/schemas/index';

const root = process.cwd();
const buildDir = path.join(root, '.build', 'sample-site');
const narrationPath = path.join(buildDir, 'narration.json');

describe('collect end to end', () => {
  it('pdg collect writes narration.json for the sample demo', () => {
    fs.rmSync(buildDir, { recursive: true, force: true });
    const r = spawnSync('node', ['bin/pdg.js', 'collect', 'sample-site'], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const f = readJson(narrationPath, NarrationFileSchema);
    expect(f.scenes.map((s) => s.id)).toEqual(['open-page', 'framed-widget', 'wrap-up']);
    expect(f.scenes[1].caption).toBe('Works inside an iframe too.');
    expect(f.scenes[2].narration).toBeNull();
  }, 120_000);

  it('the same spec passes as a normal test in off mode and writes no narration', () => {
    fs.rmSync(buildDir, { recursive: true, force: true });
    const env = { ...process.env };
    delete env.PDG_RUN;
    const r = spawnSync('npx', ['playwright', 'test', 'demos/sample-site/sample-site.spec.ts'], {
      cwd: root,
      encoding: 'utf8',
      env,
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(fs.existsSync(narrationPath)).toBe(false);
  }, 120_000);
});
```

**Verify:** `npx vitest run tests/e2e-collect.test.ts` → `2 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 22: docs/writing-demos.md

**Context:** Short how-to for turning a codegen test into a demo (the "one-line import guidance"). Documentation only.
**Target File:** `docs/writing-demos.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```markdown
# Writing a demo

1. Record with codegen against the real product:
   `npx playwright codegen <url>` and paste the result into `demos/<name>/<name>.spec.ts`
   (folder name = file name = demo name, kebab-case, one test per file).
2. Change ONE import line:
   `import { test, expect } from '../../src/demo-fixture';`
3. Add `demo` to the test arguments: `async ({ page, demo }) => { ... }`
4. Remove `screencast.start/stop`, `showActions` and `test.use({ launchOptions: { slowMo } })`.
   The tool handles recording and pacing.
5. Add marker lines. A scene runs from its marker until the next marker:
   `await demo.scene('load-data', 'First, we load the exports.');`
   - id: kebab-case, unique in the test
   - narration: omit (or `null`) for a silent scene
   - options: `{ caption, tts, padMs, offsetMs }`
   Never edit or wrap the codegen lines themselves; only insert markers between them.
6. Optional: `await demo.wait(ms)` for a deliberate pause, `await demo.end()` at the end.

Tips
- For iframes, define the frame once and reuse it:
  `const app = page.frameLocator('iframe[title="My App"]');`
- Run `npx playwright test demos/<name>/<name>.spec.ts` to check the test still passes as a normal test.
- Run `node bin/pdg.js collect <name>` to extract the scenes into `.build/<name>/narration.json`.
```

**Verify:** none.

---

## Review gate E1 (human)

Run:
```
npm test
npm run typecheck
npx playwright test demos/sample-site/sample-site.spec.ts
node bin/pdg.js collect sample-site
cat .build/sample-site/narration.json
```
Check:
1. `npm test`: 9 test files, 54 tests, all passed (31 from E0 + 10 + 7 + 4 + 2).
2. `typecheck` is silent.
3. The plain Playwright run passes with no `.build` output (off mode).
4. `collect` prints `sample-site: 3 scenes` and the JSON has the iframe scene with `"caption": "Works inside an iframe too."`.
5. Fail-fast check (manual): in the sample spec temporarily change the second marker id to `'open-page'`, run `node bin/pdg.js collect sample-site`. Expected: it fails with `duplicate id "open-page"` and no new `narration.json`. Revert the change.
6. Optional but valuable: copy your real GSC codegen test into `demos/gsc-insight/gsc-insight.spec.ts`, apply the steps in `docs/writing-demos.md`, and run `node bin/pdg.js collect gsc-insight`. This is not required for the gate, but tell me what breaks.

If anything fails, send me the failing prompt number and the full output. Do not continue to E2 until E1 is green.
