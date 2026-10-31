# prd-demo-gen — E8-v2-fixes-1

**Two parts**
1. Fix two wrong test expectations in the E8 v2 plan (both were my mistakes in the tests; the code is correct).
2. A real problem found in your GSC spec through the outline: line 104 is `demo.scene('top-queries', 'top queries');` WITHOUT `await`. `demo.scene`, `demo.wait` and `demo.end` are asynchronous. In record mode a call that is not awaited lets the test continue while the previous scene is still being held, so the scene boundaries and the pacing come out wrong, and nothing reports it. The outline did not show it as a marker (correct), but it looked like any other statement. This part adds detection: the outline flags such statements, `pdg lint` reports them, and `pdg run` stops after `collect` with a clear message instead of recording a video with wrong pacing.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest.

Prompts must be run in order.

---

## Prompt 1: tests/ast-edits.test.ts

**Context:** The test "reports every problem at once" expected 4 errors but the four edits really produce 5 (the third edit has both a duplicate id and an empty narration). Fix the expectations.
**Target File:** `tests/ast-edits.test.ts` (edit)

**Change 1:**
Identifier: the five lines `expect(errors).toHaveLength(4);` through `expect(errors[3]).toContain('caption is empty');` (inside the test `reports every problem at once`)
Instruction: replace those five lines with:
```ts
    expect(errors).toHaveLength(5);
    expect(errors[0]).toContain('beyond the end');
    expect(errors[1]).toContain('scene id already exists');
    expect(errors[2]).toContain('scene id already exists');
    expect(errors[3]).toContain('narration is empty');
    expect(errors[4]).toContain('caption is empty');
```

**Verify:** `npx vitest run tests/ast-edits.test.ts` → `12 passed`.

---

## Prompt 2: tests/ast-outline.test.ts

**Context:** The expected text for the `setInputFiles` case had escaped quotes, but the statement in the test contains plain quotes, so the summary has plain quotes too.
**Target File:** `tests/ast-outline.test.ts` (edit)

**Change 1:**
Identifier: the line `        'upload files to element "input[type=\\"file\\"]"',`
Instruction: replace it with:
```ts
        'upload files to element "input[type="file"]"',
```

**Verify:** `npx vitest run tests/ast-outline.test.ts` → `12 passed`.

---

## Prompt 3: src/ast/source.ts

**Context:** `unawaitedDemoCall(statement)` returns `demo.scene`, `demo.wait` or `demo.end` when a statement is a bare call of one of them (an expression statement whose expression is the call itself, not wrapped in `await`); otherwise null.
**Target File:** `src/ast/source.ts` (edit)

**Change 1:**
Identifier: the line `export function parseSpec(source: string, label: string): ParsedSpec {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
export function unawaitedDemoCall(statement: AstNode): string | null {
  if (statement.type !== 'ExpressionStatement') return null;
  const call = statement.expression;
  if (call.type !== 'CallExpression') return null;
  const callee = call.callee;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed === true ||
    callee.object.type !== 'Identifier' ||
    callee.object.name !== 'demo' ||
    callee.property.type !== 'Identifier'
  ) {
    return null;
  }
  const name = callee.property.name;
  return name === 'scene' || name === 'wait' || name === 'end' ? `demo.${name}` : null;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: src/ast/outline.ts

**Context:** Outline items get an optional `warning` (present only for bare `demo.*` calls), and `formatOutline` appends it. Four edits.
**Target File:** `src/ast/outline.ts` (edit)

**Change 1:**
Identifier: the line `import { fileHash, hashText, markerIdOf, parseSpec } from './source';`
Instruction: replace it with:
```ts
import { fileHash, hashText, markerIdOf, parseSpec, unawaitedDemoCall } from './source';
```

**Change 2:**
Identifier: inside `interface OutlineItem`, the line `  anchor: string;`
Instruction: add this line directly after it.
```ts
  warning?: string;
```

**Change 3:**
Identifier: inside `outlineSource`, the line ``      anchor: `${occurrence}:${hash.slice(0, 6)}`,``
Instruction: replace it with these four lines.
```ts
      anchor: `${occurrence}:${hash.slice(0, 6)}`,
      ...(unawaitedDemoCall(statement) !== null
        ? { warning: `${unawaitedDemoCall(statement)}() is not awaited; add "await" in front of it` }
        : {}),
```

**Change 4:**
Identifier: the whole function `export function formatOutline(items: OutlineItem[]): string { ... }` (3 lines)
Instruction: replace the whole function with:
```ts
export function formatOutline(items: OutlineItem[]): string {
  return items
    .map(
      (i) =>
        `[${i.index}] ${i.anchor} L${i.line} ${i.summary}${i.warning !== undefined ? `  !! ${i.warning}` : ''}`,
    )
    .join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ast-outline.test.ts tests/ast-scaffold.test.ts` → `16 passed`.

---

## Prompt 5: src/lint.ts

**Context:** A new lint code.
**Target File:** `src/lint.ts` (edit)

**Change 1:**
Identifier: the line `  | 'long-silent';` (the last member of `type LintCode`)
Instruction: replace it with these two lines.
```ts
  | 'long-silent'
  | 'missing-await';
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: src/stages/lint.ts

**Context:** `specIssues(demo, root)` reads the spec (if it exists and parses) and returns one `missing-await` issue per bare `demo.scene/wait/end` call; the issue's `scene` field is `line <n>`. `lintDemo` includes these issues in every mode. Three edits.
**Target File:** `src/stages/lint.ts` (edit)

**Change 1:**
Identifier: the line `import { lintAudio, lintNarration, lintRecording, type LintIssue } from '../lint';`
Instruction: add these two lines directly after it.
```ts
import { outlineSpec } from '../ast/outline';
import { specFile } from '../project';
```

**Change 2:**
Identifier: the line `export function lintDemo(demo: string, opts: LintOptions = {}): LintIssue[] {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
export function specIssues(demo: string, root: string = process.cwd()): LintIssue[] {
  const file = specFile(demo, root);
  if (!fs.existsSync(file)) return [];
  try {
    return outlineSpec(file)
      .items.filter((item) => item.warning !== undefined)
      .map(
        (item): LintIssue => ({ code: 'missing-await', scene: `line ${item.line}`, message: item.warning as string }),
      );
  } catch {
    return [];
  }
}
```

**Change 3:**
Identifier: the line `  const issues = lintNarration(narration, config);`
Instruction: replace it with these two lines.
```ts
  const issues = lintNarration(narration, config);
  issues.push(...specIssues(demo, root));
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/lint-stage.test.ts tests/lint.test.ts` → `13 passed` (those tests have no spec file, so nothing changes for them).

---

## Prompt 7: src/pipeline/real-stages.ts

**Context:** After `collect` (which runs whenever the spec changed), `run` checks for bare `demo.*` calls and stops with a clear message. Two edits.
**Target File:** `src/pipeline/real-stages.ts` (edit)

**Change 1:**
Identifier: the line `import { formatLint, lintDemo } from '../stages/lint';`
Instruction: replace it with:
```ts
import { formatLint, lintDemo, specIssues } from '../stages/lint';
```

**Change 2:**
Identifier: the line `        log(formatCollectSummary(collectStage(demo, o.root)));` (inside the `collect` stage, 8 spaces of indentation)
Instruction: replace it with these five lines.
```ts
        log(formatCollectSummary(collectStage(demo, o.root)));
        const problems = specIssues(demo, o.root);
        if (problems.length > 0) {
          throw new Error(`${formatLint(problems)}\nthe pacing would be wrong; add "await" and run again`);
        }
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: tests/spec-await.test.ts

**Context:** Tests for the detection: outline warnings, the formatted outline, `specIssues`, and `lintDemo`.
**Target File:** `tests/spec-await.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatOutline, outlineSpec } from '../src/ast/outline';
import { buildDir, readJson, writeJson } from '../src/io';
import { lintDemo, specIssues } from '../src/stages/lint';
import { NarrationFileSchema, resolveConfig } from '../src/schemas/index';

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

const SPEC = [
  IMPORT,
  '',
  "test('t', async ({ page, demo }) => {",
  "  demo.scene('a', 'x');",
  "  await demo.scene('b');",
  '  demo.wait(100);',
  '  await demo.wait(5);',
  '  demo.end();',
  '});',
];

const MESSAGE = (name: string): string => `${name}() is not awaited; add "await" in front of it`;

function makeRoot(spec: string[] | null): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-await-'));
  if (spec !== null) {
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec.join('\n') + '\n');
  }
  return root;
}

const specPath = (root: string): string => path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');

describe('missing await detection', () => {
  it('the outline flags bare demo calls and only those', () => {
    const { items } = outlineSpec(specPath(makeRoot(SPEC)));
    expect(items.map((i) => i.warning)).toEqual([
      MESSAGE('demo.scene'),
      undefined,
      MESSAGE('demo.wait'),
      undefined,
      MESSAGE('demo.end'),
    ]);
    expect(items[0].kind).toBe('statement');
  });

  it('formatOutline appends the warning', () => {
    const lines = formatOutline(outlineSpec(specPath(makeRoot(SPEC))).items).split('\n');
    expect(lines[0]).toMatch(/!! demo\.scene\(\) is not awaited; add "await" in front of it$/);
    expect(lines[1]).not.toContain('!!');
  });

  it('specIssues reports one issue per bare call and nothing for a clean or missing spec', () => {
    const issues = specIssues('demo-a', makeRoot(SPEC));
    expect(issues.map((i) => [i.code, i.scene])).toEqual([
      ['missing-await', 'line 4'],
      ['missing-await', 'line 6'],
      ['missing-await', 'line 8'],
    ]);
    const clean = [IMPORT, '', "test('t', async ({ page, demo }) => {", "  await demo.scene('a', 'x');", '});'];
    expect(specIssues('demo-a', makeRoot(clean))).toEqual([]);
    expect(specIssues('demo-a', makeRoot(null))).toEqual([]);
  });

  it('lintDemo includes the issues even in text-only mode', () => {
    const root = makeRoot(SPEC);
    writeJson(
      path.join(buildDir('demo-a', root), 'narration.json'),
      NarrationFileSchema,
      readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'narration.json'), NarrationFileSchema),
    );
    const issues = lintDemo('demo-a', { root, config: resolveConfig({}), textOnly: true });
    expect(issues.filter((i) => i.code === 'missing-await')).toHaveLength(3);
  });
});
```

**Verify:** `npx vitest run tests/spec-await.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Review gate (human)

Run:
```
npm run check
node bin/pdg.js outline gsc-demo | grep '!!'
node bin/pdg.js lint gsc-demo
```
Check:
1. `npm run check`: all tests pass. You had 290 tests (288 passed, 2 failed); with the two fixes they pass, and the 4 new tests bring the total to 294.
2. The outline of your spec shows a `!!` warning on the `demo.scene('top-queries', 'top queries');` line (line 104), and `lint` prints a `[missing-await] line 104` warning.
3. Fix your spec: add `await` in front of that call (`await demo.scene('top-queries', 'top queries');`). Then run `node bin/pdg.js run gsc-demo --from record` and watch the video again around the "top queries" scene: the pacing there was off before.
4. Try `pdg run` once with the `await` removed again: it must stop after `collect` with the lint message and `the pacing would be wrong; add "await" and run again`, before any speech is synthesised. Put the `await` back afterwards.
