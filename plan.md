# prd-demo-gen — E7-fixes-2 (settings reference, spec reference, richer scaffolds)

**Problem:** the available settings and everything you can write in a spec (scene arguments such as caption and narration, pauses, iframes) were not documented in one place.
**Changes**
1. `src/config-docs.ts`: one description for every setting, from which three things are generated: a commented config template (every setting with its default value, ready to uncomment), a settings reference table, and a global-config template.
2. `pdg new` now writes a `demo.config.ts` with every setting commented out, and a spec skeleton that documents every `demo.*` call and the scene options in a header comment, with commented examples of each form.
3. `pdg config-docs` prints the settings reference (markdown); `--template` prints the commented config file (`--global` for `pdg.config.ts`).
4. `docs/config-reference.md` (generated) and `docs/spec-reference.md` (hand-written).
5. Drift guards in tests: a setting without a description, a description without a setting, an out-of-date `docs/config-reference.md`, or a spec reference that forgets a scene option all fail the test run.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest.

Prompts must be run in order.

---

## Prompt 1: src/config-docs.ts

**Context:** The single source of the settings documentation. `CONFIG_DOCS` maps every setting path (dot notation) to a one-line description; every leaf of the default config must have one and there must be no extra entries (a test enforces this). `tts.apiKey` has no default (it is optional), so it is added to the documentation tree as a raw example value. The template generator writes every setting as a commented line `//   key: default,  // description`; removing the leading `// ` of those lines gives valid code that resolves to the defaults.
**Target File:** `src/config-docs.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { resolveConfig } from './schemas/index';

export const CONFIG_DOCS: Record<string, string> = {
  'tts.baseURL': 'OpenAI-compatible TTS server; requests go to {baseURL}/audio/speech',
  'tts.model': 'model name sent to the TTS server',
  'tts.voice': 'voice name',
  'tts.format': 'audio format requested from the server (only wav is supported)',
  'tts.speed': 'speaking speed multiplier',
  'tts.extra': 'extra fields merged into every TTS request body',
  'tts.apiKey': 'sent as a Bearer token if your TTS server needs one',
  padMs: 'pause after the narration of a scene ends, in ms (per scene: { padMs })',
  slowMo: 'delay before each browser action while recording, in ms (collecting always runs at full speed)',
  trace: 'Playwright trace in record mode; keep false, a trace makes the video show gray margins',
  'video.width': 'video width and browser viewport width, in px',
  'video.height': 'video height and browser viewport height, in px',
  'video.fps': 'frames per second of the recording and of the final video',
  syncOffsetMs: 'how far the video lags the timeline, in ms; measure it with "pdg calibrate"',
  'captions.fontName': 'font of the burned-in captions',
  'captions.fontSize': 'caption font size in px at the video size',
  'captions.primaryColour': 'caption text colour, ASS format &HAABBGGRR',
  'captions.outlineColour': 'caption outline colour, ASS format &HAABBGGRR',
  'captions.borderStyle': '1 = outline with shadow, 3 = opaque box behind the text',
  'captions.marginV': 'distance of the captions from the bottom edge, in px',
  'captions.maxCharsPerLine': 'caption line width in characters',
  'captions.maxLines': 'maximum caption lines per cue',
  'captions.minCueMs': 'caption cues shorter than this are merged with a neighbour, in ms',
  'audio.loudnessLUFS': 'target loudness of every narration clip',
  'audio.trimSilence': 'trim silence at the start and end of every narration clip',
  'lint.msPerChar': 'estimated speaking time per character, used by lint',
  'lint.maxNarrationMs': 'lint warns when the estimated narration of a scene is longer than this, in ms',
  'lint.maxTailMs': 'lint warns when actions continue this long after the narration ended, in ms',
  'lint.maxSilentSceneMs': 'lint warns about silent scenes longer than this, in ms',
  pronunciations: "words to respell before speaking, for example { GSC: 'G S C' }",
};

class Raw {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

const EXTRA_SETTINGS: { path: string; example: string }[] = [{ path: 'tts.apiKey', example: "'your-api-key'" }];

type Tree = { [key: string]: unknown };

function isPlainObject(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Raw);
}

function docTree(): Tree {
  const tree = JSON.parse(JSON.stringify(resolveConfig({}))) as Tree;
  for (const extra of EXTRA_SETTINGS) {
    const parts = extra.path.split('.');
    let node = tree;
    for (const part of parts.slice(0, -1)) node = node[part] as Tree;
    node[parts[parts.length - 1]] = new Raw(extra.example);
  }
  return tree;
}

function literal(value: unknown): string {
  if (value instanceof Raw) return value.text;
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (isPlainObject(value)) return '{}';
  return String(value);
}

function docFor(path: string): string {
  const doc = CONFIG_DOCS[path];
  if (doc === undefined) throw new Error(`config-docs: no description for setting "${path}"`);
  return doc;
}

function leaves(tree: Tree, prefix: string = ''): { path: string; value: unknown }[] {
  const out: { path: string; value: unknown }[] = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) out.push(...leaves(value, path));
    else out.push({ path, value });
  }
  return out;
}

export function configLeafPaths(): string[] {
  return leaves(docTree()).map((l) => l.path);
}

function renderBlock(tree: Tree, prefix: string, depth: number, lines: string[]): void {
  const indent = '  '.repeat(depth);
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) {
      lines.push(`${indent}${key}: {`);
      renderBlock(value, path, depth + 1, lines);
      lines.push(`${indent}},`);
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

export function renderConfigReference(): string {
  const rows = leaves(docTree()).map(
    (l) =>
      `| \`${l.path}\` | ${l.value instanceof Raw ? '(none)' : `\`${literal(l.value)}\``} | ${docFor(l.path)} |`,
  );
  return [
    '# Configuration reference',
    '',
    'Generated by `node bin/pdg.js config-docs`; do not edit by hand.',
    'Set values in `pdg.config.ts` (all demos) or `demos/<name>/demo.config.ts` (one demo; objects are merged, other values replace).',
    'A commented template with every setting: `node bin/pdg.js config-docs --template`.',
    '',
    '| Setting | Default | Description |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/config-docs.test.ts

**Context:** Drift guards and golden checks for the generator. The "uncommented template" test strips the leading `// ` from the commented lines inside `defineConfig({ ... })`, evaluates the object and checks that it resolves to the default config (plus the example `apiKey`).
**Target File:** `tests/config-docs.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import {
  CONFIG_DOCS,
  configLeafPaths,
  renderConfigReference,
  renderConfigTemplate,
} from '../src/config-docs';
import { resolveConfig } from '../src/schemas/index';

describe('settings documentation', () => {
  it('has exactly one single-line description per setting (no missing, no stale)', () => {
    expect(Object.keys(CONFIG_DOCS).sort()).toEqual(configLeafPaths().sort());
    for (const doc of Object.values(CONFIG_DOCS)) expect(doc).not.toContain('\n');
  });

  it('the template, once uncommented, resolves to the default config', () => {
    const text = renderConfigTemplate('demo');
    const start = text.indexOf('defineConfig({\n') + 'defineConfig({\n'.length;
    const end = text.lastIndexOf('\n});');
    const body = text
      .slice(start, end)
      .split('\n')
      .map((line) => line.replace(/^(\s*)\/\/ ?/, '$1'))
      .join('\n');
    const object = new Function(`return ({\n${body}\n});`)();
    const defaults = resolveConfig({});
    expect(resolveConfig(object)).toEqual({ ...defaults, tts: { ...defaults.tts, apiKey: 'your-api-key' } });
  });

  it('the global template imports from the repository root', () => {
    expect(renderConfigTemplate('global')).toContain("import { defineConfig } from './src/schemas/index';");
    expect(renderConfigTemplate('demo')).toContain("import { defineConfig } from '../../src/schemas/index';");
  });

  it('the reference table lists defaults and descriptions', () => {
    const text = renderConfigReference();
    expect(text).toContain('| `video.fps` | `30` | frames per second of the recording and of the final video |');
    expect(text).toContain('| `tts.apiKey` | (none) |');
    expect(text).toContain('| `pronunciations` | `{}` |');
  });
});
```

**Verify:** `npx vitest run tests/config-docs.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 3: src/scaffold.ts

**Context:** `pdg new` now writes (1) a spec skeleton whose header comment documents `demo.scene(id, narration?, options?)` with all four options (`caption`, `tts`, `padMs`, `offsetMs`), `demo.wait`, `demo.end`, the rules, and commented example forms (silent scene, caption override, pronunciation, pacing, pause, iframe frame constant, `test.setTimeout`), and (2) a `demo.config.ts` generated from the settings documentation (every setting commented out with its default).
**Target File:** `src/scaffold.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigTemplate } from './config-docs';
import { assertDemoName } from './project';

export function specTemplate(name: string, url: string): string {
  return [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    '// DEMO SPEC. The narration, the captions and the pacing live in this file.',
    '//',
    '// demo.scene(id, narration?, options?)   starts a scene; it lasts until the next demo.scene() or demo.end()',
    '//   id         kebab-case, unique in this file (used for the audio file names)',
    '//   narration  the spoken text. Omit it (or pass null) for a silent scene.',
    '//              It is also the on-screen caption unless options.caption is set.',
    '//   options    all optional:',
    '//     caption   on-screen text when it should differ from the narration',
    '//     tts       text sent to the speech engine when the pronunciation differs',
    "//               (for example { tts: 'Open G S C.' } for the narration 'Open GSC.')",
    '//     padMs     pause after the narration ends (default: padMs from the config)',
    '//     offsetMs  delay before the narration starts, inside the scene',
    '// demo.wait(ms)   deliberate pause while recording',
    '// demo.end()      ends the last scene (optional)',
    '//',
    '// Rules: paste codegen statements between the markers and do not edit them;',
    '// one test per file; narration.json is generated from this file, never edit it.',
    '// More: docs/spec-reference.md',
    '',
    `test('${name}', async ({ page, demo }) => {`,
    '  // test.setTimeout(120_000);   // long tests: keep this line (recording has no timeout)',
    '',
    `  await page.goto(${JSON.stringify(url)});`,
    "  await demo.scene('intro', 'TODO: say what this demo shows.');",
    '  // ...codegen lines for the first part...',
    '',
    "  await demo.scene('step-one', 'TODO: describe the first step.');",
    '  // ...codegen lines for the first step...',
    '',
    '  // More scene forms (uncomment to use):',
    "  // await demo.scene('silent-step');                                              // no narration",
    "  // await demo.scene('with-caption', 'Spoken text.', { caption: 'Shown text' });",
    "  // await demo.scene('pronunciation', 'Open GSC.', { tts: 'Open G S C.' });",
    "  // await demo.scene('slow-step', 'Take your time.', { padMs: 1000, offsetMs: 500 });",
    '  // await demo.wait(1000);                                                          // pause',
    '',
    '  // Iframes: define the frame once and use it for every statement inside it:',
    `  // const app = page.frameLocator('iframe[title="My App"]');`,
    "  // await app.getByRole('button', { name: 'Save' }).click();",
    '',
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
}

export function scaffoldDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  if (fs.existsSync(dir)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  fs.writeFileSync(spec, specTemplate(name, url));
  fs.writeFileSync(config, renderConfigTemplate('demo'));
  return [spec, config];
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (this will report an error in `tests/scaffold.test.ts` about the removed `DEMO_CONFIG_TEMPLATE`; Prompt 4 fixes it).

---

## Prompt 4: tests/scaffold.test.ts

**Context:** Replaces the scaffold tests (the constant `DEMO_CONFIG_TEMPLATE` no longer exists; the config file now comes from `renderConfigTemplate`). Adds a test that the spec template documents every scene option and call.
**Target File:** `tests/scaffold.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { renderConfigTemplate } from '../src/config-docs';
import { scaffoldDemo, specTemplate } from '../src/scaffold';

describe('specTemplate', () => {
  it('has the fixture import, the goto, the markers and the end call', () => {
    const text = specTemplate('my-demo', 'http://localhost:3000/');
    expect(text).toContain("import { test, expect } from '../../src/demo-fixture';");
    expect(text).toContain("test('my-demo', async ({ page, demo }) => {");
    expect(text).toContain('await page.goto("http://localhost:3000/");');
    expect(text).toContain("await demo.scene('intro'");
    expect(text).toContain('await demo.end();');
  });

  it('documents every scene option, the other demo calls, iframes and the timeout', () => {
    const text = specTemplate('my-demo', 'http://localhost:3000/');
    for (const word of ['narration', 'caption', 'tts', 'padMs', 'offsetMs', 'demo.wait', 'demo.end', 'frameLocator', 'setTimeout']) {
      expect(text).toContain(word);
    }
  });
});

describe('scaffoldDemo', () => {
  it('creates the spec and a demo config with every setting commented out', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    const [spec, config] = scaffoldDemo('my-demo', 'http://localhost:3000/', root);
    expect(spec).toBe(path.join(root, 'demos', 'my-demo', 'my-demo.spec.ts'));
    expect(fs.existsSync(spec)).toBe(true);
    expect(fs.readFileSync(config, 'utf8')).toBe(renderConfigTemplate('demo'));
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

**Verify:** `npx vitest run tests/scaffold.test.ts` → `5 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 5: src/cli.ts

**Context:** Add the `config-docs` command. Two edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { loadConfig } from './config-loader';`
Instruction: add this line directly after it.
```ts
import { renderConfigReference, renderConfigTemplate } from './config-docs';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('config-docs')
  .description('print the settings reference (markdown), or a commented config file with --template')
  .option('--template', 'print a commented config file with every setting and its default')
  .option('--global', 'with --template: for pdg.config.ts instead of a demo config')
  .action((options: { template?: boolean; global?: boolean }) => {
    process.stdout.write(
      options.template ? renderConfigTemplate(options.global ? 'global' : 'demo') : renderConfigReference(),
    );
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js config-docs --template | head -20
```
Expected: `tsc` no output; the template starts with `import { defineConfig } from '../../src/schemas/index';`, three comment lines, `export default defineConfig({`, then commented lines like `  // tts: {` and `  //   baseURL: 'http://localhost:8880/v1',  // OpenAI-compatible TTS server; ...`.

---

## Prompt 6: docs/config-reference.md

**Context:** Generated file. Do not type it by hand.
**Target File:** `docs/config-reference.md` (generated)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
node bin/pdg.js config-docs > docs/config-reference.md
```

**Verify:** `head -12 docs/config-reference.md` shows the heading `# Configuration reference`, the explanation lines, and the table header followed by rows starting `| \`tts.baseURL\` |`.

---

## Prompt 7: docs/spec-reference.md

**Context:** Hand-written reference of everything that can appear in a demo spec. Documentation only.
**Target File:** `docs/spec-reference.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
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
| `options.padMs` | Pause after the narration ends (default: `padMs` from the config). |
| `options.offsetMs` | Delay before the narration starts, inside the scene (default 0). |

Forms:

```ts
await demo.scene('silent-step');                                          // no narration
await demo.scene('plain', 'Spoken and shown.');
await demo.scene('caption', 'Spoken text.', { caption: 'Shown text' });
await demo.scene('say', 'Open GSC.', { tts: 'Open G S C.' });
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
- Without the pipeline (`npx playwright test`) the markers do nothing: the spec is still a normal Playwright test.

Settings: `docs/config-reference.md`. Workflow: `docs/workflow.md`. Turning a codegen test into a demo: `docs/writing-demos.md`.
````

**Verify:** none.

---

## Prompt 8: tests/docs-drift.test.ts

**Context:** Fails the test run when the generated settings reference is out of date or the spec reference forgets a scene option or a call.
**Target File:** `tests/docs-drift.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigReference } from '../src/config-docs';

const doc = (name: string): string => fs.readFileSync(path.join(process.cwd(), 'docs', name), 'utf8');

describe('documentation drift guards', () => {
  it('docs/config-reference.md matches the settings in the code', () => {
    expect(doc('config-reference.md'), 'regenerate with: node bin/pdg.js config-docs > docs/config-reference.md').toBe(
      renderConfigReference(),
    );
  });

  it('docs/spec-reference.md covers every scene option and demo call', () => {
    const text = doc('spec-reference.md');
    for (const word of ['demo.scene', 'demo.wait', 'demo.end', 'caption', 'tts', 'padMs', 'offsetMs', 'narration.json']) {
      expect(text, `docs/spec-reference.md must mention ${word}`).toContain(word);
    }
  });
});
```

**Verify:** `npx vitest run tests/docs-drift.test.ts` → `2 passed`.

---

## Prompt 9: README.md

**Context:** Link the two new references. One edit.
**Target File:** `README.md` (edit)

**Change 1:**
Identifier: the line ``- `docs/workflow.md`: day-to-day workflow``
Instruction: add these two lines directly after it.
```
- `docs/spec-reference.md`: everything you can write in a demo spec (scenes, narration, captions, pauses)
- `docs/config-reference.md`: every setting with its default (generated by `node bin/pdg.js config-docs`)
```

**Verify:** `grep -n "reference" README.md` shows the two new lines.

---

## Review gate (human)

Run:
```
npm run check
node bin/pdg.js new scratch-demo --url http://localhost:3000/
cat demos/scratch-demo/scratch-demo.spec.ts
cat demos/scratch-demo/demo.config.ts
rm -r demos/scratch-demo
```
Check:
1. `npm run check`: all tests pass. If you did not apply any E8 prompts, the totals are 41 test files and 236 tests (229 from E7-fixes-1, plus 4 + 2 + 1).
2. The scaffolded spec starts with the documented header (scene arguments, options, `demo.wait`, `demo.end`, rules) and ends with the commented example forms and the iframe example.
3. The scaffolded `demo.config.ts` lists every setting commented out with its default and a description; copy one block, uncomment it, change a value and confirm `pdg run <demo>` picks it up (for example `slowMo`).
4. `node bin/pdg.js config-docs --template --global` prints the version for `pdg.config.ts`.
5. Read `docs/spec-reference.md` once and tell me what is missing or unclear: you forgot about captions and narration earlier, so you are the best test of whether it is complete.
