# prd-demo-gen — E8 v2 Implementation Plan (outline, apply, scaffold with hash anchors)

**Scope:** tools that work on a demo spec file: `pdg outline <demo>` (numbered list of the statements of the test body, with a short summary and a content-hash anchor for each), `pdg apply <demo> <edits.json>` (insert `demo.scene(...)` marker lines before statements, addressed by index or by hash anchor; existing text is never touched), `pdg scaffold <demo>` (silent placeholder markers every N statements). The AI phase will use these: the model proposes edits, the tool validates and applies them.
**This replaces the earlier E8 plan** (which used `ts-morph` and index-only addressing and was never applied).
**Exit criteria:** round trip on a raw codegen-style test: outline, apply (by index and by anchor), the test still passes as a normal test, `pdg collect` extracts the markers.

## How it works (design decisions)

- **Parser:** `@babel/parser` 8.0.8 (TypeScript plugin) only to find statement boundaries (exact character offsets) and line numbers. Nothing is ever printed back from the AST: edits are text insertions at computed offsets, so existing text is byte-identical afterwards (formatting, comments, line endings preserved).
- **Statements:** the statements of the test callback body, numbered from 0 in the original file. Existing `await demo.scene(...)` markers count as statements.
- **Anchors (content hashing):** every statement has `hash` = sha1 of its whitespace-collapsed text (comments excluded) and `anchor = <occurrence>:<first 6 hex>`, for example `2:a3f9c1` means "the 2nd statement with hash a3f9c1". Anchors do not depend on line numbers or on other statements, so inserting markers (or any other lines) never changes them, and repeated codegen statements (the same click twice) get different occurrence numbers.
- **Edits:** each edit has exactly one of `insertBefore` (statement index, `0..statementCount`, the count appends at the end) or `before` (an anchor; hex may be shortened to at least 4 characters). The file may be a plain array or an object `{ "basedOn": "<fileHash>", "edits": [...] }`; with `basedOn` the apply is refused when the spec changed since the outline (`outline --json` prints `fileHash`). Indexes and anchors always refer to the ORIGINAL file; several edits at the same position keep the order given.
- **Where a marker goes:** on its own line directly above the target statement, using the statement's indentation and the file's line ending (LF or CRLF). If own-line comments sit directly above the statement (no blank line between), the marker goes above those comments, so commented-out codegen stays attached to its statement. Appending goes above the closing `}` of the test.
- **Refusals:** when two statements share a line (the marker cannot be placed cleanly), when the closing `}` shares a line with code, when the callback has no destructured first parameter, when the file does not import the demo fixture, when there is not exactly one `test(...)` with a block-bodied function callback. All problems of an edits file are reported together and nothing is written if any exists.
- **The one other change** apply may make: adding `demo` to the destructured parameters of the callback (`({ page })` becomes `({ page, demo })`) when it is missing, because the markers need it.
- **Generated marker text:** `await demo.scene('id');`, `await demo.scene('id', 'narration');`, `await demo.scene('id', 'narration', { caption: '...', tts: '...', padMs: 300, offsetMs: 100 });` or `await demo.scene('id', null, { ... });`. Strings use single quotes with `\` and `'` escaped; narration/caption/tts are collapsed to one line.
- **Summaries** (for humans and as compact model input) come from regular expressions: `click button "Refresh"`, `fill textbox "Value" with "tool"`, `open "http://..."`; unrecognised statements show their shortened source.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any existing file unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest.

Prompts must be run in order.

---

## Prompt 1: package.json (install @babel/parser)

**Context:** `@babel/parser` 8.0.8 (version confirmed with `npm view`). No other new dependency: the AST is typed locally (`AstNode` with an index signature), so the Babel typings are not needed.
**Target File:** `package.json` (edited by npm, do not edit by hand)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
npm install --save-exact @babel/parser@8.0.8
```

**Verify:** `node -e "console.log(require('./package.json').dependencies['@babel/parser'])"` → `8.0.8`

---

## Prompt 2: tests/babel-smoke.test.ts

**Context:** First test of the epic. It proves the exact `@babel/parser` 8 behaviours that everything else relies on: node type names and fields for a codegen-style test (`ExpressionStatement`, `CallExpression`, `ArrowFunctionExpression`, `ObjectPattern`, `ObjectProperty`, `BlockStatement`, `AwaitExpression`, `MemberExpression`, `StringLiteral`), character offsets (`start`, `end`), 1-based line numbers (`loc.start.line`) and the `comments` array. If this file fails, STOP and paste the output: the node shapes differ in version 8 and I must adapt `src/ast/source.ts` before anything else is written.
**Target File:** `tests/babel-smoke.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { parse } from '@babel/parser';

const SRC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('x', async ({ page }) => {",
  '  // a comment',
  "  await page.goto('/');",
  "  await demo.scene('intro', 'Hi.');",
  '});',
  '',
].join('\n');

function parseSrc(): any {
  return parse(SRC, { sourceType: 'module', plugins: ['typescript'] });
}

describe('@babel/parser assumptions', () => {
  it('parses a codegen-style TypeScript test into the expected node shapes', () => {
    const ast = parseSrc();
    const [imported, statement] = ast.program.body;
    expect(imported.type).toBe('ImportDeclaration');
    expect(imported.source.value).toBe('../../src/demo-fixture');
    expect(statement.type).toBe('ExpressionStatement');
    expect(statement.expression.type).toBe('CallExpression');
    expect(statement.expression.callee.type).toBe('Identifier');
    expect(statement.expression.callee.name).toBe('test');
    const callback = statement.expression.arguments[1];
    expect(callback.type).toBe('ArrowFunctionExpression');
    expect(callback.params[0].type).toBe('ObjectPattern');
    expect(callback.params[0].properties[0].type).toBe('ObjectProperty');
    expect(callback.params[0].properties[0].key.name).toBe('page');
    expect(callback.body.type).toBe('BlockStatement');
    expect(callback.body.body).toHaveLength(2);
  });

  it('gives exact offsets, 1-based line numbers and the comments', () => {
    const ast = parseSrc();
    const body = ast.program.body[1].expression.arguments[1].body;
    const first = body.body[0];
    expect(SRC.slice(first.start, first.end)).toBe("await page.goto('/');");
    expect(first.loc.start.line).toBe(5);
    expect(SRC.slice(body.end - 1, body.end)).toBe('}');
    expect(ast.comments).toHaveLength(1);
    expect(ast.comments[0].value).toBe(' a comment');
    expect(ast.comments[0].loc.start.line).toBe(4);
  });

  it('shows the shape of an await demo.scene marker', () => {
    const marker = parseSrc().program.body[1].expression.arguments[1].body.body[1];
    expect(marker.expression.type).toBe('AwaitExpression');
    const call = marker.expression.argument;
    expect(call.type).toBe('CallExpression');
    expect(call.callee.type).toBe('MemberExpression');
    expect(call.callee.object.name).toBe('demo');
    expect(call.callee.property.name).toBe('scene');
    expect(call.arguments[0].type).toBe('StringLiteral');
    expect(call.arguments[0].value).toBe('intro');
  });
});
```

**Verify:** `npx vitest run tests/babel-smoke.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 3: src/ast/source.ts

**Context:** Parses a spec into what the other modules need. `parseSpec(source, label)` validates and returns the callback, its block body, the statements, the comments and the line start offsets. `markerIdOf` returns the id of an `await demo.scene('id', ...)` statement (else null). `hashText` is the statement hash (sha1 of the whitespace-collapsed text) and `fileHash` the whole-file hash (first 12 hex of sha256).
**Target File:** `src/ast/source.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
import { createHash } from 'node:crypto';
import { parse } from '@babel/parser';

export interface AstNode {
  type: string;
  start: number;
  end: number;
  loc: { start: { line: number; column: number }; end: { line: number; column: number } };
  [key: string]: any;
}

export interface ParsedSpec {
  source: string;
  eol: string;
  callback: AstNode;
  body: AstNode;
  statements: AstNode[];
  comments: AstNode[];
  lineStarts: number[];
}

export function lineStartsOf(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

export function hashText(text: string): string {
  return createHash('sha1').update(text.replace(/\s+/g, ' ').trim()).digest('hex');
}

export function fileHash(source: string): string {
  return createHash('sha256').update(source).digest('hex').slice(0, 12);
}

export function markerIdOf(statement: AstNode): string | null {
  if (statement.type !== 'ExpressionStatement') return null;
  const expression = statement.expression;
  if (expression.type !== 'AwaitExpression') return null;
  const call = expression.argument;
  if (call.type !== 'CallExpression') return null;
  const callee = call.callee;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed === true ||
    callee.object.type !== 'Identifier' ||
    callee.object.name !== 'demo' ||
    callee.property.type !== 'Identifier' ||
    callee.property.name !== 'scene'
  ) {
    return null;
  }
  const first = call.arguments[0];
  return first !== undefined && first.type === 'StringLiteral' ? first.value : null;
}

export function parseSpec(source: string, label: string): ParsedSpec {
  let ast: AstNode;
  try {
    ast = parse(source, { sourceType: 'module', plugins: ['typescript'] }) as unknown as AstNode;
  } catch (e) {
    throw new Error(`${label}: cannot parse (${(e as Error).message})`);
  }
  const program = ast.program as AstNode;

  const imported = program.body.some(
    (s: AstNode) => s.type === 'ImportDeclaration' && String(s.source.value).endsWith('demo-fixture'),
  );
  if (!imported) {
    throw new Error(`${label}: the spec does not import the demo fixture (see docs/writing-demos.md, step 2)`);
  }

  const tests = program.body.filter(
    (s: AstNode) =>
      s.type === 'ExpressionStatement' &&
      s.expression.type === 'CallExpression' &&
      s.expression.callee.type === 'Identifier' &&
      s.expression.callee.name === 'test',
  );
  if (tests.length === 0) throw new Error(`${label}: no test(...) call found`);
  if (tests.length > 1) throw new Error(`${label}: expected exactly one test() per spec file, found ${tests.length}`);

  const call = tests[0].expression as AstNode;
  const callback = [...call.arguments]
    .reverse()
    .find((a: AstNode) => a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') as
    | AstNode
    | undefined;
  if (callback === undefined) throw new Error(`${label}: the test needs a function callback`);
  if (callback.body.type !== 'BlockStatement') {
    throw new Error(`${label}: the test callback must have a block body ({ ... })`);
  }

  return {
    source,
    eol: source.includes('\r\n') ? '\r\n' : '\n',
    callback,
    body: callback.body,
    statements: callback.body.body,
    comments: ast.comments ?? [],
    lineStarts: lineStartsOf(source),
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: src/ast/insert.ts

**Context:** Text insertion. `insertionPoint(spec, index)` returns the character offset (always the start of a line) and the indentation for a marker before statement `index`: the line of the statement, moved up above directly attached own-line comments (comments that start on their own line and end on the line right above, repeatedly; comments that belong to the previous statement's line or are separated by a blank line do not count). For `index === statements.length` the point is the start of the line of the closing `}`. `demoParamInsertion` returns where to add `demo` to the destructured parameter (or null if present). `applyInsertions` builds the new text: all splices are applied from the highest offset down (same offset: higher index first), then the parameter insertion; nothing else in the text changes.
**Target File:** `src/ast/insert.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { AstNode, ParsedSpec } from './source';

function indentOf(spec: ParsedSpec, line: number): string {
  const start = spec.lineStarts[line - 1];
  const end = spec.lineStarts[line] ?? spec.source.length;
  const match = /^[ \t]*/.exec(spec.source.slice(start, end));
  return match ? match[0] : '';
}

export function insertionPoint(spec: ParsedSpec, index: number): { offset: number; indent: string } {
  const { statements, body, source, lineStarts, comments } = spec;
  if (index < 0 || index > statements.length) throw new Error(`insertBefore ${index} is out of range`);

  if (index === statements.length) {
    const lineStart = lineStarts[body.loc.end.line - 1];
    const before = source.slice(lineStart, body.end - 1);
    if (before.trim() !== '') {
      throw new Error(
        'cannot add a marker at the end: the closing "}" of the test shares its line with code; put it on its own line',
      );
    }
    const last = statements[statements.length - 1] as AstNode | undefined;
    return { offset: lineStart, indent: last !== undefined ? indentOf(spec, last.loc.start.line) : before + '  ' };
  }

  const statement = statements[index];
  const line = statement.loc.start.line;
  if (source.slice(lineStarts[line - 1], statement.start).trim() !== '') {
    throw new Error(
      `cannot insert before statement ${index}: it shares its line with other code; put every statement on its own line`,
    );
  }

  const boundary = index === 0 ? body.start + 1 : statements[index - 1].end;
  const earlier = comments
    .filter((c) => c.start >= boundary && c.end <= statement.start)
    .sort((a, b) => b.start - a.start);
  let top = line;
  for (const comment of earlier) {
    const ownLine = source.slice(lineStarts[comment.loc.start.line - 1], comment.start).trim() === '';
    if (comment.loc.end.line === top - 1 && ownLine) top = comment.loc.start.line;
    else break;
  }
  return { offset: lineStarts[top - 1], indent: indentOf(spec, line) };
}

export function demoParamInsertion(spec: ParsedSpec): { offset: number; text: string } | null {
  const message = 'the test callback needs a destructured first parameter, e.g. async ({ page, demo }) => ...';
  const param = spec.callback.params[0] as AstNode | undefined;
  if (param === undefined || param.type !== 'ObjectPattern') throw new Error(message);
  const props: AstNode[] = param.properties;
  const hasDemo = props.some(
    (p) => p.type === 'ObjectProperty' && p.key !== undefined && p.key.type === 'Identifier' && p.key.name === 'demo',
  );
  if (hasDemo) return null;

  if (props.length === 0) return { offset: param.start + 1, text: ' demo ' };
  const lastEnd = props[props.length - 1].end;
  const closeAt = spec.source.indexOf('}', lastEnd);
  const comma = spec.source.slice(lastEnd, closeAt).indexOf(',');
  return comma >= 0 ? { offset: lastEnd + comma + 1, text: ' demo' } : { offset: lastEnd, text: ', demo' };
}

export function applyInsertions(spec: ParsedSpec, groups: Map<number, string[]>): string {
  if (groups.size === 0) return spec.source;
  const splices: { offset: number; index: number; text: string }[] = [];
  for (const [index, lines] of groups) {
    const { offset, indent } = insertionPoint(spec, index);
    splices.push({ offset, index, text: lines.map((l) => indent + l + spec.eol).join('') });
  }
  const param = demoParamInsertion(spec);

  splices.sort((a, b) => b.offset - a.offset || b.index - a.index);
  let out = spec.source;
  for (const s of splices) out = out.slice(0, s.offset) + s.text + out.slice(s.offset);
  if (param !== null) out = out.slice(0, param.offset) + param.text + out.slice(param.offset);
  return out;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 5: src/ast/edits.ts

**Context:** The edits format and pure helpers. `EditSchema`: exactly one of `insertBefore` (integer >= 0) or `before` (anchor `occurrence:hex`, hex 4 to 40 characters), plus `id` (kebab-case) and optional `narration` (string or null), `caption`, `tts`, `padMs`, `offsetMs`. `EditsFileSchema` accepts an array or `{ basedOn?, edits }`. `resolveEdits` turns anchors into indexes (errors: unknown or ambiguous anchor). `validateEdits` checks the resolved edits against the statement count and existing ids. `markerStatement` builds the marker line.
**Target File:** `src/ast/edits.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { SCENE_ID_PATTERN } from '../schemas/index';

export const EditSchema = z
  .object({
    insertBefore: z.number().int().min(0).optional(),
    before: z
      .string()
      .regex(/^[1-9][0-9]*:[0-9a-f]{4,40}$/, 'before must look like 1:a3f9c1 (occurrence:hash)')
      .optional(),
    id: z.string().regex(SCENE_ID_PATTERN, 'scene id must be kebab-case'),
    narration: z.string().nullable().optional(),
    caption: z.string().optional(),
    tts: z.string().optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
  })
  .refine((e) => (e.insertBefore === undefined) !== (e.before === undefined), {
    message: 'give exactly one of insertBefore and before',
  });

export const EditsFileSchema = z.union([
  z.array(EditSchema),
  z.object({ basedOn: z.string().optional(), edits: z.array(EditSchema) }),
]);

export type Edit = z.infer<typeof EditSchema>;
export type ResolvedEdit = Omit<Edit, 'insertBefore' | 'before'> & { insertBefore: number };

export function normalizeEditsFile(data: z.infer<typeof EditsFileSchema>): {
  basedOn: string | undefined;
  edits: Edit[];
} {
  if (Array.isArray(data)) return { basedOn: undefined, edits: data };
  return { basedOn: data.basedOn, edits: data.edits };
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function tsString(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export interface AnchorItem {
  index: number;
  anchor: string;
  hash: string;
}

export function resolveEdits(edits: Edit[], items: AnchorItem[]): { edits: ResolvedEdit[]; errors: string[] } {
  const resolved: ResolvedEdit[] = [];
  const errors: string[] = [];
  edits.forEach((edit, i) => {
    const label = `edit ${i + 1} ("${edit.id}")`;
    if (edit.insertBefore !== undefined) {
      const { before: _before, ...rest } = edit;
      resolved.push({ ...rest, insertBefore: edit.insertBefore });
      return;
    }
    const match = /^([1-9][0-9]*):([0-9a-f]+)$/.exec(edit.before ?? '');
    if (match === null) {
      errors.push(`${label}: "before" must look like 1:a3f9c1`);
      return;
    }
    const occurrence = Number(match[1]);
    const candidates = items.filter(
      (item) => Number(item.anchor.split(':')[0]) === occurrence && item.hash.startsWith(match[2]),
    );
    if (candidates.length === 0) {
      errors.push(`${label}: anchor "${edit.before}" not found (did the file change? run "pdg outline" again)`);
      return;
    }
    if (candidates.length > 1) {
      errors.push(
        `${label}: anchor "${edit.before}" is ambiguous (statements ${candidates.map((c) => c.index).join(', ')}); use insertBefore`,
      );
      return;
    }
    const { before: _b, insertBefore: _i, ...rest } = edit;
    resolved.push({ ...rest, insertBefore: candidates[0].index });
  });
  return { edits: resolved, errors };
}

export function validateEdits(edits: ResolvedEdit[], statementCount: number, existingIds: string[]): string[] {
  const errors: string[] = [];
  const seen = new Set(existingIds);
  edits.forEach((edit, i) => {
    const label = `edit ${i + 1} ("${edit.id}")`;
    if (edit.insertBefore > statementCount) {
      errors.push(
        `${label}: insertBefore ${edit.insertBefore} is beyond the end (the test has ${statementCount} statements, valid values are 0 to ${statementCount})`,
      );
    }
    if (seen.has(edit.id)) errors.push(`${label}: scene id already exists`);
    seen.add(edit.id);
    if (edit.narration !== undefined && edit.narration !== null && oneLine(edit.narration) === '') {
      errors.push(`${label}: narration is empty`);
    }
    for (const key of ['caption', 'tts'] as const) {
      const value = edit[key];
      if (value !== undefined && oneLine(value) === '') errors.push(`${label}: ${key} is empty`);
    }
  });
  return errors;
}

export function markerStatement(edit: Edit): string {
  const narration = edit.narration === undefined || edit.narration === null ? null : oneLine(edit.narration);
  const options: string[] = [];
  if (edit.caption !== undefined) options.push(`caption: ${tsString(oneLine(edit.caption))}`);
  if (edit.tts !== undefined) options.push(`tts: ${tsString(oneLine(edit.tts))}`);
  if (edit.padMs !== undefined) options.push(`padMs: ${edit.padMs}`);
  if (edit.offsetMs !== undefined) options.push(`offsetMs: ${edit.offsetMs}`);

  const args = [tsString(edit.id)];
  if (narration !== null) args.push(tsString(narration));
  else if (options.length > 0) args.push('null');
  if (options.length > 0) args.push(`{ ${options.join(', ')} }`);
  return `await demo.scene(${args.join(', ')});`;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/ast-edits.test.ts

**Context:** Tests for the edits helpers.
**Target File:** `tests/ast-edits.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import {
  EditsFileSchema,
  markerStatement,
  normalizeEditsFile,
  oneLine,
  resolveEdits,
  validateEdits,
} from '../src/ast/edits';

describe('markerStatement', () => {
  it('builds a silent marker', () => {
    expect(markerStatement({ insertBefore: 0, id: 'intro' })).toBe("await demo.scene('intro');");
  });

  it('builds a marker with narration', () => {
    expect(markerStatement({ insertBefore: 0, id: 'intro', narration: 'Hello there.' })).toBe(
      "await demo.scene('intro', 'Hello there.');",
    );
  });

  it('adds an options object after the narration', () => {
    expect(
      markerStatement({ insertBefore: 0, id: 'intro', narration: 'Hello.', caption: 'Hi', padMs: 300 }),
    ).toBe("await demo.scene('intro', 'Hello.', { caption: 'Hi', padMs: 300 });");
  });

  it('uses null as the narration when only options are given', () => {
    expect(markerStatement({ insertBefore: 0, id: 'a', offsetMs: 100 })).toBe(
      "await demo.scene('a', null, { offsetMs: 100 });",
    );
  });

  it('escapes quotes and backslashes and collapses whitespace', () => {
    expect(markerStatement({ insertBefore: 0, id: 'x', narration: "It's a \\ test\n  here" })).toBe(
      "await demo.scene('x', 'It\\'s a \\\\ test here');",
    );
  });
});

describe('validateEdits', () => {
  it('accepts valid edits', () => {
    expect(
      validateEdits([{ insertBefore: 0, id: 'a' }, { insertBefore: 3, id: 'b', narration: 'x' }], 3, ['old']),
    ).toEqual([]);
  });

  it('reports every problem at once', () => {
    const errors = validateEdits(
      [
        { insertBefore: 9, id: 'a' },
        { insertBefore: 0, id: 'old' },
        { insertBefore: 0, id: 'a', narration: '   ' },
        { insertBefore: 0, id: 'b', caption: '' },
      ],
      3,
      ['old'],
    );
    expect(errors).toHaveLength(4);
    expect(errors[0]).toContain('beyond the end');
    expect(errors[1]).toContain('scene id already exists');
    expect(errors[2]).toContain('scene id already exists');
    expect(errors[3]).toContain('caption is empty');
  });
});

describe('EditsFileSchema', () => {
  it('accepts an array and an object with basedOn', () => {
    const array = EditsFileSchema.parse([{ insertBefore: 0, id: 'load-data', narration: 'Hi.' }]);
    expect(normalizeEditsFile(array)).toEqual({
      basedOn: undefined,
      edits: [{ insertBefore: 0, id: 'load-data', narration: 'Hi.' }],
    });
    const object = EditsFileSchema.parse({ basedOn: 'abc123', edits: [{ before: '1:a3f9c1', id: 'x' }] });
    expect(normalizeEditsFile(object)).toEqual({ basedOn: 'abc123', edits: [{ before: '1:a3f9c1', id: 'x' }] });
  });

  it('requires exactly one of insertBefore and before', () => {
    expect(EditsFileSchema.safeParse([{ insertBefore: 0, before: '1:abcdef', id: 'a' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ id: 'a' }]).success).toBe(false);
  });

  it('rejects a bad id, a negative index and a malformed anchor', () => {
    expect(EditsFileSchema.safeParse([{ insertBefore: 0, id: 'Load_Data' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ insertBefore: -1, id: 'a' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ before: 'a3f9c1', id: 'a' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ before: '0:a3f9c1', id: 'a' }]).success).toBe(false);
  });
});

describe('resolveEdits', () => {
  const pad = (hex: string): string => hex + '0'.repeat(40 - hex.length);
  const items = [
    { index: 0, anchor: '1:a3f9c1', hash: pad('a3f9c1') },
    { index: 1, anchor: '2:a3f9c1', hash: pad('a3f9c1') },
    { index: 2, anchor: '1:b00000', hash: pad('b00000') },
  ];

  it('resolves anchors by occurrence and hash prefix, and keeps indexes', () => {
    const { edits, errors } = resolveEdits(
      [
        { before: '2:a3f9c1', id: 'x' },
        { before: '1:a3f9', id: 'y' },
        { insertBefore: 2, id: 'z' },
      ],
      items,
    );
    expect(errors).toEqual([]);
    expect(edits).toEqual([
      { id: 'x', insertBefore: 1 },
      { id: 'y', insertBefore: 0 },
      { id: 'z', insertBefore: 2 },
    ]);
  });

  it('reports unknown and ambiguous anchors', () => {
    const { errors } = resolveEdits(
      [
        { before: '3:a3f9c1', id: 'x' },
        { before: '1:abcd', id: 'y' },
      ],
      [
        ...items,
        { index: 3, anchor: '1:abcd11', hash: pad('abcd11') },
        { index: 4, anchor: '1:abcd22', hash: pad('abcd22') },
      ],
    );
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('not found');
    expect(errors[1]).toContain('ambiguous');
  });
});

describe('oneLine', () => {
  it('collapses all whitespace', () => {
    expect(oneLine('  a \n\n b\t c ')).toBe('a b c');
  });
});
```

**Verify:** `npx vitest run tests/ast-edits.test.ts` → `12 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 7: src/ast/outline.ts

**Context:** The outline: one item per statement of the test body with `index`, `line`, `kind` (`marker` for `await demo.scene(...)`), `markerId`, `text` (whitespace collapsed, max 200 chars), `summary`, `hash` and `anchor` (`occurrence:first 6 hex`; occurrence counts statements with an identical hash in file order). The result also has `fileHash`. `summarize` recognises Playwright statements by regular expressions on the collapsed text: the action is the right-most of `goto click dblclick fill check uncheck selectOption setInputFiles hover press pressSequentially`; the target is the right-most of `getByRole('role', { name: 'x' })`, `getByText/getByLabel/getByPlaceholder/getByTitle/getByTestId('x')`, `locator('x')`. `formatOutline` prints `[index] anchor Lline summary`.
**Target File:** `src/ast/outline.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { fileHash, hashText, markerIdOf, parseSpec } from './source';

export interface OutlineItem {
  index: number;
  line: number;
  kind: 'marker' | 'statement';
  markerId: string | null;
  text: string;
  summary: string;
  hash: string;
  anchor: string;
}

export interface OutlineResult {
  fileHash: string;
  items: OutlineItem[];
}

export function compactText(text: string, max: number = 160): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? collapsed.slice(0, max - 3) + '...' : collapsed;
}

const Q = `(?:'([^']*)'|"([^"]*)")`;

const TARGETS: { re: RegExp; label: (m: RegExpExecArray) => string }[] = [
  {
    re: new RegExp(`getByRole\\('([A-Za-z]+)'(?:,\\s*\\{[^}]*?name:\\s*${Q})?`, 'g'),
    label: (m) => {
      const name = m[2] ?? m[3];
      return name !== undefined ? `${m[1]} "${name}"` : m[1];
    },
  },
  { re: new RegExp(`getByText\\(${Q}`, 'g'), label: (m) => `text "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByLabel\\(${Q}`, 'g'), label: (m) => `field "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByPlaceholder\\(${Q}`, 'g'), label: (m) => `field "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByTitle\\(${Q}`, 'g'), label: (m) => `element titled "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByTestId\\(${Q}`, 'g'), label: (m) => `element "${m[1] ?? m[2]}"` },
  { re: new RegExp(`locator\\(${Q}`, 'g'), label: (m) => `element "${m[1] ?? m[2]}"` },
];

const VERBS: Record<string, string> = {
  click: 'click',
  dblclick: 'double-click',
  check: 'check',
  uncheck: 'uncheck',
  hover: 'hover over',
  press: 'press a key in',
  pressSequentially: 'type into',
};

export function summarize(statementText: string): string {
  const text = statementText.replace(/\s+/g, ' ').trim();

  let action: { name: string; index: number; end: number } | null = null;
  const actionRe = /\.(goto|click|dblclick|fill|check|uncheck|selectOption|setInputFiles|hover|press|pressSequentially)\(/g;
  for (let m = actionRe.exec(text); m !== null; m = actionRe.exec(text)) {
    action = { name: m[1], index: m.index, end: m.index + m[0].length };
  }
  if (action === null) return compactText(text, 80);

  const argument = new RegExp(`^${Q}`).exec(text.slice(action.end));
  const argValue = argument !== null ? (argument[1] ?? argument[2]) : undefined;
  if (action.name === 'goto') return argValue !== undefined ? `open "${argValue}"` : 'open a page';

  let target: { index: number; label: string } | null = null;
  for (const t of TARGETS) {
    t.re.lastIndex = 0;
    for (let m = t.re.exec(text); m !== null; m = t.re.exec(text)) {
      if (target === null || m.index > target.index) target = { index: m.index, label: t.label(m) };
    }
  }
  const label = target !== null ? target.label : 'the page';

  if (action.name === 'fill') return argValue !== undefined ? `fill ${label} with "${argValue}"` : `fill ${label}`;
  if (action.name === 'selectOption') {
    return argValue !== undefined ? `select "${argValue}" in ${label}` : `select an option in ${label}`;
  }
  if (action.name === 'setInputFiles') return `upload files to ${label}`;
  return `${VERBS[action.name]} ${label}`;
}

export function outlineSource(source: string, label: string): OutlineResult {
  const spec = parseSpec(source, label);
  const seen = new Map<string, number>();
  const items = spec.statements.map((statement, index): OutlineItem => {
    const raw = source.slice(statement.start, statement.end);
    const hash = hashText(raw);
    const occurrence = (seen.get(hash) ?? 0) + 1;
    seen.set(hash, occurrence);
    const markerId = markerIdOf(statement);
    return {
      index,
      line: statement.loc.start.line,
      kind: markerId !== null ? 'marker' : 'statement',
      markerId,
      text: compactText(raw, 200),
      summary: markerId !== null ? `marker "${markerId}"` : summarize(raw),
      hash,
      anchor: `${occurrence}:${hash.slice(0, 6)}`,
    };
  });
  return { fileHash: fileHash(source), items };
}

export function outlineSpec(file: string): OutlineResult {
  return outlineSource(fs.readFileSync(file, 'utf8'), file);
}

export function formatOutline(items: OutlineItem[]): string {
  return items.map((i) => `[${i.index}] ${i.anchor} L${i.line} ${i.summary}`).join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: tests/ast-outline.test.ts

**Context:** Tests for the outline, anchors, `summarize`, `compactText`, hashing and the `parseSpec` error cases. Spec files are written to a temporary folder.
**Target File:** `tests/ast-outline.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compactText, formatOutline, outlineSpec, summarize } from '../src/ast/outline';
import { fileHash, hashText, parseSpec } from '../src/ast/source';

function writeSpec(lines: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ast-'));
  const file = path.join(dir, 'spec.ts');
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

const SPEC = [
  IMPORT,
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/');",
  "  await demo.scene('intro', 'Hello.');",
  "  await page.getByRole('button', { name: 'Refresh' }).click();",
  "  await page.getByRole('textbox', { name: 'Value' }).fill('tool');",
  '});',
];

const parse = (lines: string[]) => parseSpec(lines.join('\n') + '\n', 'spec.ts');

describe('outlineSpec', () => {
  it('lists the statements with index, line, kind, marker id, summary and anchor', () => {
    const { items } = outlineSpec(writeSpec(SPEC));
    expect(items.map((i) => [i.index, i.line, i.kind, i.markerId])).toEqual([
      [0, 4, 'statement', null],
      [1, 5, 'marker', 'intro'],
      [2, 6, 'statement', null],
      [3, 7, 'statement', null],
    ]);
    expect(items.map((i) => i.summary)).toEqual([
      'open "http://localhost/"',
      'marker "intro"',
      'click button "Refresh"',
      'fill textbox "Value" with "tool"',
    ]);
    for (const item of items) expect(item.anchor).toMatch(/^1:[0-9a-f]{6}$/);
  });

  it('formats one line per item', () => {
    const lines = formatOutline(outlineSpec(writeSpec(SPEC)).items).split('\n');
    expect(lines[0]).toMatch(/^\[0\] 1:[0-9a-f]{6} L4 open "http:\/\/localhost\/"$/);
    expect(lines[1]).toMatch(/^\[1\] 1:[0-9a-f]{6} L5 marker "intro"$/);
    expect(lines).toHaveLength(4);
  });

  it('gives repeated statements the same hash and increasing occurrence numbers', () => {
    const { items } = outlineSpec(
      writeSpec([
        IMPORT,
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.getByRole('button', { name: 'Week' }).click();",
        "  await page.getByRole('button', { name: 'Day' }).click();",
        "  await page.getByRole('button', { name: 'Week' }).click();",
        '});',
      ]),
    );
    expect(items[0].hash).toBe(items[2].hash);
    expect(items[0].hash).not.toBe(items[1].hash);
    expect(items[0].anchor.startsWith('1:')).toBe(true);
    expect(items[2].anchor.startsWith('2:')).toBe(true);
    expect(items[2].anchor.slice(2)).toBe(items[0].anchor.slice(2));
    expect(items[1].anchor.startsWith('1:')).toBe(true);
  });

  it('hashes ignore whitespace differences and the file hash follows the content', () => {
    expect(hashText('await  a(\n 1 );')).toBe(hashText('await a( 1 );'));
    expect(hashText('await a();')).not.toBe(hashText('await b();'));
    expect(fileHash('a')).not.toBe(fileHash('b'));
    expect(fileHash('a')).toHaveLength(12);
  });
});

describe('summarize', () => {
  it('describes common Playwright statements', () => {
    const cases: [string, string][] = [
      [
        "await page.locator('iframe[title=\"EZ GSC Insight\"]').contentFrame().getByRole('button', { name: 'Refresh' }).click();",
        'click button "Refresh"',
      ],
      [
        "await page.locator('iframe').contentFrame().getByRole('combobox').nth(1).selectOption('LIKE');",
        'select "LIKE" in combobox',
      ],
      ["await app.getByRole('checkbox', { name: 'Compare previous' }).check();", 'check checkbox "Compare previous"'],
      ["await page.locator('canvas').first().click({ position: { x: 177, y: 15 } });", 'click element "canvas"'],
      ["await page.getByLabel('Email').fill('a@b.c');", 'fill field "Email" with "a@b.c"'],
      [
        "await page.locator('input[type=\"file\"]').setInputFiles(['a.csv']);",
        'upload files to element "input[type=\\"file\\"]"',
      ],
    ];
    for (const [statement, expected] of cases) expect(summarize(statement)).toBe(expected);
  });

  it('falls back to the shortened source text for other statements', () => {
    expect(summarize("await expect(page.locator('#count')).toHaveText('Count: 1');")).toBe(
      "await expect(page.locator('#count')).toHaveText('Count: 1');",
    );
  });
});

describe('compactText', () => {
  it('collapses whitespace and truncates long text', () => {
    expect(compactText('a \n  b')).toBe('a b');
    expect(compactText('x'.repeat(30), 10)).toBe('xxxxxxx...');
  });
});

describe('parseSpec errors', () => {
  it('rejects a file without a test call', () => {
    expect(() => parse([IMPORT, 'const a = 1;'])).toThrow(/no test\(\.\.\.\) call/);
  });

  it('rejects a file with two tests', () => {
    expect(() =>
      parse([IMPORT, "test('a', async ({ page, demo }) => {});", "test('b', async ({ page, demo }) => {});"]),
    ).toThrow(/exactly one test\(\)/);
  });

  it('rejects a spec that does not import the demo fixture', () => {
    expect(() => parse(["import { test } from '@playwright/test';", "test('a', async ({ page }) => {});"])).toThrow(
      /demo fixture/,
    );
  });

  it('rejects a callback without a block body', () => {
    expect(() => parse([IMPORT, "test('a', async ({ page, demo }) => expect(1).toBe(1));"])).toThrow(/block body/);
  });

  it('rejects a file with a syntax error', () => {
    expect(() => parse([IMPORT, 'const = ;'])).toThrow(/cannot parse/);
  });
});
```

**Verify:** `npx vitest run tests/ast-outline.test.ts` → `12 passed`; `npx tsc --noEmit` → no output. If a summary expectation fails, paste the actual versus expected text.

---

## Prompt 9: src/ast/apply.ts

**Context:** `applyEdits(file, edits, { dryRun, basedOn })`. Steps: read the file; refuse if `basedOn` is given and differs from the current `fileHash`; outline it (for anchors and existing marker ids); resolve anchors; validate (all errors together in one exception, nothing written); group the marker statements by index (same-index edits keep their order); build the new text with `applyInsertions`; write it unless `dryRun`.
**Target File:** `src/ast/apply.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { markerStatement, resolveEdits, validateEdits, type Edit } from './edits';
import { applyInsertions } from './insert';
import { outlineSource } from './outline';
import { fileHash, parseSpec } from './source';

export interface ApplyOptions {
  dryRun?: boolean;
  basedOn?: string;
}

export interface ApplyResult {
  text: string;
  inserted: number;
}

export function applyEdits(file: string, edits: Edit[], opts: ApplyOptions = {}): ApplyResult {
  const source = fs.readFileSync(file, 'utf8');
  if (opts.basedOn !== undefined && opts.basedOn !== fileHash(source)) {
    throw new Error(
      `${file} changed since the outline (basedOn ${opts.basedOn}, now ${fileHash(source)}); run "pdg outline" again`,
    );
  }

  const outline = outlineSource(source, file);
  const spec = parseSpec(source, file);
  const existingIds = outline.items.map((i) => i.markerId).filter((id): id is string => id !== null);

  const resolved = resolveEdits(edits, outline.items);
  const errors = [...resolved.errors, ...validateEdits(resolved.edits, spec.statements.length, existingIds)];
  if (errors.length > 0) throw new Error(`cannot apply the edits:\n- ${errors.join('\n- ')}`);

  const groups = new Map<number, string[]>();
  for (const edit of resolved.edits) {
    const list = groups.get(edit.insertBefore) ?? [];
    list.push(markerStatement(edit));
    groups.set(edit.insertBefore, list);
  }

  const text = applyInsertions(spec, groups);
  if (!opts.dryRun) fs.writeFileSync(file, text);
  return { text, inserted: resolved.edits.length };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: tests/ast-apply.test.ts

**Context:** Tests for `applyEdits`: placement, the "existing text is never changed" property, the demo parameter variants, comments, anchors (including surviving earlier edits), `basedOn`, refusals, indentation and line endings.
**Target File:** `tests/ast-apply.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { applyEdits } from '../src/ast/apply';
import { outlineSpec } from '../src/ast/outline';
import { fileHash } from '../src/ast/source';

function writeSpec(lines: string[], eol: string = '\n'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-apply-'));
  const file = path.join(dir, 'spec.ts');
  fs.writeFileSync(file, lines.join(eol) + eol);
  return file;
}

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

const RAW = [
  IMPORT,
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/');",
  "  await page.getByRole('button', { name: 'One' }).click();",
  "  await page.getByRole('button', { name: 'Two' }).click();",
  '});',
];
const RAW_TEXT = RAW.join('\n') + '\n';

describe('applyEdits', () => {
  it('inserts markers before the given statements and writes the file', () => {
    const file = writeSpec(RAW);
    const result = applyEdits(file, [
      { insertBefore: 0, id: 'intro', narration: 'Hello.' },
      { insertBefore: 2, id: 'second', narration: 'Second.' },
    ]);
    const expected = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('intro', 'Hello.');",
      "  await page.goto('http://localhost/');",
      "  await page.getByRole('button', { name: 'One' }).click();",
      "  await demo.scene('second', 'Second.');",
      "  await page.getByRole('button', { name: 'Two' }).click();",
      '});',
      '',
    ].join('\n');
    expect(result.inserted).toBe(2);
    expect(result.text).toBe(expected);
    expect(fs.readFileSync(file, 'utf8')).toBe(expected);
  });

  it('appends when insertBefore equals the statement count', () => {
    const { text } = applyEdits(writeSpec(RAW), [{ insertBefore: 3, id: 'outro', narration: 'Bye.' }]);
    expect(text).toContain("  await demo.scene('outro', 'Bye.');\n});");
  });

  it('keeps the given order for edits at the same position', () => {
    const { text } = applyEdits(writeSpec(RAW), [
      { insertBefore: 1, id: 'first' },
      { insertBefore: 1, id: 'second' },
    ]);
    const lines = text.split('\n');
    const first = lines.findIndex((l) => l.includes("scene('first')"));
    const second = lines.findIndex((l) => l.includes("scene('second')"));
    expect(second).toBe(first + 1);
  });

  it('never changes existing text (only marker lines are added)', () => {
    const { text } = applyEdits(writeSpec(RAW), [
      { insertBefore: 0, id: 'a', narration: 'One.' },
      { insertBefore: 1, id: 'b', narration: 'Two.', caption: 'Cap' },
      { insertBefore: 3, id: 'c' },
    ]);
    const withoutMarkers = text
      .split('\n')
      .filter((line) => !line.trim().startsWith('await demo.scene('))
      .join('\n');
    expect(withoutMarkers).toBe(RAW_TEXT);
  });

  it('adds demo to the callback parameters when it is missing', () => {
    const variants: [string, string][] = [
      ['{ page }', '{ page, demo }'],
      ['{ page, }', '{ page, demo }'],
      ['{}', '{ demo }'],
    ];
    for (const [before, after] of variants) {
      const lines = [IMPORT, '', `test('t', async (${before}) => {`, "  await page.goto('/');", '});'];
      const { text } = applyEdits(writeSpec(lines), [{ insertBefore: 0, id: 'intro' }]);
      expect(text).toContain(`test('t', async (${after}) => {`);
    }
  });

  it('rejects invalid edits with all messages and does not write the file', () => {
    const file = writeSpec(RAW);
    expect(() =>
      applyEdits(file, [
        { insertBefore: 9, id: 'a' },
        { insertBefore: 0, id: 'a', narration: ' ' },
      ]),
    ).toThrow(/beyond the end[\s\S]*scene id already exists[\s\S]*narration is empty/);
    expect(fs.readFileSync(file, 'utf8')).toBe(RAW_TEXT);
  });

  it('dry run returns the text and does not write', () => {
    const file = writeSpec(RAW);
    const result = applyEdits(file, [{ insertBefore: 0, id: 'intro' }], { dryRun: true });
    expect(result.text).toContain("await demo.scene('intro');");
    expect(fs.readFileSync(file, 'utf8')).toBe(RAW_TEXT);
  });

  it('counts existing markers as statements and rejects a duplicate id', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('intro', 'Hello.');",
      "  await page.goto('/');",
      '});',
    ];
    const file = writeSpec(lines);
    expect(() => applyEdits(file, [{ insertBefore: 0, id: 'intro' }])).toThrow(/scene id already exists/);
    const { text } = applyEdits(file, [{ insertBefore: 1, id: 'after-intro' }]);
    expect(text.split('\n').indexOf("  await demo.scene('after-intro');")).toBe(4);
  });

  it('follows the indentation of the file (four spaces and tabs)', () => {
    const four = [IMPORT, '', "test('t', async ({ page, demo }) => {", "    await page.goto('/');", '});'];
    expect(applyEdits(writeSpec(four), [{ insertBefore: 0, id: 'intro' }]).text).toContain(
      "\n    await demo.scene('intro');\n",
    );
    const tabs = [IMPORT, '', "test('t', async ({ page, demo }) => {", "\tawait page.goto('/');", '});'];
    expect(applyEdits(writeSpec(tabs), [{ insertBefore: 0, id: 'intro' }]).text).toContain(
      "\n\tawait demo.scene('intro');\n",
    );
  });

  it('puts a marker above own-line comments that are directly attached to the statement', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await page.goto('/');",
      "  // await page.getByRole('button', { name: 'Old' }).click();",
      "  await page.getByRole('button', { name: 'One' }).click();",
      '',
      '  // unrelated note',
      '',
      "  await page.getByRole('button', { name: 'Two' }).click();",
      '});',
    ];
    const { text } = applyEdits(writeSpec(lines), [
      { insertBefore: 1, id: 'a' },
      { insertBefore: 2, id: 'b' },
    ]);
    expect(text).toBe(
      [
        IMPORT,
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.goto('/');",
        "  await demo.scene('a');",
        "  // await page.getByRole('button', { name: 'Old' }).click();",
        "  await page.getByRole('button', { name: 'One' }).click();",
        '',
        '  // unrelated note',
        '',
        "  await demo.scene('b');",
        "  await page.getByRole('button', { name: 'Two' }).click();",
        '});',
        '',
      ].join('\n'),
    );
  });

  it('resolves anchors, including the second occurrence of a repeated statement', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await page.getByRole('button', { name: 'Week' }).click();",
      "  await page.getByRole('button', { name: 'Day' }).click();",
      "  await page.getByRole('button', { name: 'Week' }).click();",
      '});',
    ];
    const file = writeSpec(lines);
    const { items } = outlineSpec(file);
    const { text } = applyEdits(file, [{ before: items[2].anchor, id: 'again' }]);
    expect(text.split('\n').slice(3, 7)).toEqual([
      "  await page.getByRole('button', { name: 'Week' }).click();",
      "  await page.getByRole('button', { name: 'Day' }).click();",
      "  await demo.scene('again');",
      "  await page.getByRole('button', { name: 'Week' }).click();",
    ]);
  });

  it('anchors keep working after earlier edits changed the file', () => {
    const file = writeSpec(RAW);
    const { items } = outlineSpec(file);
    applyEdits(file, [{ insertBefore: 0, id: 'intro' }]);
    const { text } = applyEdits(file, [{ before: items[2].anchor, id: 'later' }]);
    const lines = text.split('\n');
    const marker = lines.indexOf("  await demo.scene('later');");
    expect(lines[marker + 1]).toBe("  await page.getByRole('button', { name: 'Two' }).click();");
    expect(lines).toContain("  await demo.scene('intro');");
  });

  it('refuses an edit set that is based on an older version of the file', () => {
    const file = writeSpec(RAW);
    expect(() => applyEdits(file, [{ insertBefore: 0, id: 'a' }], { basedOn: 'deadbeef0000' })).toThrow(
      /changed since the outline/,
    );
    expect(fs.readFileSync(file, 'utf8')).toBe(RAW_TEXT);
    const ok = applyEdits(file, [{ insertBefore: 0, id: 'a' }], { basedOn: fileHash(RAW_TEXT), dryRun: true });
    expect(ok.inserted).toBe(1);
  });

  it('refuses to insert before a statement that shares its line with another statement', () => {
    const lines = [
      IMPORT,
      '',
      "test('t', async ({ page, demo }) => {",
      "  await page.goto('/'); await page.click('x');",
      '});',
    ];
    expect(() => applyEdits(writeSpec(lines), [{ insertBefore: 1, id: 'a' }])).toThrow(/shares its line/);
  });

  it('keeps CRLF line endings', () => {
    const { text } = applyEdits(writeSpec(RAW, '\r\n'), [{ insertBefore: 0, id: 'x' }]);
    expect(text).toContain("  await demo.scene('x');\r\n");
    expect(/[^\r]\n/.test(text)).toBe(false);
  });
});
```

**Verify:** `npx vitest run tests/ast-apply.test.ts` → `15 passed`; `npx tsc --noEmit` → no output. If the exact-text tests fail, paste the full diff (that is where an offset or indentation mistake would show).

---

## Prompt 11: src/ast/scaffold.ts

**Context:** Pure function that proposes silent placeholder markers. Walk the outline; a counter of statements since the last marker starts at `every` (so the first statement gets a marker unless the body starts with one); an existing marker resets the counter to 0; before a non-marker statement whose counter has reached `every`, add an edit with id `step-<k>` (k counts up and skips ids that already exist) and reset the counter; then count the statement.
**Target File:** `src/ast/scaffold.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { Edit } from './edits';
import type { OutlineItem } from './outline';

export function scaffoldEdits(items: OutlineItem[], every: number): Edit[] {
  if (!Number.isInteger(every) || every < 1) throw new Error('--every must be a positive integer');
  const used = new Set(items.filter((i) => i.markerId !== null).map((i) => i.markerId as string));
  const edits: Edit[] = [];
  let sinceMarker = every;
  let next = 1;
  for (const item of items) {
    if (item.kind === 'marker') {
      sinceMarker = 0;
      continue;
    }
    if (sinceMarker >= every) {
      while (used.has(`step-${next}`)) next++;
      const id = `step-${next}`;
      used.add(id);
      edits.push({ insertBefore: item.index, id });
      sinceMarker = 0;
    }
    sinceMarker++;
  }
  return edits;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: tests/ast-scaffold.test.ts

**Context:** Tests for `scaffoldEdits`.
**Target File:** `tests/ast-scaffold.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { OutlineItem } from '../src/ast/outline';
import { scaffoldEdits } from '../src/ast/scaffold';

const item = (index: number, markerId: string | null = null): OutlineItem => ({
  index,
  line: index + 4,
  kind: markerId === null ? 'statement' : 'marker',
  markerId,
  text: 'x',
  summary: 'x',
  hash: 'a'.repeat(40),
  anchor: '1:aaaaaa',
});

describe('scaffoldEdits', () => {
  it('adds a marker before every Nth statement, starting with the first', () => {
    const items = [0, 1, 2, 3, 4].map((i) => item(i));
    expect(scaffoldEdits(items, 2)).toEqual([
      { insertBefore: 0, id: 'step-1' },
      { insertBefore: 2, id: 'step-2' },
      { insertBefore: 4, id: 'step-3' },
    ]);
  });

  it('an existing marker resets the count', () => {
    const items = [item(0), item(1), item(2, 'intro'), item(3), item(4)];
    expect(scaffoldEdits(items, 2)).toEqual([{ insertBefore: 0, id: 'step-1' }]);
  });

  it('does not add a first marker when the body starts with one', () => {
    expect(scaffoldEdits([item(0, 'intro'), item(1), item(2)], 5)).toEqual([]);
  });

  it('skips ids that already exist and rejects a bad --every', () => {
    expect(scaffoldEdits([item(0), item(1, 'step-1')], 3)).toEqual([{ insertBefore: 0, id: 'step-2' }]);
    expect(() => scaffoldEdits([item(0)], 0)).toThrow(/positive integer/);
  });
});
```

**Verify:** `npx vitest run tests/ast-scaffold.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 13: src/stages/spec-tools.ts

**Context:** Glue between the CLI and the AST tools: resolves `demos/<demo>/<demo>.spec.ts`, reads and validates the edits JSON (array form or `{ basedOn, edits }`), runs outline, apply and scaffold.
**Target File:** `src/stages/spec-tools.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { applyEdits, type ApplyResult } from '../ast/apply';
import { EditsFileSchema, normalizeEditsFile } from '../ast/edits';
import { outlineSpec, type OutlineResult } from '../ast/outline';
import { scaffoldEdits } from '../ast/scaffold';
import { specFile } from '../project';

export interface SpecToolOptions {
  root?: string;
  dryRun?: boolean;
}

function specOrThrow(demo: string, root: string): string {
  const file = specFile(demo, root);
  if (!fs.existsSync(file)) throw new Error(`spec not found: ${file}`);
  return file;
}

export function outlineDemo(demo: string, opts: SpecToolOptions = {}): OutlineResult {
  return outlineSpec(specOrThrow(demo, opts.root ?? process.cwd()));
}

export function applyDemoEdits(demo: string, editsFile: string, opts: SpecToolOptions = {}): ApplyResult {
  const file = specOrThrow(demo, opts.root ?? process.cwd());
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(editsFile, 'utf8'));
  } catch (e) {
    throw new Error(`${editsFile}: cannot read JSON (${(e as Error).message})`);
  }
  const parsed = EditsFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`${editsFile}: invalid edits (${issues})`);
  }
  const { basedOn, edits } = normalizeEditsFile(parsed.data);
  return applyEdits(file, edits, { dryRun: opts.dryRun, basedOn });
}

export function scaffoldDemoMarkers(demo: string, every: number, opts: SpecToolOptions = {}): ApplyResult {
  const file = specOrThrow(demo, opts.root ?? process.cwd());
  const edits = scaffoldEdits(outlineSpec(file).items, every);
  if (edits.length === 0) return { text: fs.readFileSync(file, 'utf8'), inserted: 0 };
  return applyEdits(file, edits, { dryRun: opts.dryRun });
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 14: src/cli.ts

**Context:** Add `outline`, `apply` and `scaffold`. Two edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatSyncReport, verifySyncStage } from './stages/verify-sync';`
Instruction: add these two lines directly after it.
```ts
import { formatOutline } from './ast/outline';
import { applyDemoEdits, outlineDemo, scaffoldDemoMarkers } from './stages/spec-tools';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('outline <demo>')
  .description('list the statements of the demo test with indexes and hash anchors (where scene markers can go)')
  .option('--json', 'print JSON (fileHash and items)')
  .action((demo: string, options: { json?: boolean }) => {
    const result = outlineDemo(demo);
    console.log(options.json ? JSON.stringify(result, null, 2) : formatOutline(result.items));
  });

program
  .command('apply <demo> <edits>')
  .description('insert scene markers from a JSON edits file (never changes existing text)')
  .option('--dry-run', 'print the resulting file instead of writing it')
  .action((demo: string, editsFile: string, options: { dryRun?: boolean }) => {
    const result = applyDemoEdits(demo, editsFile, { dryRun: options.dryRun });
    console.log(options.dryRun ? result.text : `${demo}: inserted ${result.inserted} markers`);
  });

program
  .command('scaffold <demo>')
  .description('insert silent placeholder scene markers every N statements')
  .option('--every <n>', 'statements per scene', '5')
  .option('--dry-run', 'print the resulting file instead of writing it')
  .action((demo: string, options: { every: string; dryRun?: boolean }) => {
    const every = Number.parseInt(options.every, 10);
    const result = scaffoldDemoMarkers(demo, every, { dryRun: options.dryRun });
    console.log(options.dryRun ? result.text : `${demo}: inserted ${result.inserted} markers`);
  });
```

**Verify:**
```
npx tsc --noEmit
time node bin/pdg.js --help
node bin/pdg.js outline pipeline-check
```
Expected: `tsc` no output; help lists `outline`, `apply`, `scaffold`; `outline pipeline-check` prints lines like `[0] 1:3fa9c0 L4 open ...` (markers show as `marker "first"` and `marker "second"`). Please tell me the `time` result: if `--help` takes more than 2 seconds, the parser loads too slowly for every command and I will make these commands load it lazily.

---

## Prompt 15: tests/e2e-spec-tools.test.ts

**Context:** Real round trip through the CLI on a raw, marker-free test: outline (JSON), apply with both addressing forms and `basedOn`, the original statements are still in the file, the test still passes as a normal Playwright test, and `pdg collect` extracts the markers. It creates a temporary demo folder `demos/roundtrip-check/` (own name, so it does not collide with other end-to-end tests) and always removes it afterwards.
**Target File:** `tests/e2e-spec-tools.test.ts` (new)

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
const demo = 'roundtrip-check';
const dir = path.join(root, 'demos', demo);
const spec = path.join(dir, `${demo}.spec.ts`);
const buildDir = path.join(root, '.build', demo);

const ORIGINAL_STATEMENTS = [
  "  await page.setContent('<button>One</button><button>Two</button><button>Three</button>');",
  "  await page.getByRole('button', { name: 'One' }).click();",
  "  await page.getByRole('button', { name: 'Two' }).click();",
  "  await page.getByRole('button', { name: 'Three' }).click();",
];

const RAW = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('roundtrip-check', async ({ page, demo }) => {",
  ...ORIGINAL_STATEMENTS,
  '});',
  '',
].join('\n');

function pdg(args: string[]): { status: number | null; out: string } {
  const r = spawnSync('node', ['bin/pdg.js', ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe('outline, apply and collect round trip', () => {
  it('adds markers to a raw test without touching its statements', () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(spec, RAW);

      const outline = pdg(['outline', demo, '--json']);
      expect(outline.status, outline.out).toBe(0);
      const parsed = JSON.parse(outline.out) as { fileHash: string; items: { anchor: string }[] };
      expect(parsed.items).toHaveLength(4);

      const editsFile = path.join(dir, 'edits.json');
      fs.writeFileSync(
        editsFile,
        JSON.stringify({
          basedOn: parsed.fileHash,
          edits: [
            { insertBefore: 0, id: 'intro', narration: 'Hello.' },
            { before: parsed.items[2].anchor, id: 'second', narration: 'Second part.' },
          ],
        }),
      );
      const applied = pdg(['apply', demo, editsFile]);
      expect(applied.status, applied.out).toBe(0);

      const after = fs.readFileSync(spec, 'utf8');
      for (const line of ORIGINAL_STATEMENTS) expect(after).toContain(line);
      expect(after).toContain("  await demo.scene('intro', 'Hello.');");
      expect(after).toContain("  await demo.scene('second', 'Second part.');");

      const stale = pdg(['apply', demo, editsFile]);
      expect(stale.status).not.toBe(0);
      expect(stale.out).toContain('changed since the outline');

      const plain = spawnSync('npx', ['playwright', 'test', `demos/${demo}/${demo}.spec.ts`], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, PDG_RUN: '' },
      });
      expect(plain.status, plain.stdout + plain.stderr).toBe(0);

      const collected = pdg(['collect', demo]);
      expect(collected.status, collected.out).toBe(0);
      const narration = readJson(path.join(buildDir, 'narration.json'), NarrationFileSchema);
      expect(narration.scenes.map((s) => s.id)).toEqual(['intro', 'second']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(buildDir, { recursive: true, force: true });
    }
  }, 180_000);
});
```

**Verify:** `npx vitest run tests/e2e-spec-tools.test.ts` → `1 passed`; afterwards `ls demos` must not list `roundtrip-check`.

---

## Prompt 16: docs/spec-tools.md

**Context:** Documentation only.
**Target File:** `docs/spec-tools.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# Spec tools: outline, apply, scaffold

These commands work on `demos/<demo>/<demo>.spec.ts`. The spec must import the demo fixture and contain exactly one `test(...)` with a function body.

## outline

```
node bin/pdg.js outline <demo>          # [index] anchor Lline summary
node bin/pdg.js outline <demo> --json   # { fileHash, items: [{ index, line, kind, markerId, text, summary, hash, anchor }] }
```

Statements of the test body are numbered from 0 (existing `demo.scene` markers count too). The anchor of a statement is `<occurrence>:<hash>`: the hash comes from the statement text only (whitespace ignored), the occurrence number counts identical statements, for example `2:a3f9c1` is the second statement whose hash starts with `a3f9c1`. Anchors do not change when other lines are added or removed.

## apply

```
node bin/pdg.js apply <demo> edits.json [--dry-run]
```

`edits.json` is an array, or an object with a check against the outline:

```json
{
  "basedOn": "3b1f0a9c4d2e",
  "edits": [
    { "insertBefore": 0, "id": "intro", "narration": "First, we open the tool." },
    { "before": "2:a3f9c1", "id": "filters", "narration": "Now we filter.", "caption": "Filtering", "padMs": 600 }
  ]
}
```

- Each edit has exactly one of `insertBefore` (statement index; the number of statements appends at the end) or `before` (an anchor from the outline; the hash part may be shortened to 4 characters).
- Optional fields: `narration` (omit for a silent scene), `caption`, `tts`, `padMs`, `offsetMs`. `id` is kebab-case and unique, also against existing markers.
- `basedOn` is the `fileHash` printed by `outline --json`; if the spec changed since, nothing is applied.
- Indexes and anchors refer to the file as it was before the apply; edits at the same position keep their order.

The tool only inserts `await demo.scene(...)` lines (above the target statement, above directly attached own-line comments, with the file's indentation and line ending). Existing text is never changed. The one other change: `demo` is added to the destructured parameters of the test callback when it is missing. If any edit is invalid, nothing is written and every problem is listed. Statements that share a line cannot be targeted (put each statement on its own line, codegen already does).

## scaffold

```
node bin/pdg.js scaffold <demo> --every 5 [--dry-run]
```

Inserts silent markers `step-1`, `step-2`, ... before every 5th statement (existing markers reset the count). Fill in the narration afterwards by editing the marker lines.
````

**Verify:** none.

---

## Review gate E8 v2 (human)

Run:
```
npm test
npm run typecheck
node bin/pdg.js outline pipeline-check
node bin/pdg.js scaffold pipeline-check --every 2 --dry-run
```
Check:
1. `npm test`: with E7-fixes-1, E7-fixes-2 and E7-fixes-3 applied, the totals are 48 test files and 289 tests (242 + 3 + 12 + 12 + 15 + 4 + 1 = 47 new).
2. `typecheck` is silent.
3. `outline` prints one line per statement with an anchor and a sensible summary.
4. Real-world check on your GSC spec: `node bin/pdg.js outline gsc-insight` only reads the file. Paste the output: I want to see the summaries and anchors of your real, repeated statements (the two `Week` clicks, the repeated `Impressions` and `Clicks` clicks).
5. Optional, on a COPY of your real spec (copy the folder and rename the files and the test title): `scaffold <copy> --every 6 --dry-run`, then an `apply --dry-run` with an edits file using both an index and an anchor. Confirm that the original statements and your commented-out codegen lines are untouched and that markers sit above attached comments.
6. Tell me the `time node bin/pdg.js --help` result.

If a prompt fails, send me its number and the full output. In particular, if Prompt 2 fails, the node shapes of `@babel/parser` 8 differ from what I assumed and I will adapt Prompt 3 first.

## What this enables for the AI phase

The model sees `outline --json` (compact summaries with indexes) and returns edits as `[{ "insertBefore": n, "id": "...", "narration": "..." }]`; the tool validates the JSON with the schema, resolves, checks and applies it, and refuses anything inconsistent. Stronger models or humans can address statements by anchor. `basedOn` protects against editing a file that changed in the meantime.
