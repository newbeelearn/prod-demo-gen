# prd-demo-gen — AI-6 (recording with `pdg codegen` and automatic stitching with `pdg stitch`)

**Scope:** two things that are manual today.
1. **`pdg codegen <demo>`** starts Playwright's own `codegen` with the settings of the demo (viewport from `video.width` and `video.height`, `--target=playwright-test`, output `.build/<demo>/codegen.ts`, start URL from `--url` or from the spec's `page.goto`), optionally with a stored login (`--load-storage`, `--save-storage`) and extra Playwright arguments (`--arg`). When you close the browser, the recording is stitched into the spec. If the demo does not exist yet, `--url` creates a **bare** one (import, `page.goto(url)`, `demo.end()`, no placeholder scenes).
2. **`pdg stitch <demo> [file]`** copies the statements of any Playwright codegen file (default `.build/<demo>/codegen.ts`) into the spec. It also works on a file you recorded yourself with `npx playwright codegen`.

**Your current way keeps working:** running `npx playwright codegen` and pasting by hand needs no change. `pdg codegen --no-stitch` is the skip: it records and leaves the file in `.build/<demo>/codegen.ts` for a manual merge.

**Stitching rules** (TypeScript parser; the text of the statements is copied exactly, only the indentation is adjusted; nothing else in the spec changes; the old spec is saved to `.build/<demo>/spec.before-stitch.ts` first)
- The import and the `test(...)` wrapper of the recorded file are dropped. A recorded first `await page.goto(...)` is left out when the spec already opens a page.
- **Where the statements go**, by flag or by asking:
  - `--append`: before `await demo.end()` (or at the end of the test).
  - `--after <scene>`: at the end of that scene (before the next marker).
  - `--replace <scene>`: replaces the statements of that scene (between its marker and the next marker or `demo.end()`); the marker stays.
- **No flag:** if the spec has no real statements yet (only `page.goto`, scene markers, `demo.wait` and `demo.end`), the statements are appended. If it has statements, the terminal asks (a numbered list: append, after each scene, replace each scene, or `q` to cancel). Without a terminal (a script, CI) it stops with a message that names the three flags.
- `--dry-run` prints the resulting spec and writes nothing.

**Limits you should know:** `codegen` opens a fresh browser at the start URL, so re-recording a scene that is deep in the flow means clicking through the earlier steps again (use `--load-storage` for a logged-in start, or record the part you need and use `pdg stitch --after/--replace`). Statements that contain comments or share a line with other code cannot be replaced safely; the tool says so and changes nothing.

**The AI path then is:** `pdg codegen <demo> --url <url>` → `pdg propose <demo> --apply` → `pdg narrate <demo>` → `pdg run <demo>`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, `@babel/parser` is already installed.

Prompts must be run in order.

---

## Prompt 1: src/ast/recorded.ts

**Context:** Reads a Playwright codegen file. `recordedStatements(source, label)` returns the statements of the single `test(...)` body as arrays of lines (the first line starts at column 0; continuation lines keep their indentation relative to the statement). `isGotoStatement(lines)` tells whether a statement is `await page.goto(...)`.
**Target File:** `src/ast/recorded.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { parse } from '@babel/parser';
import type { AstNode } from './source';

export function recordedStatements(source: string, label: string): string[][] {
  let ast: AstNode;
  try {
    ast = parse(source, { sourceType: 'module', plugins: ['typescript'] }) as unknown as AstNode;
  } catch (e) {
    throw new Error(`${label}: cannot parse (${(e as Error).message})`);
  }
  const tests = (ast.program as AstNode).body.filter(
    (s: AstNode) =>
      s.type === 'ExpressionStatement' &&
      s.expression.type === 'CallExpression' &&
      s.expression.callee.type === 'Identifier' &&
      s.expression.callee.name === 'test',
  );
  if (tests.length === 0) throw new Error(`${label}: no test(...) call found`);
  if (tests.length > 1) throw new Error(`${label}: expected exactly one test(), found ${tests.length}`);

  const callback = [...(tests[0].expression as AstNode).arguments]
    .reverse()
    .find((a: AstNode) => a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') as
    | AstNode
    | undefined;
  if (callback === undefined || callback.body.type !== 'BlockStatement') {
    throw new Error(`${label}: the test needs a function with a block body ({ ... })`);
  }

  return callback.body.body.map((statement: AstNode): string[] => {
    const lineStart = source.lastIndexOf('\n', statement.start - 1) + 1;
    const base = source.slice(lineStart, statement.start);
    const lines = source.slice(statement.start, statement.end).split(/\r?\n/);
    return lines.map((line, i) => (i > 0 && base.trim() === '' && line.startsWith(base) ? line.slice(base.length) : line));
  });
}

export function isGotoStatement(lines: string[]): boolean {
  return lines.length > 0 && lines[0].startsWith('await page.goto(');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/ast-recorded.test.ts

**Context:** Tests for reading a codegen file.
**Target File:** `tests/ast-recorded.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { isGotoStatement, recordedStatements } from '../src/ast/recorded';

const RECORDED = [
  "import { test, expect } from '@playwright/test';",
  '',
  "test('test', async ({ page }) => {",
  "  await page.goto('http://x/');",
  '  await page',
  "    .getByRole('button', { name: 'Go' })",
  '    .click();',
  "  const popupPromise = page.waitForEvent('popup');",
  '});',
  '',
].join('\n');

describe('recordedStatements', () => {
  it('returns the statements of the test body as lines, keeping the relative indentation', () => {
    expect(recordedStatements(RECORDED, 'r.ts')).toEqual([
      ["await page.goto('http://x/');"],
      ['await page', "  .getByRole('button', { name: 'Go' })", '  .click();'],
      ["const popupPromise = page.waitForEvent('popup');"],
    ]);
  });

  it('explains a file without exactly one test', () => {
    expect(() => recordedStatements('const a = 1;', 'r.ts')).toThrow('r.ts: no test(...) call found');
    expect(() =>
      recordedStatements("test('a', async ({ page }) => {});\ntest('b', async ({ page }) => {});", 'r.ts'),
    ).toThrow('r.ts: expected exactly one test(), found 2');
  });

  it('recognises the page opening', () => {
    expect(isGotoStatement(["await page.goto('http://x/');"])).toBe(true);
    expect(isGotoStatement(["await page.getByRole('button').click();"])).toBe(false);
    expect(isGotoStatement([])).toBe(false);
  });
});
```

**Verify:** `npx vitest run tests/ast-recorded.test.ts` → `3 passed`.

---

## Prompt 3: src/ast/stitch.ts

**Context:** The stitching itself, on text. `stitchSource(source, recorded, mode, label)` returns `{ text, inserted, removed, droppedGoto }`. It drops a recorded `page.goto` when the spec has an `open` statement; `append` inserts before the trailing `await demo.end()` statements (or at the end of the test); `after` inserts at the end of a scene (before the next marker or `demo.end()`); `replace` removes the statements of a scene (including own-line comments directly above the first one) and puts the new ones in their place, and refuses when the last statement shares its line with other code. `stitchChoices` lists the possible places for the terminal question; `realStatementCount` counts statements that are not `page.goto`, `demo.wait`, `demo.end` or markers; `describeMode` words a mode for messages.
**Target File:** `src/ast/stitch.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { applyInsertions, insertionPoint } from './insert';
import { outlineSource, type OutlineItem } from './outline';
import { isGotoStatement } from './recorded';
import { parseSpec } from './source';

export type StitchMode = { kind: 'append' } | { kind: 'after'; scene: string } | { kind: 'replace'; scene: string };

export interface StitchChoice {
  label: string;
  mode: StitchMode;
}

export interface StitchResult {
  text: string;
  inserted: number;
  removed: number;
  droppedGoto: boolean;
}

const isEnd = (item: OutlineItem): boolean => item.kind === 'statement' && /^await demo\.end\(/.test(item.text);
const isWait = (item: OutlineItem): boolean => item.kind === 'statement' && /^await demo\.wait\(/.test(item.text);
const isOpen = (item: OutlineItem): boolean => item.kind === 'statement' && item.summary.startsWith('open ');

export function realStatementCount(items: OutlineItem[]): number {
  return items.filter((item) => item.kind === 'statement' && !isEnd(item) && !isWait(item) && !isOpen(item)).length;
}

export function stitchChoices(items: OutlineItem[]): StitchChoice[] {
  const choices: StitchChoice[] = [{ label: 'append before demo.end()', mode: { kind: 'append' } }];
  for (const item of items) {
    if (item.markerId === null) continue;
    choices.push({ label: `after the scene "${item.markerId}"`, mode: { kind: 'after', scene: item.markerId } });
    choices.push({
      label: `replace the statements of the scene "${item.markerId}"`,
      mode: { kind: 'replace', scene: item.markerId },
    });
  }
  return choices;
}

export function describeMode(mode: StitchMode): string {
  if (mode.kind === 'append') return 'before demo.end()';
  if (mode.kind === 'after') return `after the scene "${mode.scene}"`;
  return `replacing the statements of scene "${mode.scene}"`;
}

function endOfScene(items: OutlineItem[], markerIndex: number): number {
  for (let i = markerIndex + 1; i < items.length; i++) {
    if (items[i].kind === 'marker' || isEnd(items[i])) return i;
  }
  return items.length;
}

export function stitchSource(source: string, recorded: string[][], mode: StitchMode, label: string): StitchResult {
  const spec = parseSpec(source, label);
  const items = outlineSource(source, label).items;

  let statements = recorded;
  let droppedGoto = false;
  if (items.some(isOpen) && statements.length > 0 && isGotoStatement(statements[0])) {
    statements = statements.slice(1);
    droppedGoto = true;
  }
  if (statements.length === 0) {
    throw new Error('nothing to insert: the recorded file has no statements besides the page opening');
  }
  const lines = statements.flat();
  const inserted = statements.length;

  if (mode.kind === 'append') {
    let index = items.length;
    while (index > 0 && isEnd(items[index - 1])) index--;
    return { text: applyInsertions(spec, new Map([[index, lines]])), inserted, removed: 0, droppedGoto };
  }

  const markerIndex = items.findIndex((item) => item.markerId === mode.scene);
  if (markerIndex < 0) {
    const ids = items.map((item) => item.markerId).filter((id): id is string => id !== null);
    throw new Error(`scene "${mode.scene}" not found (scenes: ${ids.join(', ') || 'none'})`);
  }
  const boundary = endOfScene(items, markerIndex);
  const from = markerIndex + 1;

  if (mode.kind === 'after' || boundary === from) {
    return { text: applyInsertions(spec, new Map([[boundary, lines]])), inserted, removed: 0, droppedGoto };
  }

  const first = insertionPoint(spec, from);
  const last = spec.statements[boundary - 1];
  let lineEnd = source.indexOf('\n', last.end);
  lineEnd = lineEnd === -1 ? source.length : lineEnd + 1;
  const rest = source.slice(last.end, lineEnd).trim();
  if (rest !== '' && !rest.startsWith('//')) {
    throw new Error(`cannot replace: the last statement of scene "${mode.scene}" shares its line with other code`);
  }
  const text =
    source.slice(0, first.offset) + lines.map((line) => first.indent + line + spec.eol).join('') + source.slice(lineEnd);
  return { text, inserted, removed: boundary - from, droppedGoto };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: tests/ast-stitch.test.ts

**Context:** Tests for all modes and the error cases.
**Target File:** `tests/ast-stitch.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { outlineSource } from '../src/ast/outline';
import { realStatementCount, stitchChoices, stitchSource } from '../src/ast/stitch';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  "  await demo.scene('one', 'First.');",
  "  await page.getByRole('button', { name: 'A' }).click();",
  "  await demo.scene('two', 'Second.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  "  await page.getByRole('button', { name: 'C' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const ADJACENT = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  "  await demo.scene('a', 'A.');",
  "  await demo.scene('b', 'B.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const NO_GOTO = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const FILL = "await page.getByRole('textbox', { name: 'Q' }).fill('tool');";
const PRESS = "await page.getByRole('textbox', { name: 'Q' }).press('Enter');";
const RECORDED = [["await page.goto('http://x/');"], [FILL], [PRESS]];

describe('stitchSource', () => {
  it('append: before demo.end(), the recorded page.goto is left out', () => {
    const result = stitchSource(SPEC, RECORDED, { kind: 'append' }, 't.ts');
    expect(result).toMatchObject({ inserted: 2, removed: 0, droppedGoto: true });
    const lines = result.text.split('\n');
    const end = lines.indexOf('  await demo.end();');
    expect(lines.slice(end - 3, end)).toEqual([
      "  await page.getByRole('button', { name: 'C' }).click();",
      `  ${FILL}`,
      `  ${PRESS}`,
    ]);
  });

  it('after: at the end of the named scene', () => {
    const lines = stitchSource(SPEC, RECORDED, { kind: 'after', scene: 'one' }, 't.ts').text.split('\n');
    const two = lines.indexOf("  await demo.scene('two', 'Second.');");
    expect(lines.slice(two - 3, two)).toEqual([
      "  await page.getByRole('button', { name: 'A' }).click();",
      `  ${FILL}`,
      `  ${PRESS}`,
    ]);
  });

  it('replace: the statements of the scene are replaced, the marker and the rest stay', () => {
    const result = stitchSource(SPEC, RECORDED, { kind: 'replace', scene: 'two' }, 't.ts');
    expect(result).toMatchObject({ inserted: 2, removed: 2 });
    expect(result.text.split('\n').slice(6, 10)).toEqual([
      "  await demo.scene('two', 'Second.');",
      `  ${FILL}`,
      `  ${PRESS}`,
      '  await demo.end();',
    ]);
    expect(result.text).not.toContain("name: 'B'");
    expect(result.text).toContain("name: 'A'");
  });

  it('replace on a scene without statements only inserts', () => {
    const result = stitchSource(ADJACENT, RECORDED, { kind: 'replace', scene: 'a' }, 't.ts');
    expect(result.removed).toBe(0);
    expect(result.text.split('\n').slice(4, 8)).toEqual([
      "  await demo.scene('a', 'A.');",
      `  ${FILL}`,
      `  ${PRESS}`,
      "  await demo.scene('b', 'B.');",
    ]);
  });

  it('keeps the recorded page.goto when the spec does not open a page', () => {
    const result = stitchSource(NO_GOTO, RECORDED, { kind: 'append' }, 't.ts');
    expect(result.droppedGoto).toBe(false);
    expect(result.inserted).toBe(3);
    expect(result.text).toContain("  await page.goto('http://x/');");
  });

  it('explains an unknown scene and a recording without statements', () => {
    expect(() => stitchSource(SPEC, RECORDED, { kind: 'after', scene: 'nope' }, 't.ts')).toThrow(
      'scene "nope" not found (scenes: one, two)',
    );
    expect(() => stitchSource(SPEC, [["await page.goto('http://x/');"]], { kind: 'append' }, 't.ts')).toThrow(
      /nothing to insert/,
    );
  });

  it('indents the continuation lines of a multi-line statement relative to the first line', () => {
    const multi = [['await page', "  .getByRole('button')", '  .click();']];
    const lines = stitchSource(SPEC, multi, { kind: 'append' }, 't.ts').text.split('\n');
    const end = lines.indexOf('  await demo.end();');
    expect(lines.slice(end - 3, end)).toEqual(['  await page', "    .getByRole('button')", '    .click();']);
  });
});

describe('choices and counting', () => {
  it('lists the places and counts the real statements', () => {
    const items = outlineSource(SPEC, 't.ts').items;
    expect(realStatementCount(items)).toBe(3);
    expect(realStatementCount(outlineSource(NO_GOTO, 't.ts').items)).toBe(0);
    expect(stitchChoices(items).map((c) => c.label)).toEqual([
      'append before demo.end()',
      'after the scene "one"',
      'replace the statements of the scene "one"',
      'after the scene "two"',
      'replace the statements of the scene "two"',
    ]);
  });
});
```

**Verify:** `npx vitest run tests/ast-stitch.test.ts` → `8 passed`. If a test fails because of a blank line or an indentation difference around the inserted lines, STOP and paste the full output.

---

## Prompt 5: src/scaffold.ts

**Context:** A bare demo for recording: import, `page.goto(url)`, `demo.end()`, a two-line comment, no placeholder scenes. `bareSpecTemplate` is the text; `scaffoldBareDemo` creates `demos/<name>/<name>.spec.ts` and `demo.config.ts` like `scaffoldDemo` (same name check, same "already exists" error). One edit.
**Target File:** `src/scaffold.ts` (edit)

**Change 1:**
Identifier: end of file
Instruction: add this block at the very end of the file (leave a blank line before it).
```ts
export function bareSpecTemplate(name: string, url: string): string {
  return [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    '// DEMO SPEC (bare). Record it with: pdg codegen <name>    then split it into scenes: pdg propose <name> --apply',
    '// Scene markers: demo.scene(id, narration?, options?). More: docs/spec-reference.md',
    '',
    `test('${name}', async ({ page, demo }) => {`,
    `  await page.goto(${JSON.stringify(url)});`,
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
}

export function scaffoldBareDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  if (fs.existsSync(dir)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  fs.writeFileSync(spec, bareSpecTemplate(name, url));
  fs.writeFileSync(config, renderConfigTemplate('demo'));
  return [spec, config];
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/scaffold-bare.test.ts

**Context:** Tests for the bare demo.
**Target File:** `tests/scaffold-bare.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseSpec } from '../src/ast/source';
import { bareSpecTemplate, scaffoldBareDemo } from '../src/scaffold';

describe('bare demo', () => {
  it('the template is a valid spec without placeholder scenes', () => {
    const text = bareSpecTemplate('my-demo', 'http://x/');
    expect(text).not.toContain('TODO');
    expect(text).toContain('await page.goto("http://x/");');
    expect(parseSpec(text, 'bare.ts').statements).toHaveLength(2);
  });

  it('scaffoldBareDemo creates the spec and the demo config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const files = scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(files.map((f) => path.basename(f))).toEqual(['my-demo.spec.ts', 'demo.config.ts']);
    for (const file of files) expect(fs.existsSync(file)).toBe(true);
  });

  it('refuses an existing demo and an invalid name', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(() => scaffoldBareDemo('my-demo', 'http://x/', root)).toThrow(/already exists/);
    expect(() => scaffoldBareDemo('My_Demo', 'http://x/', root)).toThrow(/invalid demo name/);
  });
});
```

**Verify:** `npx vitest run tests/scaffold-bare.test.ts` → `3 passed`.

---

## Prompt 7: src/choice.ts

**Context:** The terminal question. `askChoice(question, options, io?)` prints the numbered options and `q) cancel`, then reads lines until the answer is a valid number (returns its zero-based index) or `q` (returns `null`); other answers print `please type a number from 1 to N, or q` and ask again; closed input returns `null`. It reads with an async line iterator, so lines that arrive together are all handled. `io` is for tests (default: the terminal).
**Target File:** `src/choice.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as readline from 'node:readline';

export interface ChoiceIo {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

export async function askChoice(
  question: string,
  options: string[],
  io: ChoiceIo = { input: process.stdin, output: process.stdout },
): Promise<number | null> {
  io.output.write(`${question}\n`);
  options.forEach((option, i) => io.output.write(`  ${i + 1}) ${option}\n`));
  io.output.write('  q) cancel\n> ');

  const rl = readline.createInterface({ input: io.input, output: io.output });
  try {
    for await (const line of rl) {
      const text = line.trim().toLowerCase();
      if (text === 'q') return null;
      const n = Number.parseInt(text, 10);
      if (String(n) === text && n >= 1 && n <= options.length) return n - 1;
      io.output.write(`please type a number from 1 to ${options.length}, or q\n> `);
    }
    return null;
  } finally {
    rl.close();
  }
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: tests/choice.test.ts

**Context:** Tests for the terminal question with in-memory streams.
**Target File:** `tests/choice.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { PassThrough } from 'node:stream';
import { askChoice } from '../src/choice';

function streams() {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk) => {
    text += String(chunk);
  });
  return { input, output, text: () => text };
}

describe('askChoice', () => {
  it('returns the index of the typed number and prints the options', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b', 'c'], io);
    io.input.write('2\n');
    expect(await answer).toBe(1);
    expect(io.text()).toContain('Where?');
    expect(io.text()).toContain('  1) a');
    expect(io.text()).toContain('  3) c');
  });

  it('asks again after an invalid answer', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b', 'c'], io);
    io.input.write('9\nabc\n3\n');
    expect(await answer).toBe(2);
    expect(io.text()).toContain('please type a number from 1 to 3, or q');
  });

  it('q cancels', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b'], io);
    io.input.write('q\n');
    expect(await answer).toBeNull();
  });

  it('closed input cancels', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b'], io);
    io.input.end();
    expect(await answer).toBeNull();
  });
});
```

**Verify:** `npx vitest run tests/choice.test.ts` → `4 passed`.

---

## Prompt 9: src/stages/stitch.ts

**Context:** The stage behind `pdg stitch`. `stitchDemo` reads the recorded file (default `.build/<demo>/codegen.ts`) and the spec; the mode comes from `opts.mode`, else the spec being empty (append), else a question (`opts.choose`, or the terminal when `opts.interactive`, default: stdin is a terminal), else an error that names the flags. Unless `dryRun`, the old spec is copied to `.build/<demo>/spec.before-stitch.ts` and the new text is written. `stitchModeFromFlags` turns the three flags into a mode (at most one allowed). `formatStitch` words the result.
**Target File:** `src/stages/stitch.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSource } from '../ast/outline';
import { recordedStatements } from '../ast/recorded';
import {
  describeMode,
  realStatementCount,
  stitchChoices,
  stitchSource,
  type StitchChoice,
  type StitchMode,
} from '../ast/stitch';
import { askChoice } from '../choice';
import { buildDir } from '../io';
import { specFile } from '../project';

export interface StitchOptions {
  root?: string;
  file?: string;
  mode?: StitchMode;
  dryRun?: boolean;
  interactive?: boolean;
  choose?: (choices: StitchChoice[]) => Promise<StitchMode | null>;
}

export interface StitchStageResult {
  demo: string;
  cancelled: boolean;
  mode: StitchMode | null;
  inserted: number;
  removed: number;
  droppedGoto: boolean;
  recordedFile: string;
  backup: string | null;
  text: string | null;
  dryRun: boolean;
}

export function recordedFileOf(demo: string, root: string = process.cwd()): string {
  return path.join(buildDir(demo, root), 'codegen.ts');
}

export function stitchModeFromFlags(flags: { append?: boolean; after?: string; replace?: string }): StitchMode | undefined {
  const given = [flags.append === true, flags.after !== undefined, flags.replace !== undefined].filter(Boolean).length;
  if (given > 1) throw new Error('give only one of --append, --after <scene> and --replace <scene>');
  if (flags.append === true) return { kind: 'append' };
  if (flags.after !== undefined) return { kind: 'after', scene: flags.after };
  if (flags.replace !== undefined) return { kind: 'replace', scene: flags.replace };
  return undefined;
}

async function askWhere(choices: StitchChoice[]): Promise<StitchMode | null> {
  const index = await askChoice(
    'Where should the recorded statements go?',
    choices.map((choice) => choice.label),
  );
  return index === null ? null : choices[index].mode;
}

export async function stitchDemo(demo: string, opts: StitchOptions = {}): Promise<StitchStageResult> {
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const recordedFile = opts.file ?? recordedFileOf(demo, root);
  if (!fs.existsSync(recordedFile)) {
    throw new Error(`recorded file not found: ${recordedFile} (record first with: pdg codegen ${demo})`);
  }
  const dryRun = opts.dryRun === true;

  const recorded = recordedStatements(fs.readFileSync(recordedFile, 'utf8'), recordedFile);
  const source = fs.readFileSync(spec, 'utf8');
  const items = outlineSource(source, spec).items;

  let mode: StitchMode | null = opts.mode ?? null;
  if (mode === null) {
    if (realStatementCount(items) === 0) {
      mode = { kind: 'append' };
    } else {
      const interactive = opts.interactive ?? process.stdin.isTTY === true;
      const choose = opts.choose ?? (interactive ? askWhere : null);
      if (choose === null) {
        throw new Error(
          'the spec already has statements; say where the recorded ones go: --append, --after <scene> or --replace <scene>',
        );
      }
      mode = await choose(stitchChoices(items));
      if (mode === null) {
        return {
          demo,
          cancelled: true,
          mode: null,
          inserted: 0,
          removed: 0,
          droppedGoto: false,
          recordedFile,
          backup: null,
          text: null,
          dryRun,
        };
      }
    }
  }

  const result = stitchSource(source, recorded, mode, spec);
  let backup: string | null = null;
  if (!dryRun) {
    const dir = buildDir(demo, root);
    fs.mkdirSync(dir, { recursive: true });
    backup = path.join(dir, 'spec.before-stitch.ts');
    fs.writeFileSync(backup, source);
    fs.writeFileSync(spec, result.text);
  }
  return {
    demo,
    cancelled: false,
    mode,
    inserted: result.inserted,
    removed: result.removed,
    droppedGoto: result.droppedGoto,
    recordedFile,
    backup,
    text: result.text,
    dryRun,
  };
}

export function formatStitch(result: StitchStageResult): string {
  if (result.cancelled || result.mode === null) return `${result.demo}: cancelled; nothing was changed`;
  const n = result.inserted;
  const removed = result.removed > 0 ? ` (removed ${result.removed})` : '';
  const goto = result.droppedGoto ? '; the recorded page.goto was left out because the spec already opens the page' : '';
  const lines = [`${result.demo}: inserted ${n} statement${n === 1 ? '' : 's'} ${describeMode(result.mode)}${removed}${goto}`];
  if (result.dryRun) {
    lines.push('(dry run: nothing was written)');
  } else {
    if (result.backup !== null) lines.push(`backup of the old spec: ${path.relative(process.cwd(), result.backup)}`);
    lines.push(`next: pdg propose ${result.demo} (scenes), then pdg narrate ${result.demo}`);
  }
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: tests/stitch-stage.test.ts

**Context:** Tests for the stage with a temporary demo.
**Target File:** `tests/stitch-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir } from '../src/io';
import { specFile } from '../src/project';
import { formatStitch, recordedFileOf, stitchDemo, stitchModeFromFlags } from '../src/stages/stitch';

const WITH_STATEMENTS = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  "  await demo.scene('one', 'First.');",
  "  await page.getByRole('button', { name: 'A' }).click();",
  "  await demo.scene('two', 'Second.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const BARE = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://x/');",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const RECORDED = [
  "import { test, expect } from '@playwright/test';",
  '',
  "test('test', async ({ page }) => {",
  "  await page.goto('http://x/');",
  "  await page.getByRole('textbox', { name: 'Q' }).fill('tool');",
  "  await page.getByRole('textbox', { name: 'Q' }).press('Enter');",
  '});',
  '',
].join('\n');

function makeRoot(spec: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-stitch-'));
  const dir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec);
  fs.mkdirSync(buildDir('demo-a', root), { recursive: true });
  fs.writeFileSync(recordedFileOf('demo-a', root), RECORDED);
  return root;
}

const specText = (root: string): string => fs.readFileSync(specFile('demo-a', root), 'utf8');
const backupFile = (root: string): string => path.join(buildDir('demo-a', root), 'spec.before-stitch.ts');

describe('pdg stitch', () => {
  it('replaces the statements of a scene given by a flag, keeps a backup and words the result', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    const result = await stitchDemo('demo-a', { root, mode: { kind: 'replace', scene: 'two' } });
    expect(result).toMatchObject({ cancelled: false, inserted: 2, removed: 1, droppedGoto: true });
    expect(specText(root)).toContain("fill('tool')");
    expect(specText(root)).not.toContain("name: 'B'");
    expect(fs.readFileSync(backupFile(root), 'utf8')).toBe(WITH_STATEMENTS);
    const text = formatStitch(result);
    expect(text).toContain('inserted 2 statements replacing the statements of scene "two" (removed 1)');
    expect(text).toContain('spec.before-stitch.ts');
  });

  it('--dry-run writes nothing', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    const result = await stitchDemo('demo-a', { root, mode: { kind: 'append' }, dryRun: true });
    expect(result.text).toContain("fill('tool')");
    expect(specText(root)).toBe(WITH_STATEMENTS);
    expect(fs.existsSync(backupFile(root))).toBe(false);
    expect(formatStitch(result)).toContain('(dry run: nothing was written)');
  });

  it('a spec without real statements gets the statements appended without a question', async () => {
    const root = makeRoot(BARE);
    const choose = async (): Promise<never> => {
      throw new Error('must not ask');
    };
    const result = await stitchDemo('demo-a', { root, choose });
    expect(result.mode).toEqual({ kind: 'append' });
    const lines = specText(root).split('\n');
    const end = lines.indexOf('  await demo.end();');
    expect(lines[end - 1]).toBe("  await page.getByRole('textbox', { name: 'Q' }).press('Enter');");
  });

  it('without a terminal and without a flag it stops and names the flags', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    await expect(stitchDemo('demo-a', { root, interactive: false })).rejects.toThrow(
      '--append, --after <scene> or --replace <scene>',
    );
    expect(specText(root)).toBe(WITH_STATEMENTS);
  });

  it('asks which place to use, and a cancelled question changes nothing', async () => {
    const root = makeRoot(WITH_STATEMENTS);
    let labels: string[] = [];
    const picked = await stitchDemo('demo-a', {
      root,
      choose: async (choices) => {
        labels = choices.map((c) => c.label);
        return choices[0].mode;
      },
    });
    expect(labels).toEqual([
      'append before demo.end()',
      'after the scene "one"',
      'replace the statements of the scene "one"',
      'after the scene "two"',
      'replace the statements of the scene "two"',
    ]);
    expect(picked.mode).toEqual({ kind: 'append' });

    const other = makeRoot(WITH_STATEMENTS);
    const cancelled = await stitchDemo('demo-a', { root: other, choose: async () => null });
    expect(cancelled.cancelled).toBe(true);
    expect(specText(other)).toBe(WITH_STATEMENTS);
    expect(formatStitch(cancelled)).toBe('demo-a: cancelled; nothing was changed');
  });

  it('turns the flags into a mode and allows only one', () => {
    expect(stitchModeFromFlags({})).toBeUndefined();
    expect(stitchModeFromFlags({ append: true })).toEqual({ kind: 'append' });
    expect(stitchModeFromFlags({ after: 'one' })).toEqual({ kind: 'after', scene: 'one' });
    expect(stitchModeFromFlags({ replace: 'two' })).toEqual({ kind: 'replace', scene: 'two' });
    expect(() => stitchModeFromFlags({ append: true, after: 'one' })).toThrow('give only one of');
  });
});
```

**Verify:** `npx vitest run tests/stitch-stage.test.ts` → `6 passed`.

---

## Prompt 11: src/stages/codegen.ts

**Context:** The stage behind `pdg codegen`. `codegenDemo`: (1) if the spec does not exist, `url` is required and a bare demo is created; (2) the start URL is `opts.url` or the first `page.goto("...")` of the spec; (3) it deletes an old `.build/<demo>/codegen.ts`, runs `npx playwright codegen --target=playwright-test --viewport-size <w>,<h> -o <file> [--load-storage f] [--save-storage f] [extra...] <url>` (the runner is injectable for tests; the default uses `spawnSync` with inherited terminal); (4) a failed run or a missing output file is an error; (5) unless `noStitch`, it stitches the recording with `stitchDemo`. `formatCodegen` words the result.
**Target File:** `src/stages/codegen.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSpec } from '../ast/outline';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { scaffoldBareDemo } from '../scaffold';
import type { Config } from '../schemas/index';
import { formatStitch, recordedFileOf, stitchDemo, type StitchOptions, type StitchStageResult } from './stitch';

export interface CodegenOptions {
  root?: string;
  config?: Config;
  url?: string;
  noStitch?: boolean;
  loadStorage?: string;
  saveStorage?: string;
  extra?: string[];
  mode?: StitchOptions['mode'];
  dryRun?: boolean;
  interactive?: boolean;
  choose?: StitchOptions['choose'];
  run?: (args: string[]) => number;
}

export interface CodegenResult {
  demo: string;
  created: boolean;
  url: string;
  recordedFile: string;
  stitched: StitchStageResult | null;
}

function startUrlOf(spec: string): string | null {
  for (const item of outlineSpec(spec).items) {
    const match = /^open "(.*)"$/.exec(item.summary);
    if (match !== null) return match[1];
  }
  return null;
}

export async function codegenDemo(demo: string, opts: CodegenOptions = {}): Promise<CodegenResult> {
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
  let created = false;
  if (!fs.existsSync(spec)) {
    if (opts.url === undefined) throw new Error(`demos/${demo} does not exist; give --url <start url> to create it`);
    scaffoldBareDemo(demo, opts.url, root);
    created = true;
  }
  const config = opts.config ?? loadConfig(root, demo);
  const url = opts.url ?? startUrlOf(spec);
  if (url === null) throw new Error('no start URL: give --url <url> (the spec has no page.goto with a plain URL)');

  const recordedFile = recordedFileOf(demo, root);
  fs.mkdirSync(path.dirname(recordedFile), { recursive: true });
  fs.rmSync(recordedFile, { force: true });

  const args = [
    'playwright',
    'codegen',
    '--target=playwright-test',
    '--viewport-size',
    `${config.video.width},${config.video.height}`,
    '-o',
    recordedFile,
    ...(opts.loadStorage !== undefined ? ['--load-storage', opts.loadStorage] : []),
    ...(opts.saveStorage !== undefined ? ['--save-storage', opts.saveStorage] : []),
    ...(opts.extra ?? []),
    url,
  ];
  const run =
    opts.run ??
    ((a: string[]): number => spawnSync('npx', a, { cwd: root, stdio: 'inherit' }).status ?? 1);
  const status = run(args);
  if (status !== 0) throw new Error(`playwright codegen failed (exit ${status})`);
  if (!fs.existsSync(recordedFile)) throw new Error('codegen wrote no file: nothing was recorded');

  if (opts.noStitch === true) return { demo, created, url, recordedFile, stitched: null };
  const stitched = await stitchDemo(demo, {
    root,
    file: recordedFile,
    mode: opts.mode,
    dryRun: opts.dryRun,
    interactive: opts.interactive,
    choose: opts.choose,
  });
  return { demo, created, url, recordedFile, stitched };
}

export function formatCodegen(result: CodegenResult): string {
  const lines: string[] = [];
  if (result.created) lines.push(`created demos/${result.demo}/ (bare spec)`);
  if (result.stitched === null) {
    const rel = path.relative(process.cwd(), result.recordedFile);
    lines.push(`recorded to ${rel}; to insert it into the spec: pdg stitch ${result.demo}`);
  } else {
    lines.push(formatStitch(result.stitched));
  }
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: tests/codegen.test.ts

**Context:** Tests for the stage with a fake runner that writes a codegen-like file.
**Target File:** `tests/codegen.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir } from '../src/io';
import { specFile } from '../src/project';
import { bareSpecTemplate } from '../src/scaffold';
import { resolveConfig } from '../src/schemas/index';
import { codegenDemo, formatCodegen } from '../src/stages/codegen';

const RECORDED = [
  "import { test, expect } from '@playwright/test';",
  '',
  "test('test', async ({ page }) => {",
  "  await page.goto('http://localhost/app');",
  "  await page.getByRole('textbox', { name: 'Search' }).click();",
  "  await page.getByRole('textbox', { name: 'Search' }).fill('tool');",
  "  await page.getByRole('textbox', { name: 'Search' }).press('Enter');",
  '});',
  '',
].join('\n');

const WITH_SCENES = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/app');",
  "  await demo.scene('one', 'First.');",
  "  await page.getByRole('button', { name: 'A' }).click();",
  "  await demo.scene('two', 'Second.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  "  await page.getByRole('button', { name: 'C' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const config = resolveConfig({});

function fakeRun(calls: string[][]): (args: string[]) => number {
  return (args) => {
    calls.push(args);
    fs.writeFileSync(args[args.indexOf('-o') + 1], RECORDED);
    return 0;
  };
}

function makeRoot(spec?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-codegen-'));
  if (spec !== undefined) {
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec);
  }
  return root;
}

describe('pdg codegen', () => {
  it('creates a bare demo, records with the viewport of the demo and stitches the recording in', async () => {
    const root = makeRoot();
    const calls: string[][] = [];
    const result = await codegenDemo('demo-new', { root, config, url: 'http://localhost/app', run: fakeRun(calls) });
    expect(result.created).toBe(true);
    expect(calls[0].slice(0, 5)).toEqual([
      'playwright',
      'codegen',
      '--target=playwright-test',
      '--viewport-size',
      '1280,800',
    ]);
    expect(calls[0][calls[0].length - 1]).toBe('http://localhost/app');
    const spec = fs.readFileSync(specFile('demo-new', root), 'utf8');
    expect(spec.match(/page\.goto/g)).toHaveLength(1);
    expect(spec).toContain("  await page.getByRole('textbox', { name: 'Search' }).fill('tool');");
    const text = formatCodegen(result);
    expect(text).toContain('created demos/demo-new/ (bare spec)');
    expect(text).toContain('inserted 3 statements before demo.end()');
  });

  it('--no-stitch records and leaves the spec alone', async () => {
    const root = makeRoot();
    const result = await codegenDemo('demo-new', {
      root,
      config,
      url: 'http://localhost/app',
      noStitch: true,
      run: fakeRun([]),
    });
    expect(result.stitched).toBeNull();
    expect(fs.existsSync(result.recordedFile)).toBe(true);
    expect(fs.readFileSync(specFile('demo-new', root), 'utf8')).toBe(bareSpecTemplate('demo-new', 'http://localhost/app'));
    expect(formatCodegen(result)).toContain('pdg stitch demo-new');
  });

  it('needs --url to create a demo and does not start the browser without it', async () => {
    const calls: string[][] = [];
    await expect(codegenDemo('demo-new', { root: makeRoot(), config, run: fakeRun(calls) })).rejects.toThrow('--url');
    expect(calls).toHaveLength(0);
  });

  it('a spec that already has statements needs a flag or a terminal; the recording stays in .build', async () => {
    const root = makeRoot(WITH_SCENES);
    await expect(codegenDemo('demo-a', { root, config, interactive: false, run: fakeRun([]) })).rejects.toThrow(
      '--append',
    );
    expect(fs.existsSync(path.join(buildDir('demo-a', root), 'codegen.ts'))).toBe(true);
    expect(fs.readFileSync(specFile('demo-a', root), 'utf8')).toBe(WITH_SCENES);
  });

  it('replaces the statements of a scene chosen in the question and keeps a backup', async () => {
    const root = makeRoot(WITH_SCENES);
    const result = await codegenDemo('demo-a', {
      root,
      config,
      run: fakeRun([]),
      choose: async (choices) => choices.find((c) => c.mode.kind === 'replace' && c.mode.scene === 'two')?.mode ?? null,
    });
    expect(result.stitched).toMatchObject({ inserted: 3, removed: 2 });
    const spec = fs.readFileSync(specFile('demo-a', root), 'utf8');
    expect(spec).not.toContain("name: 'B'");
    expect(spec).toContain("press('Enter')");
    expect(fs.readFileSync(path.join(buildDir('demo-a', root), 'spec.before-stitch.ts'), 'utf8')).toBe(WITH_SCENES);
  });

  it('passes the storage files and extra arguments before the URL, and takes the URL from the spec', async () => {
    const root = makeRoot(WITH_SCENES);
    const calls: string[][] = [];
    await codegenDemo('demo-a', {
      root,
      config,
      loadStorage: 'auth.json',
      saveStorage: 'out.json',
      extra: ['--lang=en'],
      mode: { kind: 'append' },
      run: fakeRun(calls),
    });
    const args = calls[0];
    expect(args).toEqual(expect.arrayContaining(['--load-storage', 'auth.json', '--save-storage', 'out.json', '--lang=en']));
    expect(args[args.length - 1]).toBe('http://localhost/app');
  });
});
```

**Verify:** `npx vitest run tests/codegen.test.ts` → `6 passed`.

---

## Prompt 13: src/cli.ts

**Context:** The `stitch` and `codegen` commands. Three edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatPropose, proposeDemo } from './stages/propose';`
Instruction: add these two lines directly after it.
```ts
import { codegenDemo, formatCodegen } from './stages/codegen';
import { formatStitch, stitchDemo, stitchModeFromFlags } from './stages/stitch';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('stitch <demo> [file]')
  .description('insert the statements of a Playwright codegen file into the demo spec (default file: .build/<demo>/codegen.ts)')
  .option('--append', 'insert before demo.end()')
  .option('--after <scene>', 'insert at the end of that scene')
  .option('--replace <scene>', 'replace the statements of that scene')
  .option('--dry-run', 'print the resulting spec and write nothing')
  .action(
    async (
      demo: string,
      file: string | undefined,
      options: { append?: boolean; after?: string; replace?: string; dryRun?: boolean },
    ) => {
      const result = await stitchDemo(demo, { file, mode: stitchModeFromFlags(options), dryRun: options.dryRun });
      console.log(options.dryRun && result.text !== null ? result.text : formatStitch(result));
    },
  );

program
  .command('codegen <demo>')
  .description('record with Playwright codegen (viewport of the demo) and stitch the recording into the demo spec')
  .option('--url <url>', 'start URL (creates a bare demo when the demo does not exist yet)')
  .option('--no-stitch', 'only record; leave .build/<demo>/codegen.ts for a manual merge')
  .option('--append', 'insert before demo.end()')
  .option('--after <scene>', 'insert at the end of that scene')
  .option('--replace <scene>', 'replace the statements of that scene')
  .option('--dry-run', 'show what would be stitched and write nothing')
  .option('--load-storage <file>', 'start logged in: a storage state file saved by --save-storage')
  .option('--save-storage <file>', 'save cookies and local storage when the browser closes')
  .option(
    '--arg <value>',
    'extra argument for playwright codegen (repeatable)',
    (value: string, previous: string[]) => previous.concat([value]),
    [] as string[],
  )
  .action(
    async (
      demo: string,
      options: {
        url?: string;
        stitch?: boolean;
        append?: boolean;
        after?: string;
        replace?: string;
        dryRun?: boolean;
        loadStorage?: string;
        saveStorage?: string;
        arg: string[];
      },
    ) => {
      const result = await codegenDemo(demo, {
        url: options.url,
        noStitch: options.stitch === false,
        mode: stitchModeFromFlags(options),
        dryRun: options.dryRun,
        loadStorage: options.loadStorage,
        saveStorage: options.saveStorage,
        extra: options.arg,
      });
      console.log(formatCodegen(result));
    },
  );
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js codegen --help
node bin/pdg.js stitch --help
```
Expected: `tsc` no output; the `codegen` help lists `--url`, `--no-stitch`, `--load-storage`, `--save-storage` and `--arg`; the `stitch` help lists `--append`, `--after`, `--replace` and `--dry-run`.

---

## Prompt 14: docs/spec-tools.md

**Context:** Document recording and stitching. One edit.
**Target File:** `docs/spec-tools.md` (edit)

**Change 1:**
Identifier: end of file
Instruction: add this block at the very end of the file (leave a blank line before it).
````markdown
## Recording and stitching: `pdg codegen` and `pdg stitch`

```
pdg codegen <demo> --url <url>      # new demo: creates a bare spec, records, stitches the recording in
pdg codegen <demo>                  # existing demo: records from the page.goto URL of the spec
pdg codegen <demo> --no-stitch      # record only; the file stays in .build/<demo>/codegen.ts
pdg stitch <demo> [file]            # stitch a codegen file (default .build/<demo>/codegen.ts), also one you recorded yourself
```

`pdg codegen` runs Playwright's own `codegen` with `--target=playwright-test`, the viewport of the demo (`video.width` x `video.height`) and the output file `.build/<demo>/codegen.ts`. `--load-storage <file>` starts logged in with a storage state, `--save-storage <file>` saves one when you close the browser, and `--arg <value>` (repeatable) passes anything else to Playwright. Running `npx playwright codegen` yourself and pasting by hand keeps working.

Stitching copies the statements of the recorded test into the spec, exactly as they are (only the indentation is adjusted), and changes nothing else. A recorded `page.goto(...)` is left out when the spec already opens a page. The old spec is saved to `.build/<demo>/spec.before-stitch.ts` first; `--dry-run` prints the result and writes nothing. Where the statements go:

- `--append`: before `await demo.end()` (or the end of the test).
- `--after <scene>`: at the end of that scene.
- `--replace <scene>`: replaces the statements of that scene; its marker stays.
- No flag: a spec without real statements (only `page.goto`, markers, `demo.wait`, `demo.end`) gets the statements appended; otherwise the terminal asks with a numbered list (`q` cancels), and without a terminal the command stops and names the three flags.

`replace` cannot be done safely when the last statement of the scene shares its line with other code; the command says so and changes nothing. `codegen` always starts a fresh browser at the start URL, so re-recording a scene that is deep in the flow means clicking through the earlier steps again (or start logged in with `--load-storage`).

The AI path: `pdg codegen <demo> --url <url>`, `pdg propose <demo> --apply`, `pdg narrate <demo>`, `pdg run <demo>`.
````

**Verify:** `grep -n "pdg codegen" docs/spec-tools.md` shows the section.

---

## Review gate (human)

1. `npm run check`: all tests pass. With the earlier AI-5 plans applied (89 test files, 474 tests), the totals are 95 test files and 504 tests (474 + 3 + 8 + 3 + 4 + 6 + 6).
2. Dry check of the tools without a browser: `node bin/pdg.js stitch gsc-propose --dry-run` stops with `recorded file not found ... (record first with: pdg codegen gsc-propose)` (nothing is recorded yet).
3. The real test: record a new demo with the browser.
```
node bin/pdg.js codegen gsc-new --url http://localhost:8000/tools/gsc-insight/app/index.html
```
   Click through a few things, then close the browser. Expected: `created demos/gsc-new/ (bare spec)`, `inserted N statements before demo.end()`, a backup line and a `next:` line. Open `demos/gsc-new/gsc-new.spec.ts` and check the statements and that there is only one `page.goto`.
4. Continue the AI path: `node bin/pdg.js propose gsc-new --apply`, `node bin/pdg.js narrate gsc-new`, `node bin/pdg.js run gsc-new --draft`.
5. Try a second recording on the same demo without a flag: `node bin/pdg.js codegen gsc-new`; the terminal should ask where to put it; answer `q` and check that nothing changed.
6. Tell me what the viewport and the recorded locators look like compared with how you record by hand (the viewport should match your video size, so the recorded steps do not depend on a different layout).
