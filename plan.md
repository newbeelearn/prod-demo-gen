# prd-demo-gen — UI-1 (prepare the core for the UI)

**Scope:** the first of the UI steps. No UI code yet: this step changes the core so that a local UI server (UI-2) can drive every authoring operation through the CLI, and the CLI keeps working exactly as before for everything else.

**What changes:**

1. **Settings are JSON.** `pdg.config.ts` becomes `pdg.config.json` and `demos/<demo>/demo.config.ts` becomes `demos/<demo>/demo.config.json` (hard switch: the `.ts` files are no longer read; `pdg config-migrate` converts them once). `pdg.config.schema.json` is generated from the zod schema with every default and description, so editors complete and check the files, and the UI can build its settings form from it. `pdg config-docs --template` is replaced by `pdg config-docs --schema`.
2. **Results for other programs.** When the environment variable `PDG_RESULT` names a file, a command writes its result there as JSON when it ends (`{ "ok": true, "result": ... }` or `{ "ok": false, "error": "..." }`). The text output does not change. The UI server will run the CLI as a child process, stream its output as the live log, kill it to cancel, and read this file for the structured result.
3. **`pdg scene`** changes or removes one scene marker (narration, caption, spoken text, pauses, ai hint, id), so the structured scene editor of the UI has a safe write path that never touches other lines.

**Why the UI will run the CLI as a child process** (decided while reading the code): the stages call Playwright, ffmpeg and ffprobe with `spawnSync`/`execFileSync`, which block the Node event loop for the whole stage. Run inside the server, they would freeze log streaming and cancel. A child process per job keeps the server responsive, gives parity with the CLI for free (the UI runs the same commands), and cancel is a kill of the process group.

**Not in this step:** the server (UI-2), the frontend (UI-3). Commands outside the authoring workflow (calibrate, verify-sync, eval, author-probe, tts-check, doctor, llm-check, observe, brief, collect, synthesize, record, captions, audio, render) get no `PDG_RESULT` result yet; they write `"result": null`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. Between prompts some other tests may fail; only the Verify of the current prompt counts, and Prompt 7 checks everything. The test counts assume the end-to-end tests run (Chromium of the pinned Playwright and ffmpeg installed, as for `npm run check` today).

This plan was checked by applying every change, in order, to a clean clone of `master` and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: JSON config loader

**Context:** Settings move from TypeScript to JSON. The loader reads `pdg.config.json` and `demos/<demo>/demo.config.json`, ignores the `$schema` key, names the file and the setting when a value is invalid, and refuses old `.ts` files with a pointer to `pdg config-migrate`. `writeConfigFile` is what `pdg new` and the UI use to write a config file.
**Target Files:** `src/config-loader.ts`, `tests/config-loader.test.ts` (new)

**Change 1:** `src/config-loader.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { deepMerge } from './deep-merge';
import { resolveConfig, type Config } from './schemas/index';

export const CONFIG_FILE = 'pdg.config.json';
export const DEMO_CONFIG_FILE = 'demo.config.json';
export const SCHEMA_FILE = 'pdg.config.schema.json';
export const OLD_CONFIG_FILE = 'pdg.config.ts';
export const OLD_DEMO_CONFIG_FILE = 'demo.config.ts';

export function globalConfigFile(root: string = process.cwd()): string {
  return path.join(root, CONFIG_FILE);
}

export function demoConfigFile(demo: string, root: string = process.cwd()): string {
  return path.join(root, 'demos', demo, DEMO_CONFIG_FILE);
}

export function schemaRef(kind: 'global' | 'demo'): string {
  return kind === 'global' ? `./${SCHEMA_FILE}` : `../../${SCHEMA_FILE}`;
}

function oldFileOf(file: string): string {
  const base = path.basename(file) === DEMO_CONFIG_FILE ? OLD_DEMO_CONFIG_FILE : OLD_CONFIG_FILE;
  return path.join(path.dirname(file), base);
}

export function readConfigFile(file: string): Record<string, unknown> {
  const old = oldFileOf(file);
  if (fs.existsSync(old)) {
    throw new Error(`${old} is no longer read; settings are JSON now. Convert it with: pdg config-migrate`);
  }
  if (!fs.existsSync(file)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: cannot read JSON (${(e as Error).message})`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`${file}: must contain a JSON object`);
  }
  const { $schema: _schema, ...settings } = raw as Record<string, unknown>;
  return settings;
}

export function checkSettings(settings: unknown, label: string): void {
  try {
    resolveConfig(settings);
  } catch (e) {
    const issues = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues;
    if (issues === undefined) throw e;
    const text = issues.map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`${label}: invalid settings (${text})`);
  }
}

export function loadConfig(root: string = process.cwd(), demo?: string): Config {
  const globalFile = globalConfigFile(root);
  const global = readConfigFile(globalFile);
  checkSettings(global, globalFile);
  if (demo === undefined) return resolveConfig(global);
  const demoFile = demoConfigFile(demo, root);
  const local = readConfigFile(demoFile);
  checkSettings(deepMerge(global, local), demoFile);
  return resolveConfig(deepMerge(global, local));
}

export function writeConfigFile(file: string, kind: 'global' | 'demo', settings: Record<string, unknown>): void {
  const { $schema: _schema, ...rest } = settings;
  checkSettings(rest, file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ $schema: schemaRef(kind), ...rest }, null, 2) + '\n');
}
```

**Change 2:** `tests/config-loader.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { demoConfigFile, globalConfigFile, loadConfig, writeConfigFile } from '../src/config-loader';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-config-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  return root;
}

describe('JSON config files', () => {
  it('uses the defaults when there are no config files', () => {
    expect(loadConfig(makeRoot(), 'demo-a').padMs).toBe(400);
  });

  it('merges the demo config over the global config and ignores $schema', () => {
    const root = makeRoot();
    fs.writeFileSync(globalConfigFile(root), JSON.stringify({ $schema: './pdg.config.schema.json', padMs: 500, video: { fps: 25 } }));
    fs.writeFileSync(demoConfigFile('demo-a', root), JSON.stringify({ $schema: '../../pdg.config.schema.json', video: { width: 1920 } }));
    const config = loadConfig(root, 'demo-a');
    expect(config.padMs).toBe(500);
    expect(config.video).toEqual({ width: 1920, height: 800, fps: 25 });
    expect(loadConfig(root).video.width).toBe(1280);
  });

  it('names the file and the setting when a value is invalid', () => {
    const root = makeRoot();
    fs.writeFileSync(demoConfigFile('demo-a', root), JSON.stringify({ padMs: -1 }));
    expect(() => loadConfig(root, 'demo-a')).toThrow(/demo\.config\.json: invalid settings \(padMs: /);
  });

  it('names the file when the JSON is broken', () => {
    const root = makeRoot();
    fs.writeFileSync(globalConfigFile(root), '{ padMs: 500 }');
    expect(() => loadConfig(root)).toThrow(/pdg\.config\.json: cannot read JSON/);
  });

  it('refuses old TypeScript config files and names the migration command', () => {
    const root = makeRoot();
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.ts'), 'export default {};\n');
    expect(() => loadConfig(root, 'demo-a')).toThrow(/demo\.config\.ts is no longer read.*pdg config-migrate/);
    fs.writeFileSync(path.join(root, 'pdg.config.ts'), 'export default {};\n');
    expect(() => loadConfig(root)).toThrow(/pdg\.config\.ts is no longer read/);
  });

  it('writeConfigFile puts $schema first and refuses invalid settings', () => {
    const root = makeRoot();
    const file = demoConfigFile('demo-a', root);
    writeConfigFile(file, 'demo', { padMs: 600, $schema: 'old' });
    expect(fs.readFileSync(file, 'utf8')).toBe('{\n  "$schema": "../../pdg.config.schema.json",\n  "padMs": 600\n}\n');
    expect(() => writeConfigFile(file, 'demo', { padMs: 'slow' })).toThrow(/invalid settings/);
    expect(loadConfig(root, 'demo-a').padMs).toBe(600);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/config-loader.test.ts` ends with `Tests  6 passed (6)`.

---

## Prompt 2: pdg config-migrate (logic)

**Context:** Converts the old TypeScript config files once. All files are checked before any is written; then each `.json` file is written and its `.ts` file deleted. The loader is a parameter so the tests do not need to load TypeScript.
**Target Files:** `src/config-migrate.ts` (new), `tests/config-migrate.test.ts` (new)

**Change 1:** `src/config-migrate.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  checkSettings,
  CONFIG_FILE,
  DEMO_CONFIG_FILE,
  OLD_CONFIG_FILE,
  OLD_DEMO_CONFIG_FILE,
  writeConfigFile,
} from './config-loader';

export interface MigrateRow {
  from: string;
  to: string;
}

export type ModuleLoader = (file: string) => unknown;

function requireDefault(file: string): unknown {
  const mod = require(file);
  return mod.default ?? mod;
}

function candidates(root: string): { from: string; to: string; kind: 'global' | 'demo' }[] {
  const out: { from: string; to: string; kind: 'global' | 'demo' }[] = [];
  out.push({ from: path.join(root, OLD_CONFIG_FILE), to: path.join(root, CONFIG_FILE), kind: 'global' });
  const demos = path.join(root, 'demos');
  if (fs.existsSync(demos)) {
    for (const name of fs.readdirSync(demos).sort()) {
      const dir = path.join(demos, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      out.push({ from: path.join(dir, OLD_DEMO_CONFIG_FILE), to: path.join(dir, DEMO_CONFIG_FILE), kind: 'demo' });
    }
  }
  return out.filter((c) => fs.existsSync(c.from));
}

export function migrateConfigs(root: string = process.cwd(), load: ModuleLoader = requireDefault): MigrateRow[] {
  const planned: { from: string; to: string; kind: 'global' | 'demo'; settings: Record<string, unknown> }[] = [];
  for (const c of candidates(root)) {
    if (fs.existsSync(c.to)) throw new Error(`${c.to} already exists; remove one of ${c.from} and ${c.to} by hand`);
    const value = load(c.from);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`${c.from}: the default export is not an object`);
    }
    const settings = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
    if (!isDeepStrictEqual(settings, value)) {
      throw new Error(`${c.from}: holds values that JSON cannot store (functions, undefined, ...); convert it by hand`);
    }
    checkSettings(settings, c.from);
    planned.push({ ...c, settings });
  }
  for (const p of planned) {
    writeConfigFile(p.to, p.kind, p.settings);
    fs.rmSync(p.from);
  }
  return planned.map((p) => ({ from: p.from, to: p.to }));
}

export function formatMigrate(rows: MigrateRow[], root: string = process.cwd()): string {
  if (rows.length === 0) return 'no TypeScript config files found; nothing to convert';
  return rows.map((r) => `converted ${path.relative(root, r.from)} -> ${path.relative(root, r.to)}`).join('\n');
}
```

**Change 2:** `tests/config-migrate.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatMigrate, migrateConfigs } from '../src/config-migrate';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-migrate-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.mkdirSync(path.join(root, 'demos', 'demo-b'), { recursive: true });
  return root;
}

describe('pdg config-migrate', () => {
  it('converts the global and the demo configs and deletes the .ts files', () => {
    const root = makeRoot();
    const values: Record<string, unknown> = {
      [path.join(root, 'pdg.config.ts')]: { syncOffsetMs: 70 },
      [path.join(root, 'demos', 'demo-a', 'demo.config.ts')]: {},
    };
    for (const file of Object.keys(values)) fs.writeFileSync(file, '// old\n');
    const rows = migrateConfigs(root, (file) => values[file]);
    expect(rows.map((r) => path.relative(root, r.to))).toEqual(['pdg.config.json', path.join('demos', 'demo-a', 'demo.config.json')]);
    expect(fs.readFileSync(path.join(root, 'pdg.config.json'), 'utf8')).toBe(
      '{\n  "$schema": "./pdg.config.schema.json",\n  "syncOffsetMs": 70\n}\n',
    );
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.json'), 'utf8')).toBe(
      '{\n  "$schema": "../../pdg.config.schema.json"\n}\n',
    );
    for (const file of Object.keys(values)) expect(fs.existsSync(file)).toBe(false);
    expect(formatMigrate(rows, root)).toBe('converted pdg.config.ts -> pdg.config.json\nconverted demos/demo-a/demo.config.ts -> demos/demo-a/demo.config.json');
  });

  it('changes nothing when one file cannot be converted', () => {
    const root = makeRoot();
    const good = path.join(root, 'pdg.config.ts');
    const bad = path.join(root, 'demos', 'demo-b', 'demo.config.ts');
    fs.writeFileSync(good, '// old\n');
    fs.writeFileSync(bad, '// old\n');
    const load = (file: string): unknown => (file === good ? { padMs: 500 } : { padMs: () => 500 });
    expect(() => migrateConfigs(root, load)).toThrow(/demo\.config\.ts: holds values that JSON cannot store/);
    expect(fs.existsSync(good)).toBe(true);
    expect(fs.existsSync(path.join(root, 'pdg.config.json'))).toBe(false);
  });

  it('refuses invalid settings and an existing JSON file', () => {
    const root = makeRoot();
    fs.writeFileSync(path.join(root, 'pdg.config.ts'), '// old\n');
    expect(() => migrateConfigs(root, () => ({ padMs: -5 }))).toThrow(/invalid settings/);
    fs.writeFileSync(path.join(root, 'pdg.config.json'), '{}\n');
    expect(() => migrateConfigs(root, () => ({}))).toThrow(/already exists/);
  });

  it('reports when there is nothing to convert', () => {
    const root = makeRoot();
    expect(migrateConfigs(root, () => ({}))).toEqual([]);
    expect(formatMigrate([], root)).toBe('no TypeScript config files found; nothing to convert');
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/config-migrate.test.ts` ends with `Tests  4 passed (4)`.

---

## Prompt 3: switch the code to JSON config

**Context:** The commented TypeScript template is replaced by a JSON schema (zod `toJSONSchema`, with the descriptions of `CONFIG_DOCS`). `pdg new` writes an empty demo config that points to the schema. Messages and option texts name the JSON files. `pdg config-migrate` is added to the CLI. The tests that used the old template or `.ts` file names are updated.
**Target Files:** `src/config-docs.ts`, `src/scaffold.ts`, `src/ai/brief.ts`, `src/stages/calibrate.ts`, `src/cli.ts`, `tests/config-docs.test.ts`, `tests/scaffold.test.ts`, `tests/scaffold-bare.test.ts`, `tests/author.test.ts`

**Change 1:** `src/config-docs.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { resolveConfig } from './schemas/index';

export const CONFIG_DOCS: Record<string, string> = {
```
Replace with:
```ts
import { z } from 'zod';
import { ConfigSchema, resolveConfig } from './schemas/index';

export const CONFIG_DOCS: Record<string, string> = {
```

**Change 2:** `src/config-docs.ts`
Identifier: the block that starts near line 167 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

function renderBlock(tree: Tree, prefix: string, depth: number, lines: string[]): void {
  const indent = '  '.repeat(depth);
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) {
      lines.push(`${indent}${key}: {`);
      renderBlock(value, path, depth + 1, lines);
      lines.push(`${indent}},`);
    } else if (Array.isArray(value) && value.length > 0) {
      lines.push(`${indent}${key}: [  // ${docFor(path)}`);
      for (const element of value) lines.push(`${indent}  ${literal(element)},`);
      lines.push(`${indent}],`);
    } else if (Array.isArray(value)) {
      lines.push(`${indent}${key}: [],  // ${docFor(path)}`);
    } else {
      lines.push(`${indent}${key}: ${literal(value)},  // ${docFor(path)}`);
    }
    if (depth === 0) lines.push('');
  }
}

export type TemplateKind = 'demo' | 'global';

export function renderConfigTemplate(kind: TemplateKind = 'demo'): string {
  const lines: string[] = [];
  renderBlock(docTree(), '', 0, lines);
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const importPath = kind === 'demo' ? '../../src/schemas/index' : './src/schemas/index';
  const scope =
    kind === 'demo'
      ? 'Settings for this demo only; anything omitted comes from pdg.config.ts.'
      : 'Settings for all demos; a demo can override them in demos/<name>/demo.config.ts.';
  return [
    `import { defineConfig } from '${importPath}';`,
    '',
    `// ${scope}`,
    '// Uncomment what you need. The values shown are the defaults.',
    '// Full reference: docs/config-reference.md',
    'export default defineConfig({',
    ...lines.map((l) => (l === '' ? '' : `  // ${l}`)),
    '});',
    '',
  ].join('\n');
}

function defaultCell(value: unknown): string {
  if (value instanceof Raw) return '(none)';
  if (Array.isArray(value)) return value.length === 0 ? '`[]`' : `(${value.length} lines; see config-docs --template)`;
  return `\`${literal(value)}\``;
}
```
Replace with:
```ts
}

interface SchemaNode {
  description?: string;
  properties?: Record<string, SchemaNode>;
  [key: string]: unknown;
}

function describeNode(node: SchemaNode, prefix: string): void {
  for (const [key, child] of Object.entries(node.properties ?? {})) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    const doc = CONFIG_DOCS[path];
    if (doc !== undefined) child.description = doc;
    describeNode(child, path);
  }
}

export function renderConfigSchema(): string {
  const schema = z.toJSONSchema(ConfigSchema, { io: 'input' }) as SchemaNode;
  describeNode(schema, '');
  const properties = { $schema: { type: 'string', description: 'path of this schema file, for editors' }, ...schema.properties };
  const out = { ...schema, title: 'pdg settings', properties };
  return JSON.stringify(out, null, 2) + '\n';
}

function defaultCell(value: unknown): string {
  if (value instanceof Raw) return '(none)';
  if (Array.isArray(value)) return value.length === 0 ? '`[]`' : `(${value.length} lines; the default is in pdg.config.schema.json)`;
  return `\`${literal(value)}\``;
}
```

**Change 3:** `src/config-docs.ts`
Identifier: the block that starts near line 224 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    '',
    'Generated by `node bin/pdg.js config-docs`; do not edit by hand.',
    'Set values in `pdg.config.ts` (all demos) or `demos/<name>/demo.config.ts` (one demo; objects are merged, other values replace).',
    'A commented template with every setting: `node bin/pdg.js config-docs --template`.',
    '',
    '| Setting | Default | Description |',
```
Replace with:
```ts
    '',
    'Generated by `node bin/pdg.js config-docs`; do not edit by hand.',
    'Set values in `pdg.config.json` (all demos) or `demos/<name>/demo.config.json` (one demo; objects are merged, other values replace).',
    'Editors check and complete both files with `pdg.config.schema.json` (generated by `node bin/pdg.js config-docs --schema`).',
    '',
    '| Setting | Default | Description |',
```

**Change 4:** `src/scaffold.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigTemplate } from './config-docs';
import { assertDemoName } from './project';

```
Replace with:
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEMO_CONFIG_FILE, writeConfigFile } from './config-loader';
import { assertDemoName } from './project';

```

**Change 5:** `src/scaffold.ts`
Identifier: the block that starts near line 63 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  fs.writeFileSync(spec, specTemplate(name, url));
  fs.writeFileSync(config, renderConfigTemplate('demo'));
  return [spec, config];
}
```
Replace with:
```ts
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, DEMO_CONFIG_FILE);
  fs.writeFileSync(spec, specTemplate(name, url));
  writeConfigFile(config, 'demo', {});
  return [spec, config];
}
```

**Change 6:** `src/scaffold.ts`
Identifier: the block that starts near line 88 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  const dir = path.join(root, 'demos', name);
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  if (fs.existsSync(spec)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
```
Replace with:
```ts
  const dir = path.join(root, 'demos', name);
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, DEMO_CONFIG_FILE);
  if (fs.existsSync(spec)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
```

**Change 7:** `src/scaffold.ts`
Identifier: the block that starts near line 95 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  created.push(spec);
  if (!fs.existsSync(config)) {
    fs.writeFileSync(config, renderConfigTemplate('demo'));
    created.push(config);
  }
```
Replace with:
```ts
  created.push(spec);
  if (!fs.existsSync(config)) {
    writeConfigFile(config, 'demo', {});
    created.push(config);
  }
```

**Change 8:** `src/ai/brief.ts`
Identifier: the block that starts near line 72 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
export function productWarning(config: Config): string | null {
  if (config.ai.title || config.ai.description) return null;
  return 'ai.title and ai.description are not set: the model does not know what the product is. Set them in pdg.config.ts or demos/<name>/demo.config.ts (ai: { title, description }).';
}

```
Replace with:
```ts
export function productWarning(config: Config): string | null {
  if (config.ai.title || config.ai.description) return null;
  return 'ai.title and ai.description are not set: the model does not know what the product is. Set them in pdg.config.json or demos/<name>/demo.config.json ("ai": { "title": ..., "description": ... }).';
}

```

**Change 9:** `src/stages/calibrate.ts`
Identifier: the block that starts near line 53 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    ...lines,
    `suggested syncOffsetMs: ${result.suggestedMs}`,
    'set it in pdg.config.ts as: syncOffsetMs: <value>',
  ].join('\n');
}
```
Replace with:
```ts
    ...lines,
    `suggested syncOffsetMs: ${result.suggestedMs}`,
    'set it in pdg.config.json as: "syncOffsetMs": <value>',
  ].join('\n');
}
```

**Change 10:** `src/cli.ts`
Identifier: the option descriptions of `tts-check`, `config-show`, `author-probe` and `llm-check`
Instruction: replace every occurrence of `demo.config.ts` with `demo.config.json`. There are exactly 4 occurrences; change nothing else.

**Change 11:** `src/cli.ts`
Identifier: the import of `./config-docs` (line 3)
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { renderConfigReference, renderConfigTemplate } from './config-docs';
```
Replace with:
```ts
import { renderConfigReference, renderConfigSchema } from './config-docs';
import { formatMigrate, migrateConfigs } from './config-migrate';
```

**Change 12:** `src/cli.ts`
Identifier: the body of the `config-docs` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  .description('print the settings reference (markdown), or a commented config file with --template')
  .option('--template', 'print a commented config file with every setting and its default')
  .option('--global', 'with --template: for pdg.config.ts instead of a demo config')
  .action((options: { template?: boolean; global?: boolean }) => {
    process.stdout.write(
      options.template ? renderConfigTemplate(options.global ? 'global' : 'demo') : renderConfigReference(),
    );
  });
```
Replace with:
```ts
  .description('print the settings reference (markdown), or the JSON schema of the config files with --schema')
  .option('--schema', 'print the JSON schema (the content of pdg.config.schema.json)')
  .action((options: { schema?: boolean }) => {
    process.stdout.write(options.schema ? renderConfigSchema() : renderConfigReference());
  });

program
  .command('config-migrate')
  .description('convert pdg.config.ts and demos/*/demo.config.ts into JSON files and delete the .ts files')
  .action(() => {
    console.log(formatMigrate(migrateConfigs()));
  });
```

**Change 13:** `tests/config-docs.test.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { CONFIG_DOCS, configLeafPaths, renderConfigReference, renderConfigSchema } from '../src/config-docs';

interface Node {
  description?: string;
  properties?: Record<string, Node>;
}

function nodeAt(schema: Node, path: string): Node | undefined {
  let node: Node | undefined = schema;
  for (const part of path.split('.')) node = node?.properties?.[part];
  return node;
}

describe('settings documentation', () => {
  it('has exactly one single-line description per setting (no missing, no stale)', () => {
    expect(Object.keys(CONFIG_DOCS).sort()).toEqual(configLeafPaths().sort());
    for (const doc of Object.values(CONFIG_DOCS)) expect(doc).not.toContain('\n');
  });

  it('the JSON schema carries the description of every setting', () => {
    const schema = JSON.parse(renderConfigSchema()) as Node;
    for (const path of configLeafPaths()) {
      if (path.startsWith('ai.styles.')) continue;
      expect(nodeAt(schema, path)?.description, path).toBe(CONFIG_DOCS[path]);
    }
  });

  it('the JSON schema allows the $schema key and gives defaults', () => {
    const schema = JSON.parse(renderConfigSchema()) as { properties: Record<string, { type?: string; default?: unknown }> };
    expect(schema.properties.$schema.type).toBe('string');
    expect(schema.properties.padMs.default).toBe(400);
  });

  it('the reference table lists defaults and descriptions', () => {
    const text = renderConfigReference();
    expect(text).toContain('| `video.fps` | `30` | frames per second of the recording and of the final video |');
    expect(text).toContain('| `tts.apiKey` | (none) |');
    expect(text).toContain('| `pronunciations` | `{}` |');
    expect(text).toContain("| `ai.narration.model` | `'local'` |");
  });
});
```

**Change 14:** `tests/scaffold.test.ts`
Identifier: the block that starts near line 3 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import * as os from 'node:os';
import * as path from 'node:path';
import { renderConfigTemplate } from '../src/config-docs';
import { scaffoldDemo, specTemplate } from '../src/scaffold';

```
Replace with:
```ts
import * as os from 'node:os';
import * as path from 'node:path';
import { scaffoldDemo, specTemplate } from '../src/scaffold';

```

**Change 15:** `tests/scaffold.test.ts`
Identifier: the block that starts near line 25 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts

describe('scaffoldDemo', () => {
  it('creates the spec and a demo config with every setting commented out', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    const [spec, config] = scaffoldDemo('my-demo', 'http://localhost:3000/', root);
    expect(spec).toBe(path.join(root, 'demos', 'my-demo', 'my-demo.spec.ts'));
    expect(fs.existsSync(spec)).toBe(true);
    expect(fs.readFileSync(config, 'utf8')).toBe(renderConfigTemplate('demo'));
  });

```
Replace with:
```ts

describe('scaffoldDemo', () => {
  it('creates the spec and an empty demo config that points to the schema', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    const [spec, config] = scaffoldDemo('my-demo', 'http://localhost:3000/', root);
    expect(spec).toBe(path.join(root, 'demos', 'my-demo', 'my-demo.spec.ts'));
    expect(fs.existsSync(spec)).toBe(true);
    expect(fs.readFileSync(config, 'utf8')).toBe('{\n  "$schema": "../../pdg.config.schema.json"\n}\n');
  });

```

**Change 16:** `tests/scaffold-bare.test.ts`
Identifier: the block that starts near line 17 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const files = scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(files.map((f) => path.basename(f))).toEqual(['my-demo.spec.ts', 'demo.config.ts']);
    for (const file of files) expect(fs.existsSync(file)).toBe(true);
  });
```
Replace with:
```ts
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const files = scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(files.map((f) => path.basename(f))).toEqual(['my-demo.spec.ts', 'demo.config.json']);
    for (const file of files) expect(fs.existsSync(file)).toBe(true);
  });
```

**Change 17:** `tests/author.test.ts`
Identifier: the block that starts near line 195 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.ts'), '// mine\n');
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(new FakePage([S0, S1]), client) });
    expect(result.created).toBe(true);
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.ts'), 'utf8')).toBe('// mine\n');
  });

```
Replace with:
```ts
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.json'), '{ "padMs": 500 }\n');
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(new FakePage([S0, S1]), client) });
    expect(result.created).toBe(true);
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.json'), 'utf8')).toBe('{ "padMs": 500 }\n');
  });

```

**Verify:** `npx tsc --noEmit` prints nothing. `grep -c "demo.config.ts" src/cli.ts` prints `1` (only the description of `config-migrate`). `npx vitest run tests/config-docs.test.ts tests/scaffold.test.ts tests/scaffold-bare.test.ts tests/author.test.ts tests/config-loader.test.ts tests/config-migrate.test.ts` ends with `Tests  34 passed (34)`.

---

## Prompt 4: config files of the repository and generated files

**Context:** The repository itself switches to JSON. `pdg.config.schema.json` and `docs/config-reference.md` are generated from the code; a drift test keeps the schema file up to date, like the one for the reference.
**Target Files:** `pdg.config.ts` (deleted), `pdg.config.json` (new), `pdg.config.schema.json` (new, generated), `docs/config-reference.md` (generated), `tests/docs-drift.test.ts`

**Change 1:** `pdg.config.ts`
Identifier: whole file
Instruction: delete the file with `git rm pdg.config.ts`.

**Change 2:** `pdg.config.json`
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "$schema": "./pdg.config.schema.json"
}
```

**Change 3:** generate the schema file
Instruction: run exactly this command from the repository root:
```
node bin/pdg.js config-docs --schema > pdg.config.schema.json
```

**Change 4:** regenerate the settings reference
Instruction: run exactly this command from the repository root:
```
node bin/pdg.js config-docs > docs/config-reference.md
```

**Change 5:** `tests/docs-drift.test.ts`
Identifier: the block that starts near line 2 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigReference } from '../src/config-docs';

const doc = (name: string): string => fs.readFileSync(path.join(process.cwd(), 'docs', name), 'utf8');
```
Replace with:
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigReference, renderConfigSchema } from '../src/config-docs';

const doc = (name: string): string => fs.readFileSync(path.join(process.cwd(), 'docs', name), 'utf8');
```

**Change 6:** `tests/docs-drift.test.ts`
Identifier: the block that starts near line 13 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  });

  it('docs/spec-reference.md covers every scene option and demo call', () => {
    const text = doc('spec-reference.md');
```
Replace with:
```ts
  });

  it('pdg.config.schema.json matches the settings in the code', () => {
    const file = fs.readFileSync(path.join(process.cwd(), 'pdg.config.schema.json'), 'utf8');
    expect(file, 'regenerate with: node bin/pdg.js config-docs --schema > pdg.config.schema.json').toBe(renderConfigSchema());
  });

  it('docs/spec-reference.md covers every scene option and demo call', () => {
    const text = doc('spec-reference.md');
```

**Verify:** `npx tsc --noEmit` prints nothing. `node bin/pdg.js config-show padMs` prints `400`. `head -3 docs/config-reference.md | tail -1` prints `Generated by \`node bin/pdg.js config-docs\`; do not edit by hand.` `npx vitest run tests/docs-drift.test.ts` ends with `Tests  3 passed (3)`. `npm run check` ends with `Tests  588 passed (588)`.

---

## Prompt 5: PDG_RESULT: results as JSON

**Context:** Every authoring command stores its result with `setResult(...)`; when the command ends, `writeResultFile` writes it to the file named by `PDG_RESULT` (nothing happens when the variable is not set). Errors are written as `{ ok: false, error }`. The printed output does not change.
**Target Files:** `src/result-file.ts` (new), `src/cli.ts`, `tests/result-file.test.ts` (new)

**Change 1:** `src/result-file.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';

export const RESULT_ENV = 'PDG_RESULT';

let current: unknown = null;

export function setResult(value: unknown): void {
  current = value;
}

export function writeResultFile(error: Error | null, env: NodeJS.ProcessEnv = process.env): void {
  const file = env[RESULT_ENV];
  if (file === undefined || file === '') return;
  const outcome = error === null ? { ok: true, result: current } : { ok: false, error: error.message };
  fs.writeFileSync(file, JSON.stringify(outcome, null, 2) + '\n');
}
```

**Change 2:** `src/cli.ts`
Identifier: the import of `./config-migrate`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { formatMigrate, migrateConfigs } from './config-migrate';
```
Replace with:
```ts
import { formatMigrate, migrateConfigs } from './config-migrate';
import { setResult, writeResultFile } from './result-file';
```

**Change 3:** `src/cli.ts`
Identifier: command `new`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    for (const file of scaffoldDemo(name, options.url)) console.log(`created ${file}`);
```
Replace with:
```ts
    const files = scaffoldDemo(name, options.url);
    setResult({ files });
    for (const file of files) console.log(`created ${file}`);
```

**Change 4:** `src/cli.ts`
Identifier: command `run`, the narrate line
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      if (options.narrate) log(formatNarrate(await narrateDemo(demo, { log })));
```
Replace with:
```ts
      const narrated = options.narrate ? await narrateDemo(demo, { log }) : null;
      if (narrated !== null) log(formatNarrate(narrated));
```

**Change 5:** `src/cli.ts`
Identifier: command `run`, the end
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      const rows = await runPipeline(stages, dir, { from, to, force: options.force });
      log(formatRunReport(rows));
```
Replace with:
```ts
      const rows = await runPipeline(stages, dir, { from, to, force: options.force });
      setResult({ narrate: narrated, rows });
      log(formatRunReport(rows));
```

**Change 6:** `src/cli.ts`
Identifier: command `lint`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const issues = lintDemo(demo);
    console.log(formatLint(issues));
```
Replace with:
```ts
    const issues = lintDemo(demo);
    setResult({ issues });
    console.log(formatLint(issues));
```

**Change 7:** `src/cli.ts`
Identifier: command `preview`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    console.log(`wrote ${previewStage(demo)}`);
```
Replace with:
```ts
    const file = previewStage(demo);
    setResult({ file });
    console.log(`wrote ${file}`);
```

**Change 8:** `src/cli.ts`
Identifier: command `config-migrate`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    console.log(formatMigrate(migrateConfigs()));
```
Replace with:
```ts
    const rows = migrateConfigs();
    setResult({ rows });
    console.log(formatMigrate(rows));
```

**Change 9:** `src/cli.ts`
Identifier: command `outline`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const result = outlineDemo(demo);
    console.log(options.json ? JSON.stringify(result, null, 2) : formatOutline(result.items));
```
Replace with:
```ts
    const result = outlineDemo(demo);
    setResult(result);
    console.log(options.json ? JSON.stringify(result, null, 2) : formatOutline(result.items));
```

**Change 10:** `src/cli.ts`
Identifier: command `apply`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const result = applyDemoEdits(demo, editsFile, { dryRun: options.dryRun });
```
Replace with:
```ts
    const result = applyDemoEdits(demo, editsFile, { dryRun: options.dryRun });
    setResult(result);
```

**Change 11:** `src/cli.ts`
Identifier: command `scaffold`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const result = scaffoldDemoMarkers(demo, every, { dryRun: options.dryRun });
```
Replace with:
```ts
    const result = scaffoldDemoMarkers(demo, every, { dryRun: options.dryRun });
    setResult(result);
```

**Change 12:** `src/cli.ts`
Identifier: command `narrate`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        log: (line) => console.error(line),
      });
      console.log(formatNarrate(result, { showReasoning: options.showReasoning === true || thinkingTokens !== undefined }));
```
Replace with:
```ts
        log: (line) => console.error(line),
      });
      setResult(result);
      console.log(formatNarrate(result, { showReasoning: options.showReasoning === true || thinkingTokens !== undefined }));
```

**Change 13:** `src/cli.ts`
Identifier: command `propose`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    console.log(formatPropose(await proposeDemo(demo, { apply: options.apply, dryRun: options.dryRun })));
```
Replace with:
```ts
    const result = await proposeDemo(demo, { apply: options.apply, dryRun: options.dryRun });
    setResult(result);
    console.log(formatPropose(result));
```

**Change 14:** `src/cli.ts`
Identifier: command `stitch`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      const result = await stitchDemo(demo, { file, mode: stitchModeFromFlags(options), dryRun: options.dryRun });
```
Replace with:
```ts
      const result = await stitchDemo(demo, { file, mode: stitchModeFromFlags(options), dryRun: options.dryRun });
      setResult(result);
```

**Change 15:** `src/cli.ts`
Identifier: command `codegen`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        extra: options.arg,
      });
      console.log(formatCodegen(result));
```
Replace with:
```ts
        extra: options.arg,
      });
      setResult(result);
      console.log(formatCodegen(result));
```

**Change 16:** `src/cli.ts`
Identifier: command `author`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      console.log(formatAuthor(result));
      if (options.narrate === true && result.stitched !== null && !result.stitched.dryRun && !result.stitched.cancelled) {
        console.log(formatNarrate(await narrateDemo(demo, {})));
      }
```
Replace with:
```ts
      setResult({ author: result, narrate: null });
      console.log(formatAuthor(result));
      if (options.narrate === true && result.stitched !== null && !result.stitched.dryRun && !result.stitched.cancelled) {
        const narrated = await narrateDemo(demo, {});
        setResult({ author: result, narrate: narrated });
        console.log(formatNarrate(narrated));
      }
```

**Change 17:** `src/cli.ts`
Identifier: the last lines of the file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
program.parseAsync(process.argv).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
```
Replace with:
```ts
program
  .parseAsync(process.argv)
  .then(() => writeResultFile(null))
  .catch((e: Error) => {
    writeResultFile(e);
    console.error(e.message);
    process.exit(1);
  });
```

**Change 18:** `tests/result-file.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setResult, writeResultFile } from '../src/result-file';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-result-'));

function pdg(args: string[], resultFile: string): number {
  const run = spawnSync('node', [path.join(process.cwd(), 'bin', 'pdg.js'), ...args], {
    cwd: process.cwd(),
    env: { ...process.env, PDG_RESULT: resultFile },
    encoding: 'utf8',
  });
  return run.status ?? 1;
}

describe('PDG_RESULT', () => {
  it('receives the result of a command as JSON', () => {
    const file = path.join(tmp(), 'result.json');
    expect(pdg(['outline', 'sample-site'], file)).toBe(0);
    const outcome = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.items.length).toBeGreaterThan(3);
  });

  it('receives the error message when a command fails', () => {
    const file = path.join(tmp(), 'result.json');
    expect(pdg(['outline', 'no-such-demo'], file)).toBe(1);
    const outcome = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(outcome).toEqual({ ok: false, error: expect.stringMatching(/^spec not found: /) });
  });

  it('writeResultFile writes only when PDG_RESULT is set', () => {
    const file = path.join(tmp(), 'result.json');
    setResult({ answer: 42 });
    writeResultFile(null, {});
    expect(fs.existsSync(file)).toBe(false);
    writeResultFile(null, { PDG_RESULT: file });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ ok: true, result: { answer: 42 } });
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `grep -c "setResult(" src/cli.ts` prints `14`. `npx vitest run tests/result-file.test.ts` ends with `Tests  3 passed (3)`. `PDG_RESULT=/tmp/r.json node bin/pdg.js outline sample-site > /dev/null; head -2 /tmp/r.json` prints `{` and `  "ok": true,`.

---

## Prompt 6: pdg scene

**Context:** Changes or removes one `await demo.scene(...)` marker. The marker is parsed with the existing AST helpers, merged with the change and rewritten with `markerStatement` (the same writer as `pdg apply`), so every other line stays as it is. Markers with values that are not plain literals are refused.
**Target Files:** `src/ast/scene-edit.ts` (new), `src/stages/spec-tools.ts`, `src/cli.ts`, `tests/scene-edit.test.ts` (new)

**Change 1:** `src/ast/scene-edit.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { markerStatement, oneLine, type Edit } from './edits';
import { markerIdOf, parseSpec, type AstNode } from './source';

export interface SceneFields {
  id: string;
  narration: string | null;
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
  ai?: string;
}

export interface SceneChange {
  id?: string;
  narration?: string | null;
  caption?: string | null;
  tts?: string | null;
  padMs?: number | null;
  offsetMs?: number | null;
  ai?: string | null;
}

export interface SceneEditResult {
  text: string;
  statement: string | null;
}

const STRING_OPTIONS = ['caption', 'tts', 'ai'] as const;
const NUMBER_OPTIONS = ['padMs', 'offsetMs'] as const;

function plainString(node: AstNode): string | null {
  if (node.type === 'StringLiteral') return node.value as string;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked ?? '';
  return null;
}

export function sceneFields(statement: AstNode, id: string): SceneFields {
  const args = statement.expression.argument.arguments as AstNode[];
  const byHand = (what: string): Error => new Error(`scene "${id}": ${what}; edit it by hand`);
  if (args.length > 3) throw byHand('the marker has more than three arguments');

  let narration: string | null = null;
  const second = args[1];
  if (second !== undefined && second.type !== 'NullLiteral' && !(second.type === 'Identifier' && second.name === 'undefined')) {
    narration = plainString(second);
    if (narration === null) throw byHand('its narration is not a plain string');
  }

  const fields: SceneFields = { id, narration };
  const third = args[2];
  if (third === undefined) return fields;
  if (third.type !== 'ObjectExpression') throw byHand('its options are not an object literal');
  for (const prop of third.properties as AstNode[]) {
    if (prop.type !== 'ObjectProperty' || prop.computed === true) throw byHand('its options use spread or computed keys');
    const key = prop.key.type === 'Identifier' ? (prop.key.name as string) : plainString(prop.key);
    if ((STRING_OPTIONS as readonly string[]).includes(key ?? '')) {
      const value = plainString(prop.value);
      if (value === null) throw byHand(`option ${key} is not a plain string`);
      fields[key as (typeof STRING_OPTIONS)[number]] = value;
    } else if ((NUMBER_OPTIONS as readonly string[]).includes(key ?? '')) {
      if (prop.value.type !== 'NumericLiteral') throw byHand(`option ${key} is not a plain number`);
      fields[key as (typeof NUMBER_OPTIONS)[number]] = prop.value.value as number;
    } else {
      throw byHand(`option ${String(key)} is not known to pdg scene`);
    }
  }
  return fields;
}

function findMarker(source: string, file: string, id: string): { statement: AstNode; ids: string[] } {
  const spec = parseSpec(source, file);
  const ids: string[] = [];
  let found: AstNode | null = null;
  for (const statement of spec.statements) {
    const markerId = markerIdOf(statement);
    if (markerId === null) continue;
    ids.push(markerId);
    if (markerId === id) found = statement;
  }
  if (found === null) throw new Error(`scene "${id}" not found in ${file}`);
  return { statement: found, ids };
}

export function updateScene(file: string, id: string, change: SceneChange, opts: { dryRun?: boolean } = {}): SceneEditResult {
  const source = fs.readFileSync(file, 'utf8');
  const { statement, ids } = findMarker(source, file, id);
  const next: SceneFields = { ...sceneFields(statement, id) };

  if (change.id !== undefined && change.id !== id) {
    if (!SCENE_ID_PATTERN.test(change.id)) throw new Error(`scene id "${change.id}" must be kebab-case`);
    if (ids.includes(change.id)) throw new Error(`scene id "${change.id}" already exists`);
    next.id = change.id;
  }
  if (change.narration !== undefined) {
    if (change.narration !== null && oneLine(change.narration) === '') throw new Error(`scene "${id}": narration is empty`);
    next.narration = change.narration;
  }
  for (const key of STRING_OPTIONS) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (oneLine(value) === '') throw new Error(`scene "${id}": ${key} is empty`);
    else next[key] = value;
  }
  for (const key of NUMBER_OPTIONS) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (!Number.isInteger(value) || value < 0) throw new Error(`scene "${id}": ${key} must be a whole number of 0 or more`);
    else next[key] = value;
  }

  const text = markerStatement({ ...next, insertBefore: 0 } as Edit);
  const out = source.slice(0, statement.start) + text + source.slice(statement.end);
  if (opts.dryRun !== true) fs.writeFileSync(file, out);
  return { text: out, statement: text };
}

export function removeScene(file: string, id: string, opts: { dryRun?: boolean } = {}): SceneEditResult {
  const source = fs.readFileSync(file, 'utf8');
  const { statement } = findMarker(source, file, id);
  let start = statement.start as number;
  let end = statement.end as number;
  const lineStart = source.lastIndexOf('\n', start - 1) + 1;
  const newline = source.indexOf('\n', end);
  const lineEnd = newline === -1 ? source.length : newline + 1;
  const before = source.slice(lineStart, start);
  const after = source.slice(end, lineEnd);
  if (before.trim() === '' && after.trim() === '') {
    start = lineStart;
    end = lineEnd;
  }
  const out = source.slice(0, start) + source.slice(end);
  if (opts.dryRun !== true) fs.writeFileSync(file, out);
  return { text: out, statement: null };
}
```

**Change 2:** `src/stages/spec-tools.ts`
Identifier: the block that starts near line 4 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { outlineSpec, type OutlineResult } from '../ast/outline';
import { scaffoldEdits } from '../ast/scaffold';
import { specFile } from '../project';

```
Replace with:
```ts
import { outlineSpec, type OutlineResult } from '../ast/outline';
import { scaffoldEdits } from '../ast/scaffold';
import { removeScene, updateScene, type SceneChange, type SceneEditResult } from '../ast/scene-edit';
import { specFile } from '../project';

```

**Change 3:** `src/stages/spec-tools.ts`
Identifier: the block that starts near line 44 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  return applyEdits(file, edits, { dryRun: opts.dryRun });
}
```
Replace with:
```ts
  return applyEdits(file, edits, { dryRun: opts.dryRun });
}

export function editDemoScene(demo: string, id: string, change: SceneChange, opts: SpecToolOptions = {}): SceneEditResult {
  return updateScene(specOrThrow(demo, opts.root ?? process.cwd()), id, change, { dryRun: opts.dryRun });
}

export function removeDemoScene(demo: string, id: string, opts: SpecToolOptions = {}): SceneEditResult {
  return removeScene(specOrThrow(demo, opts.root ?? process.cwd()), id, { dryRun: opts.dryRun });
}

export interface SceneFlags {
  narration?: string;
  silent?: boolean;
  caption?: string;
  tts?: string;
  padMs?: string;
  offsetMs?: string;
  ai?: string;
  clear?: string;
  rename?: string;
}

const CLEARABLE = ['caption', 'tts', 'padMs', 'offsetMs', 'ai'] as const;

function wholeNumber(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === '' || !Number.isInteger(n) || n < 0) throw new Error(`${flag} must be a whole number of 0 or more`);
  return n;
}

export function sceneChangeFromFlags(flags: SceneFlags): SceneChange {
  if (flags.narration !== undefined && flags.silent === true) throw new Error('give only one of --narration and --silent');
  const change: SceneChange = {
    id: flags.rename,
    narration: flags.silent === true ? null : flags.narration,
    caption: flags.caption,
    tts: flags.tts,
    padMs: wholeNumber(flags.padMs, '--pad-ms'),
    offsetMs: wholeNumber(flags.offsetMs, '--offset-ms'),
    ai: flags.ai,
  };
  const names = (flags.clear ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');
  for (const name of names) {
    if (!(CLEARABLE as readonly string[]).includes(name)) {
      throw new Error(`--clear: unknown option "${name}" (use ${CLEARABLE.join(', ')})`);
    }
    const key = name as (typeof CLEARABLE)[number];
    if (change[key] !== undefined) throw new Error(`--clear ${name}: do not also set it`);
    change[key] = null;
  }
  if (Object.values(change).every((v) => v === undefined)) throw new Error('nothing to change; see: pdg scene --help');
  return change;
}
```

**Change 4:** `src/cli.ts`
Identifier: the import of `./stages/spec-tools`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { applyDemoEdits, outlineDemo, scaffoldDemoMarkers } from './stages/spec-tools';
```
Replace with:
```ts
import {
  applyDemoEdits,
  editDemoScene,
  outlineDemo,
  removeDemoScene,
  scaffoldDemoMarkers,
  sceneChangeFromFlags,
} from './stages/spec-tools';
```

**Change 5:** `src/cli.ts`
Identifier: insert the `scene` command before the `doctor` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
program
  .command('doctor')
```
Replace with:
```ts
program
  .command('scene <demo> <id>')
  .description('change or remove one scene marker in the spec (narration, caption, spoken text, pauses, ai hint, id)')
  .option('--narration <text>', 'new narration (also the caption unless --caption is set)')
  .option('--silent', 'remove the narration (a silent scene)')
  .option('--caption <text>', 'on-screen text when it should differ from the narration')
  .option('--tts <text>', 'text sent to the speech engine')
  .option('--pad-ms <n>', 'pause after the narration ends, in ms')
  .option('--offset-ms <n>', 'delay before the narration starts, in ms')
  .option('--ai <text>', 'hint for the AI steps')
  .option('--clear <options>', 'remove these options, comma separated: caption, tts, padMs, offsetMs, ai')
  .option('--rename <id>', 'new scene id')
  .option('--remove', 'remove the marker (its statements join the scene before it)')
  .option('--dry-run', 'print the resulting spec and write nothing')
  .action(
    (
      demo: string,
      id: string,
      options: {
        narration?: string;
        silent?: boolean;
        caption?: string;
        tts?: string;
        padMs?: string;
        offsetMs?: string;
        ai?: string;
        clear?: string;
        rename?: string;
        remove?: boolean;
        dryRun?: boolean;
      },
    ) => {
      if (options.remove === true) {
        const result = removeDemoScene(demo, id, { dryRun: options.dryRun });
        setResult(result);
        console.log(options.dryRun ? result.text : `${demo}: removed the marker of scene ${id}`);
        return;
      }
      const change = sceneChangeFromFlags(options);
      const result = editDemoScene(demo, id, change, { dryRun: options.dryRun });
      setResult(result);
      console.log(options.dryRun ? result.text : `${demo}: ${result.statement}`);
    },
  );

program
  .command('doctor')
```

**Change 6:** `tests/scene-edit.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { removeScene, updateScene } from '../src/ast/scene-edit';
import { sceneChangeFromFlags } from '../src/stages/spec-tools';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await demo.scene('details', null, { ai: 'show the details', padMs: 800 });",
  "  await page.getByRole('link', { name: 'Details' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

function specFile(text: string = SPEC): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-scene-'));
  const file = path.join(dir, 'demo-a.spec.ts');
  fs.writeFileSync(file, text);
  return file;
}

const lineOf = (file: string, id: string): string | undefined =>
  fs.readFileSync(file, 'utf8').split('\n').find((l) => l.includes(`demo.scene('${id}'`));

describe('updateScene', () => {
  it('sets the narration and keeps the other options', () => {
    const file = specFile();
    updateScene(file, 'details', { narration: "Here's the detail view." });
    expect(lineOf(file, 'details')).toBe("  await demo.scene('details', 'Here\\'s the detail view.', { padMs: 800, ai: 'show the details' });");
  });

  it('adds and clears options, renames, and makes a scene silent', () => {
    const file = specFile();
    updateScene(file, 'intro', { caption: 'Open it', tts: 'Open the ap', offsetMs: 200 });
    expect(lineOf(file, 'intro')).toBe("  await demo.scene('intro', 'Open the app.', { caption: 'Open it', tts: 'Open the ap', offsetMs: 200 });");
    updateScene(file, 'intro', { id: 'start', narration: null, caption: null, tts: null, offsetMs: null });
    expect(lineOf(file, 'start')).toBe("  await demo.scene('start');");
    expect(lineOf(file, 'intro')).toBeUndefined();
  });

  it('leaves every other line untouched', () => {
    const file = specFile();
    updateScene(file, 'intro', { narration: 'Start here.' });
    const before = SPEC.split('\n');
    const after = fs.readFileSync(file, 'utf8').split('\n');
    expect(after.filter((l, i) => l !== before[i])).toEqual(["  await demo.scene('intro', 'Start here.');"]);
  });

  it('refuses unknown scenes, taken ids, empty text and dry runs write nothing', () => {
    const file = specFile();
    expect(() => updateScene(file, 'nope', { narration: 'x' })).toThrow(/scene "nope" not found/);
    expect(() => updateScene(file, 'intro', { id: 'details' })).toThrow(/already exists/);
    expect(() => updateScene(file, 'intro', { id: 'Bad_Id' })).toThrow(/kebab-case/);
    expect(() => updateScene(file, 'intro', { narration: '  ' })).toThrow(/narration is empty/);
    const result = updateScene(file, 'intro', { narration: 'Dry.' }, { dryRun: true });
    expect(result.text).toContain("demo.scene('intro', 'Dry.')");
    expect(fs.readFileSync(file, 'utf8')).toBe(SPEC);
  });

  it('refuses markers it cannot rewrite safely', () => {
    const file = specFile(SPEC.replace("{ ai: 'show the details', padMs: 800 }", "{ ai: { hint: 'x' } }"));
    expect(() => updateScene(file, 'details', { narration: 'x' })).toThrow(/option ai is not a plain string; edit it by hand/);
    const file2 = specFile(SPEC.replace("'Open the app.'", 'text'));
    expect(() => updateScene(file2, 'intro', { padMs: 100 })).toThrow(/narration is not a plain string; edit it by hand/);
  });
});

describe('removeScene', () => {
  it('removes the whole marker line and keeps the statements', () => {
    const file = specFile();
    removeScene(file, 'details');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toContain("demo.scene('details'");
    expect(text).toContain("  await page.getByRole('button', { name: 'Go' }).click();\n  await page.getByRole('link'");
  });
});

describe('sceneChangeFromFlags', () => {
  it('turns flags into a change', () => {
    expect(sceneChangeFromFlags({ narration: 'Hi.', padMs: '300', clear: 'caption, ai' })).toEqual({
      id: undefined,
      narration: 'Hi.',
      caption: null,
      tts: undefined,
      padMs: 300,
      offsetMs: undefined,
      ai: null,
    });
    expect(sceneChangeFromFlags({ silent: true }).narration).toBeNull();
  });

  it('refuses contradictions, bad numbers, unknown names and empty changes', () => {
    expect(() => sceneChangeFromFlags({ narration: 'x', silent: true })).toThrow(/only one of --narration and --silent/);
    expect(() => sceneChangeFromFlags({ padMs: '1.5' })).toThrow(/--pad-ms must be a whole number/);
    expect(() => sceneChangeFromFlags({ clear: 'voice' })).toThrow(/unknown option "voice"/);
    expect(() => sceneChangeFromFlags({ caption: 'x', clear: 'caption' })).toThrow(/do not also set it/);
    expect(() => sceneChangeFromFlags({})).toThrow(/nothing to change/);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/scene-edit.test.ts` ends with `Tests  8 passed (8)`. `node bin/pdg.js scene sample-site wrap-up --narration "Done." --dry-run | grep "wrap-up"` prints `  await demo.scene('wrap-up', 'Done.');` and `git status --short demos` prints nothing.

---

## Prompt 7: documentation

**Context:** Every document that shows a TypeScript config now shows JSON; the runbook and the spec tools document `pdg scene`, `pdg config-migrate` and `PDG_RESULT`.
**Target Files:** `README.md`, `docs/sync.md`, `docs/captions.md`, `docs/workflow.md`, `docs/kokoro-setup.md`, `docs/ai-quickstart.md`, `docs/acceptance-ai.md`, `docs/acceptance.md`, `docs/ai.md`, `docs/runbook.md`, `docs/render.md`, `docs/spec-tools.md`

**Change 1:** `README.md`
Identifier: the block that starts near line 19 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
node bin/pdg.js doctor
```
Then set `syncOffsetMs` in `pdg.config.ts` (`node bin/pdg.js calibrate --runs 5`) and check it with `node bin/pdg.js verify-sync`.

## Quick start
````
Replace with:
````markdown
node bin/pdg.js doctor
```
Then set `syncOffsetMs` in `pdg.config.json` (`node bin/pdg.js calibrate --runs 5`) and check it with `node bin/pdg.js verify-sync`.

## Quick start
````

**Change 2:** `docs/sync.md`
Identifier: the block that starts near line 12 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
```

It records a built-in animated page with one red flash, finds the flash in the video and prints the offset for each run plus a suggested median. Put the median into `pdg.config.ts`:

```ts
export default defineConfig({ syncOffsetMs: 70 });
```

````
Replace with:
````markdown
```

It records a built-in animated page with one red flash, finds the flash in the video and prints the offset for each run plus a suggested median. Put the median into `pdg.config.json`:

```json
{
  "$schema": "./pdg.config.schema.json",
  "syncOffsetMs": 70
}
```

````

**Change 3:** `docs/captions.md`
Identifier: the block that starts near line 9 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
- Cues shorter than `captions.minCueMs` are merged with a neighbour when the result still fits.
- All cue times include `syncOffsetMs`, so captions stay aligned with the audio that the audio stage places at the same offset.
- Styling (font, size, colours, margin) is applied when the video is rendered; see `captions` in `pdg.config.ts`.

Tuning in `pdg.config.ts`:

```ts
export default defineConfig({
  captions: { maxCharsPerLine: 38, maxLines: 2, minCueMs: 900 },
});
```
````
Replace with:
````markdown
- Cues shorter than `captions.minCueMs` are merged with a neighbour when the result still fits.
- All cue times include `syncOffsetMs`, so captions stay aligned with the audio that the audio stage places at the same offset.
- Styling (font, size, colours, margin) is applied when the video is rendered; see `captions` in `pdg.config.json`.

Tuning in `pdg.config.json`:

```json
{
  "captions": { "maxCharsPerLine": 38, "maxLines": 2, "minCueMs": 900 }
}
```
````

**Change 4:** `docs/workflow.md`
Identifier: the block that starts near line 16 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
- Force a stage range: `--from collect --to synthesize`, or `--force`.

Settings: `pdg.config.ts` (all demos) and `demos/my-demo/demo.config.ts` (this demo only; objects are merged, arrays and values are replaced). The log of every run is `.build/my-demo/pipeline.log`.
```
Replace with:
```markdown
- Force a stage range: `--from collect --to synthesize`, or `--force`.

Settings: `pdg.config.json` (all demos) and `demos/my-demo/demo.config.json` (this demo only; objects are merged, arrays and values are replaced). Both files point to `pdg.config.schema.json`, so editors such as VS Code complete and check the settings. The log of every run is `.build/my-demo/pipeline.log`.
```

**Change 5:** `docs/kokoro-setup.md`
Identifier: the block that starts near line 29 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
## Changing voice, speed or pronunciations

Edit `pdg.config.ts`:

```ts
import { defineConfig } from './src/schemas/index';

export default defineConfig({
  tts: { voice: 'af_heart', speed: 1 },
  pronunciations: { GSC: 'G S C' },
});
```

````
Replace with:
````markdown
## Changing voice, speed or pronunciations

Edit `pdg.config.json`:

```json
{
  "$schema": "./pdg.config.schema.json",
  "tts": { "voice": "af_heart", "speed": 1 },
  "pronunciations": { "GSC": "G S C" }
}
```

````

**Change 6:** `docs/ai-quickstart.md`
Identifier: the block that starts near line 13 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
## 1. Configure once

- **Models** (`pdg.config.ts`, or per demo in `demos/<demo>/demo.config.ts`): `ai.narration` is the model that writes the narration and, unless `ai.author.role` says `implementer`, operates the page. Any server with an OpenAI compatible `/v1/chat/completions` works (`baseURL`, `model`). `pdg config-show ai.narration --demo <demo>` prints what a command will really use; `pdg llm-check --role narration --demo <demo>` tests the server.
- **Thinking models:** switch thinking off for these tasks (`ai.narration.extra: { chat_template_kwargs: { enable_thinking: false } }` on llama.cpp servers). With thinking on, answers take minutes and the request may hit `timeoutMs`.
- **Describe the product** in the demo config: `ai: { title: '...', description: '...' }`. Without it the narration prompt says so and the writing is generic (`pdg narrate` prints a warning).
- **Style and length of the narration:** `ai.style` (`concise`, `caption`, `explainer`, `tutorial`, or your own under `ai.styles`), with its own `maxChars` if needed.

```
Replace with:
```markdown
## 1. Configure once

- **Models** (`pdg.config.json`, or per demo in `demos/<demo>/demo.config.json`): `ai.narration` is the model that writes the narration and, unless `ai.author.role` says `implementer`, operates the page. Any server with an OpenAI compatible `/v1/chat/completions` works (`baseURL`, `model`). `pdg config-show ai.narration --demo <demo>` prints what a command will really use; `pdg llm-check --role narration --demo <demo>` tests the server.
- **Thinking models:** switch thinking off for these tasks (`"ai": { "narration": { "extra": { "chat_template_kwargs": { "enable_thinking": false } } } }` on llama.cpp servers). With thinking on, answers take minutes and the request may hit `timeoutMs`.
- **Describe the product** in the demo config: `"ai": { "title": "...", "description": "..." }`. Without it the narration prompt says so and the writing is generic (`pdg narrate` prints a warning).
- **Style and length of the narration:** `ai.style` (`concise`, `caption`, `explainer`, `tutorial`, or your own under `ai.styles`), with its own `maxChars` if needed.

```

**Change 7:** `docs/acceptance-ai.md`
Identifier: the block that starts near line 11 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
5. `pdg run <name> --draft`, then `pdg run <name>`; watch the final video once with sound.

For demo B set the pace in `demos/<name>/demo.config.ts` (for example `slowMo`, `padMs`, `captions.fontSize`), as in Phase 1; write down every setting.

## Acceptance criteria
```
Replace with:
```markdown
5. `pdg run <name> --draft`, then `pdg run <name>`; watch the final video once with sound.

For demo B set the pace in `demos/<name>/demo.config.json` (for example `slowMo`, `padMs`, `captions.fontSize`), as in Phase 1; write down every setting.

## Acceptance criteria
```

**Change 8:** `docs/acceptance-ai.md`
Identifier: the block that starts near line 50 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| Manual baseline for the same demo (minutes: markers, narration, runs) | see `docs/acceptance.md` | see `docs/acceptance.md` |
| Total minutes of the AI path | (owner) | (owner) |
| Settings changed in `demo.config.ts` | `ai.title`, `ai.description` | (owner) |
| Problems found (and whether fixed) | the date goal ended on September 3 instead of 30 (the button `30` was cut from the element list; fixed: numbers in the goal count when the list is built); `Page Filters` and similar toggles are clicked again and again when the model is unsure (guard: an action done twice is refused) | (owner) |

```
Replace with:
```markdown
| Manual baseline for the same demo (minutes: markers, narration, runs) | see `docs/acceptance.md` | see `docs/acceptance.md` |
| Total minutes of the AI path | (owner) | (owner) |
| Settings changed in `demo.config.json` | `ai.title`, `ai.description` | (owner) |
| Problems found (and whether fixed) | the date goal ended on September 3 instead of 30 (the button `30` was cut from the element list; fixed: numbers in the goal count when the list is built); `Page Filters` and similar toggles are clicked again and again when the model is unsure (guard: an action done twice is refused) | (owner) |

```

**Change 9:** `docs/acceptance.md`
Identifier: the block that starts near line 18 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

Hints for demo B (tutorial)
- Use `demos/<name>/demo.config.ts` to set the pace, for example `defineConfig({ slowMo: 1500, padMs: 800, captions: { fontSize: 32 } })`. Different demo types must work through configuration only. Write down every setting you changed.
- Use `demo.wait(ms)` for deliberate pauses where the viewer needs time to read.

```
Replace with:
```markdown

Hints for demo B (tutorial)
- Use `demos/<name>/demo.config.json` to set the pace, for example `{ "slowMo": 1500, "padMs": 800, "captions": { "fontSize": 32 } }`. Different demo types must work through configuration only. Write down every setting you changed.
- Use `demo.wait(ms)` for deliberate pauses where the viewer needs time to read.

```

**Change 10:** `docs/acceptance.md`
Identifier: the block that starts near line 46 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| Time of a re-run after one sentence changed (seconds) |  |  |
| Stages that re-ran after that change |  |  |
| Settings changed in `demo.config.ts` |  |  |
| Problems found (and whether fixed) |  |  |

```
Replace with:
```markdown
| Time of a re-run after one sentence changed (seconds) |  |  |
| Stages that re-ran after that change |  |  |
| Settings changed in `demo.config.json` |  |  |
| Problems found (and whether fixed) |  |  |

```

**Change 11:** `docs/ai.md`
Identifier: the block that starts near line 5 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| Level | Where it lives |
|---|---|
| The product | `ai.title`, `ai.description`, `ai.context`, `ai.style` in `pdg.config.ts` |
| One demo | the same settings in `demos/<name>/demo.config.ts` |
| One scene | the `ai` option of `demo.scene(...)` in the spec (`hint`, `context`, `instructions`) |
| What is on screen | captured by `pdg observe`: screenshots and page text at every scene boundary |
```
Replace with:
```markdown
| Level | Where it lives |
|---|---|
| The product | `ai.title`, `ai.description`, `ai.context`, `ai.style` in `pdg.config.json` |
| One demo | the same settings in `demos/<name>/demo.config.json` |
| One scene | the `ai` option of `demo.scene(...)` in the spec (`hint`, `context`, `instructions`) |
| What is on screen | captured by `pdg observe`: screenshots and page text at every scene boundary |
```

**Change 12:** `docs/ai.md`
Identifier: the block that starts near line 80 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
## Tuning prompts and styles (no code changes)

Everything the model is told is a setting, in `pdg.config.ts` or in `demos/<name>/demo.config.ts`. `node bin/pdg.js config-docs --template` shows all of them with their defaults, ready to copy.

```ts
export default defineConfig({
  ai: {
    title: 'GSC Insight',
    description: 'A browser tool that analyses Google Search Console exports.',
    style: 'caption',                                   // a name from ai.styles, or the style text itself
    styles: {
      mine: { text: 'Calm, second person, two sentences.', maxChars: 260 },   // your own style (text or { text, minChars, maxChars })
    },
    level: 'text',                                      // evidence used by pdg narrate
    prompt: {
      system: ['You write ...', '- Style: {{style}}', '{{examplesNote}}', 'Answer with a JSON object: {"narration": "<text>"}]},
      examples: [],                                     // optional: { user: 'the scene message', narration: 'the answer' }
    },
  },
});
```

- `ai.prompt.system` placeholders: `{{style}}`, `{{minChars}}`, `{{maxChars}}`, `{{examplesNote}}`.
````
Replace with:
````markdown
## Tuning prompts and styles (no code changes)

Everything the model is told is a setting, in `pdg.config.json` or in `demos/<name>/demo.config.json`. `docs/config-reference.md` lists all of them with their defaults; `node bin/pdg.js config-show ai --demo <name>` prints the values a demo really uses.

```json
{
  "ai": {
    "title": "GSC Insight",
    "description": "A browser tool that analyses Google Search Console exports.",
    "style": "caption",
    "styles": {
      "mine": { "text": "Calm, second person, two sentences.", "maxChars": 260 }
    },
    "level": "text",
    "prompt": {
      "system": ["You write ...", "- Style: {{style}}", "{{examplesNote}}", "Answer with a JSON object: {\"narration\": \"<text>\"}"],
      "examples": []
    }
  }
}
```

- `style`: a name from `ai.styles`, or the style text itself.
- `styles`: your own styles, each a text or `{ "text", "minChars", "maxChars" }`.
- `level`: the evidence used by `pdg narrate`.
- `examples`: optional, each `{ "user": "the scene message", "narration": "the answer" }`.

- `ai.prompt.system` placeholders: `{{style}}`, `{{minChars}}`, `{{maxChars}}`, `{{examplesNote}}`.
````

**Change 13:** `docs/runbook.md`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| Try a TTS server, voice or sentence | `node bin/pdg.js tts-check --text "Your sentence."` (also `--voice`, `--model`, `--speed`); the clip is `.build/tts-check/check.wav` |
| Check the language model | `node bin/pdg.js llm-check [--role narration\|implementer]` (latency, tokens per second, JSON mode, thinking) |

## Files in `.build/<demo>/`
```
Replace with:
```markdown
| Try a TTS server, voice or sentence | `node bin/pdg.js tts-check --text "Your sentence."` (also `--voice`, `--model`, `--speed`); the clip is `.build/tts-check/check.wav` |
| Check the language model | `node bin/pdg.js llm-check [--role narration\|implementer]` (latency, tokens per second, JSON mode, thinking) |
| Change one scene marker | `node bin/pdg.js scene <demo> <id> --narration "..."` (see `docs/spec-tools.md`) |
| Convert old `.ts` config files | `node bin/pdg.js config-migrate` |

## Files in `.build/<demo>/`
```

**Change 14:** `docs/runbook.md`
Identifier: the block that starts near line 30 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
Everything in `.build/` can be deleted; `run` recreates it.

## Troubleshooting

| Symptom (message) | Cause | Fix |
|---|---|---|
| `... not found; run "pdg <stage> <demo>" first` | an earlier stage has not run | run that stage or `pdg run <demo>` |
| `TTS request ... failed` | Kokoro is not running | `docker start kokoro`, then `pdg doctor` |
```
Replace with:
````markdown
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
````

**Change 15:** `docs/runbook.md`
Identifier: the block that starts near line 43 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| test times out at 60 s during collect | long test | keep `test.setTimeout(120_000)` in the spec (record mode has no timeout) |
| voice slightly ahead of or behind the picture | `syncOffsetMs` is off for this machine | `pdg calibrate --runs 5`, set the value, `pdg verify-sync` |
| captions too small or too large | `captions.fontSize` (pixels at video size) | change it in `pdg.config.ts` or `demos/<name>/demo.config.ts`, `pdg run <demo>` (only captions and render re-run) |
| `record: the page viewport is 1920x1080 but the video size is 1280x800` | the spec sets its own viewport (`test.use({ viewport })`) | remove it; set `video.width` and `video.height` in the config instead |
| `record: the browser delivered 800x500 frames for a 1280x800 video` | the screencast frames were scaled down (a trace in record mode does this) | keep `trace: false` (the default) |
```
Replace with:
```markdown
| test times out at 60 s during collect | long test | keep `test.setTimeout(120_000)` in the spec (record mode has no timeout) |
| voice slightly ahead of or behind the picture | `syncOffsetMs` is off for this machine | `pdg calibrate --runs 5`, set the value, `pdg verify-sync` |
| captions too small or too large | `captions.fontSize` (pixels at video size) | change it in `pdg.config.json` or `demos/<name>/demo.config.json`, `pdg run <demo>` (only captions and render re-run) |
| `record: the page viewport is 1920x1080 but the video size is 1280x800` | the spec sets its own viewport (`test.use({ viewport })`) | remove it; set `video.width` and `video.height` in the config instead |
| `record: the browser delivered 800x500 frames for a 1280x800 video` | the screencast frames were scaled down (a trace in record mode does this) | keep `trace: false` (the default) |
```

**Change 16:** `docs/runbook.md`
Identifier: the block that starts near line 56 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
3. Voice and picture match; captions are readable and correct; no frozen frames at the start or end.
4. `pdg lint <demo>` has no unexplained warnings.
5. Commit the spec, `demo.config.ts` and config changes. Never commit `.build/`.
```
Replace with:
```markdown
3. Voice and picture match; captions are readable and correct; no frozen frames at the start or end.
4. `pdg lint <demo>` has no unexplained warnings.
5. Commit the spec, `demo.config.json` and config changes. Never commit `.build/`.
```

**Change 17:** `docs/render.md`
Identifier: the block that starts near line 16 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
- `audio` builds `narration.wav` (24 kHz mono): silence plus each clip at `narrationStartMs + syncOffsetMs`, sample-exact. If you re-synthesize after recording it stops and asks you to record again.
- `render` cuts the video at the end of the narration track (the recorded file has about 0.9 s of frozen frames at the end), burns `captions.srt`, adds the narration and encodes H.264 + AAC.
- Caption look: `captions.fontName`, `fontSize` (pixels at the video size), `primaryColour`, `outlineColour`, `borderStyle`, `marginV` in `pdg.config.ts`. Colours use the ASS format `&HAABBGGRR`.
- `node bin/pdg.js verify-sync` records a flash-and-beep demo with a synthetic tone and reports how far apart the flash (video) and the tone (audio) are. It should print PASS. If it does not, re-run `calibrate` and update `syncOffsetMs`.
```
Replace with:
```markdown
- `audio` builds `narration.wav` (24 kHz mono): silence plus each clip at `narrationStartMs + syncOffsetMs`, sample-exact. If you re-synthesize after recording it stops and asks you to record again.
- `render` cuts the video at the end of the narration track (the recorded file has about 0.9 s of frozen frames at the end), burns `captions.srt`, adds the narration and encodes H.264 + AAC.
- Caption look: `captions.fontName`, `fontSize` (pixels at the video size), `primaryColour`, `outlineColour`, `borderStyle`, `marginV` in `pdg.config.json`. Colours use the ASS format `&HAABBGGRR`.
- `node bin/pdg.js verify-sync` records a flash-and-beep demo with a synthetic tone and reports how far apart the flash (video) and the tone (audio) are. It should print PASS. If it does not, re-run `calibrate` and update `syncOffsetMs`.
```

**Change 18:** `docs/spec-tools.md`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
# Spec tools: outline, apply, scaffold

These commands work on `demos/<demo>/<demo>.spec.ts`. The spec must import the demo fixture and contain exactly one `test(...)` with a function body.
```
Replace with:
```markdown
# Spec tools: outline, apply, scaffold, scene

These commands work on `demos/<demo>/<demo>.spec.ts`. The spec must import the demo fixture and contain exactly one `test(...)` with a function body.
```

**Change 19:** `docs/spec-tools.md`
Identifier: the block that starts near line 45 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
Inserts silent markers `step-1`, `step-2`, ... before every 5th statement (existing markers reset the count). Fill in the narration afterwards by editing the marker lines.

## Recording and stitching: `pdg codegen` and `pdg stitch`

```
Replace with:
````markdown
Inserts silent markers `step-1`, `step-2`, ... before every 5th statement (existing markers reset the count). Fill in the narration afterwards by editing the marker lines.

## scene

```
node bin/pdg.js scene <demo> <id> --narration "New text."       # change the narration
node bin/pdg.js scene <demo> <id> --silent                       # no narration
node bin/pdg.js scene <demo> <id> --caption "Shown" --tts "Spoken" --pad-ms 600 --offset-ms 200 --ai "hint"
node bin/pdg.js scene <demo> <id> --clear caption,tts            # remove options (caption, tts, padMs, offsetMs, ai)
node bin/pdg.js scene <demo> <id> --rename new-id
node bin/pdg.js scene <demo> <id> --remove                       # delete the marker; its statements join the scene before it
```

Changes one `await demo.scene(...)` marker and nothing else; options that are not named keep their values. `--dry-run` prints the resulting spec. The marker is rewritten on one line. A marker whose narration or options are not plain values (a variable, an `ai` object with `hint`/`context`/`instructions`, a spread) is refused with `edit it by hand`.

## Recording and stitching: `pdg codegen` and `pdg stitch`

````

**Verify:** `grep -rn "defineConfig\|config-docs --template" README.md docs` prints nothing. `grep -rln "config\.ts" README.md docs` prints only `docs/runbook.md`. `npm run check` shows no failed test and ends with `Tests  599 passed (599)`.

---

## Review gate (human)

1. `node bin/pdg.js config-migrate` in your working copy converts your own `pdg.config.ts` and every `demo.config.ts` (the GSC demo too); check the JSON files and `node bin/pdg.js config-show ai --demo <demo>` against what you had.
2. Open `demos/<demo>/demo.config.json` in your editor: completion and hover descriptions come from `pdg.config.schema.json`.
3. Run one demo end to end as before (`pdg run <demo> --draft`): the video must not change.
4. Try `pdg scene` on a copy of a spec and read the `git diff`; note any marker it refuses that you would expect it to handle.
5. `scripts/fresh-clone-check.sh` prints `fresh clone check: OK`.
6. When this is accepted, UI-2 (the local server: `pdg ui`, one endpoint per authoring command, the job runner with live logs and cancel, file watching) is planned next.
