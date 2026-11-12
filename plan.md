# prd-demo-gen — AI-4-fixes-4

**Why:** Your last `narrate --rewrite --samples 3` with the `walkthrough` style and no character counts in the prompt failed on three scenes (`dates-intro`, `top-queries`, `countries-intro`) and wrote good text for the others. The two causes:

1. **"too long (255 characters, at most 220)" three times in a row.** The model cannot count characters, and the prompt no longer states the limit, so asking again with the length does not help: it answers with 235 to 258 characters again. Fix: an answer that is too long is no longer sent back when it starts with whole sentences that fit; it is cut after the last whole sentence that fits `maxChars`, and a `soft:` note says so. If not even the first sentence fits, or what remains is shorter than `minChars`, the old behaviour stays (ask again, then fail).
2. **`must not mention code, selectors or element names` for "We open the date selector ..."**. The code rule matched the plain word `selector`, which is a normal UI word. The rule now flags `css selector`, `locator`, `nth-child`, `div`, `.class-names` and the code characters `{ } < > => ::`, but not "date selector".

Prompt tuning that needs no code (your demo config): the `walkthrough` style produces two sentences of about 200 to 260 characters, so give it its own limit, for example `walkthrough: { text: '...', maxChars: 300 }` (the style text stays as it is). 300 characters are about 50 words, which is about 15 seconds of speech.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/ai/checks.ts

**Context:** Two changes. (1) In the code rule the bare word `selector` becomes `css selector`. (2) A new exported function `trimToSentences(text, maxChars, minChars)`: when the text is longer than `maxChars`, it keeps the longest run of whole sentences (split where whitespace follows `.`, `!` or `?`, optionally followed by a closing quote or bracket) that fits `maxChars`; it returns `null` when the text is not too long, when no sentence fits, or when the result would be shorter than `minChars`.
**Target File:** `src/ai/checks.ts` (edit)

**Change 1:**
Identifier: the line `  if (/[{}<>]|=>|::|nth-child|locator|selector|\bdiv\b|\.[a-z]+-[a-z]+/i.test(t)) {`
Instruction: replace it with:
```ts
  if (/[{}<>]|=>|::|nth-child|locator|css selector|\bdiv\b|\.[a-z]+-[a-z]+/i.test(t)) {
```

**Change 2:**
Identifier: end of file
Instruction: add this block at the very end of the file (leave a blank line before it).
```ts
export function trimToSentences(text: string, maxChars: number, minChars: number): string | null {
  const t = text.trim();
  if (t.length <= maxChars) return null;
  const parts = t.split(/(?<=[.!?]["')\u201D\u2019]?)\s+/);
  let out = '';
  for (const part of parts) {
    const candidate = out === '' ? part : `${out} ${part}`;
    if (candidate.length > maxChars) break;
    out = candidate;
  }
  return out.length >= minChars && out.length < t.length ? out : null;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-checks.test.ts tests/ai-checks-rules.test.ts` → all pass. If a test in `ai-checks.test.ts` fails because it expects the bare word `selector` to be flagged, STOP and paste the test name and its text; I will change that example to `CSS selector`.

---

## Prompt 2: src/ai/narration.ts

**Context:** `generateNarration` cuts an over-long answer after the last whole sentence that fits and reports it. Four edits:
1. Import `trimToSentences`.
2. The validating schema first applies `trimToSentences` (a transform that returns `{ narration, cutFrom }`; `cutFrom` is the original length, or `null` when nothing was cut), then the hard rules check the result.
3. A `soft` list is built from the usual soft checks, with a note in front when the answer was cut.
4. The result uses that list.
**Target File:** `src/ai/narration.ts` (edit)

**Change 1:**
Identifier: the line `import { exampleVocabulary, hardProblems, softProblems } from './checks';`
Instruction: replace it with:
```ts
import { exampleVocabulary, hardProblems, softProblems, trimToSentences } from './checks';
```

**Change 2:**
Identifier: the block that starts with the line `  const validating = z.object({ narration: z.string() }).superRefine((value, ctx) => {` and ends with its closing line `  });` (it contains the `for (const problem of hardProblems(value.narration, brief))` loop)
Instruction: replace the whole block with exactly this.
```ts
  const validating = z
    .object({ narration: z.string() })
    .transform((value) => {
      const cut = trimToSentences(value.narration, brief.maxChars, brief.minChars);
      return cut === null
        ? { narration: value.narration, cutFrom: null as number | null }
        : { narration: cut, cutFrom: value.narration.trim().length as number | null };
    })
    .superRefine((value, ctx) => {
      for (const problem of hardProblems(value.narration, brief)) {
        ctx.addIssue({ code: 'custom', message: problem, path: ['narration'] });
      }
    });
```

**Change 3:**
Identifier: the line `  const narration = result.value.narration.trim();`
Instruction: replace it with these lines.
```ts
  const narration = result.value.narration.trim();
  const soft = softProblems(narration, brief, exampleVocabulary((brief.prompt ?? DEFAULT_PROMPT).examples));
  if (result.value.cutFrom !== null) {
    soft.unshift(
      `the answer had ${result.value.cutFrom} characters; it was cut after the last whole sentence that fits ${brief.maxChars}`,
    );
  }
```

**Change 4:**
Identifier: the line `    soft: softProblems(narration, brief, exampleVocabulary(prompt.examples)),`
Instruction: replace it with:
```ts
    soft,
```

**Verify:** `npx tsc --noEmit` → no output, exit 0. If `tsc` reports that `prompt` is declared but never used in `generateNarration`, delete the line `  const prompt = brief.prompt ?? DEFAULT_PROMPT;` inside `generateNarration` only (not the one inside `observeFacts`) and run `npx tsc --noEmit` again. Then `npx vitest run tests/ai-narration.test.ts tests/ai-eval.test.ts tests/narrate.test.ts tests/narrate-rewrite.test.ts tests/narrate-reasoning.test.ts`. If a test fails because an over-long answer made of several sentences is now cut instead of retried (a test about "too long" with `attempts` 2), STOP and paste the test name and the output: that test then needs an over-long answer that is one single sentence.

---

## Prompt 3: tests/ai-trim.test.ts

**Context:** Tests for `trimToSentences` and for the code rule.
**Target File:** `tests/ai-trim.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { hardProblems, trimToSentences } from '../src/ai/checks';

const A = 'We open the date picker and choose a custom range for September.';
const B =
  'This lets us compare how the metrics changed against the previous period, spot SEO trends early, and decide which pages deserve new content or a quick refresh before the next reporting cycle.';

describe('trimToSentences', () => {
  it('keeps whole sentences that fit, and gives up when none fits or nothing is too long', () => {
    expect(trimToSentences(`${A} ${B}`, 100, 30)).toBe(A);
    expect(trimToSentences(`${A} ${B}`, 300, 30)).toBeNull();
    expect(trimToSentences(`${A} ${B}`, 60, 30)).toBeNull();
    expect(trimToSentences(B, 100, 30)).toBeNull();
    expect(trimToSentences(`${A} ${B}`, 100, 80)).toBeNull();
    expect(trimToSentences('Version 2.5% is up. And that is good for everyone watching this demo today.', 30, 10)).toBe(
      'Version 2.5% is up.',
    );
  });
});

describe('code rule', () => {
  const rules = { minChars: 30, maxChars: 220 };

  it('allows the plain word selector but still flags code talk', () => {
    expect(hardProblems('We open the date selector to define a timeframe for the report.', rules)).toEqual([]);
    for (const bad of [
      'We click the CSS selector for the button and apply it.',
      'We click the locator for the date range button and apply it.',
      'We open .btn-ghost and then apply the date range to the report.',
    ]) {
      expect(hardProblems(bad, rules).join(' ')).toContain('must not mention code');
    }
  });
});
```

**Verify:** `npx vitest run tests/ai-trim.test.ts` → `2 passed`.

---

## Prompt 4: tests/narrate-trim.test.ts

**Context:** `narrate` accepts a two-sentence answer that is too long, writes only the first sentence and reports it.
**Target File:** `tests/narrate-trim.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { specHashOf } from '../src/spec-hash';
import { narrateDemo } from '../src/stages/narrate';

const A = 'We open the date picker and choose a custom range for September.';
const B =
  'This lets us compare how the metrics changed against the previous period, spot SEO trends early, and decide which pages deserve new content or a quick refresh before the next reporting cycle.';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', null, { ai: 'Show the dates' });",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class LongClient implements LlmClient {
  calls = 0;
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    this.calls++;
    return { content: JSON.stringify({ narration: `${A} ${B}` }), completionTokens: 60 };
  }
}

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-trim-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  const spec = path.join(specDir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'observe', '00-one.txt'), 'Report\nAdd');
  fs.writeFileSync(path.join(dir, 'observe', '01-end.txt'), 'Report\nAdded');
  const state = (index: number, label: string, name: string) => ({
    index,
    label,
    url: 'http://x/',
    title: 'T',
    screenshot: null,
    text: `observe/${name}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, {
    version: 1,
    specHash: specHashOf(spec),
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'end', '01-end')],
    scenes: [{ id: 'one', order: 0, narration: null, caption: null, ai: { hint: 'Show the dates' }, before: 0, after: 1 }],
  });
  return root;
}

describe('narrate with an over-long answer', () => {
  it('cuts it after the last whole sentence that fits, asks only once and says so', async () => {
    const client = new LongClient();
    const result = await narrateDemo('demo-a', { root: makeRoot(), config: resolveConfig({}), dryRun: true, client });
    expect(`${A} ${B}`.length).toBeGreaterThan(220);
    expect(client.calls).toBe(1);
    expect(result.rows[0].status).toBe('dry-run');
    expect(result.rows[0].samples).toEqual([A]);
    expect(result.rows[0].soft.join(' ')).toContain('cut after the last whole sentence that fits 220');
  });
});
```

**Verify:** `npx vitest run tests/narrate-trim.test.ts` → `1 passed`.

---

## Prompt 5: docs/ai.md

**Context:** Document the cut and the code rule. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the paragraph that starts `The tool rejects (and asks the model again about) narrations`
Instruction: add this paragraph directly after it (leave a blank line between).
```markdown
A narration that is too long is not always rejected: when it starts with whole sentences that fit `maxChars`, it is cut after the last whole sentence that fits and a `soft:` note says so (a small model cannot count characters, so asking again rarely helps). If not even the first sentence fits, or what is left is shorter than `minChars`, the model is asked again. The code rule flags `css selector`, `locator`, `nth-child`, `div`, `.class-names` and the characters `{ } < > => ::`; the plain word "selector" is allowed. A style can carry its own limits, for example `styles: { walkthrough: { text: '...', maxChars: 300 } }`.
```

**Verify:** `grep -n "cut after the last whole sentence" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With the earlier fixes applied, the totals are 84 test files and 450 tests (447 + 2 + 1).
2. In `demos/gsc-demo/demo.config.ts` give the style its own limit (the style text stays as it is):
```ts
styles: {
  walkthrough: { text: '<your walkthrough text>', maxChars: 300 },
},
```
3. `node bin/pdg.js narrate gsc-demo --rewrite --samples 3`: all six scenes should now produce text; scenes that were cut show a `soft:` line.
4. If the narrations read well: `node bin/pdg.js narrate gsc-demo --rewrite` (writes into the spec, check `git diff`), then `node bin/pdg.js run gsc-demo --draft` for the draft video, and send me what you think of it next to your manual version.
