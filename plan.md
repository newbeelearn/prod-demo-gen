# prd-demo-gen — AI-5-fixes-2

**Why:** `propose gsc-propose --dry-run` failed three times with `no usable scene: every start was out of range or too close to another scene` while the answer began with `"start": 0, "id": "open-application"`. I replayed model-like answers against the code here (the AI-5 code with AI-5-fixes-1 applied): a first scene at step 0 is moved to step 1 and kept, so the result can only be empty when every proposed start is out of range, or when the spec already contains scene markers that make every proposal redundant. The second case fits an answer that starts with an "open application" scene at step 0: `gsc-propose` probably already has markers (for example from a `propose --apply`). Please check: `grep -c "demo.scene" demos/gsc-propose/gsc-propose.spec.ts` (0 means no markers).

Two defects either way:
1. **The message does not say why.** It does not name the starts the model gave or the valid range, so neither you nor the model can correct anything. The retry message now says `you proposed the starts 0, 99, but a start must be one of the step numbers in square brackets from 1 to 38`, followed by the notes of the repairs.
2. **A spec that already has scenes is an error.** When markers exist and every proposal is redundant, "no new scenes" is a correct answer, not a failure. It is now returned as an empty proposal without asking again; nothing is written; the output says `no new scenes were proposed; nothing was written` and shows the notes. The model is still asked again when the spec has no markers and nothing usable is left.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/ai/propose.ts

**Context:** Two edits. (1) A new exported `stepRange(items)` returning the first and the last valid start. (2) The validation in `generateProposal`: the transform also keeps the starts the model proposed; the "nothing usable" error is raised only when the spec has no scene markers, and its message names the proposed starts, the valid range and the notes.
**Target File:** `src/ai/propose.ts` (edit)

**Change 1:**
Identifier: the line `export function plainSummary(summary: string): string {`
Instruction: insert this block directly BEFORE that line (leave a blank line between).
```ts
export function stepRange(items: OutlineItem[]): [number, number] {
  const usable = usableCount(items);
  return [firstStep(items, usable), Math.max(usable - 1, 0)];
}
```

**Change 2:**
Identifier: the block that starts with the line `  const validating = z` inside `generateProposal` and ends with the line `    });` that closes the `superRefine` call (it contains the text `no usable scene: every start was out of range or too close to another scene`)
Instruction: replace the whole block with exactly this.
```ts
  const existing = items.filter((item) => item.kind === 'marker').length;
  const [firstStart, lastStart] = stepRange(items);
  const validating = z
    .object({ scenes: z.array(z.object({ start: z.number(), id: z.string(), hint: z.string() })) })
    .transform((raw) => ({ ...normalizeScenes(raw.scenes, items, limits), proposed: raw.scenes.map((s) => s.start) }))
    .superRefine((value, ctx) => {
      if (value.scenes.length === 0 && existing === 0) {
        const notes = value.notes.length > 0 ? ` (${value.notes.join('; ')})` : '';
        ctx.addIssue({
          code: 'custom',
          message: `no usable scene: you proposed the starts ${value.proposed.join(', ') || '(none)'}, but a start must be one of the step numbers in square brackets from ${firstStart} to ${lastStart}${notes}`,
          path: ['scenes'],
        });
      }
    });
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-propose.test.ts tests/ai-propose-merge.test.ts tests/propose.test.ts` → `20 passed`. If the test "builds the prompts from the settings and asks again when nothing usable is left" fails because it expects the old message text `no usable scene`, STOP and paste the output (the new text still starts with `no usable scene`, so it should pass).

---

## Prompt 2: src/stages/propose.ts

**Context:** An empty proposal writes no file and prints a clear line. Two edits.
**Target File:** `src/stages/propose.ts` (edit)

**Change 1:**
Identifier: the line `  if (opts.dryRun !== true) {`
Instruction: replace it with:
```ts
  if (opts.dryRun !== true && proposal.scenes.length > 0) {
```

**Change 2:**
Identifier: the line `  if (result.applied > 0) {`
Instruction: replace it with these lines.
```ts
  if (result.scenes.length === 0) {
    lines.push('no new scenes were proposed; nothing was written');
  } else if (result.applied > 0) {
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/propose.test.ts` → `3 passed`.

---

## Prompt 3: tests/ai-propose-empty.test.ts

**Context:** Tests for the two behaviours.
**Target File:** `tests/ai-propose-empty.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { OutlineItem } from '../src/ast/outline';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { generateProposal } from '../src/ai/propose';
import { buildDir } from '../src/io';
import { resolveConfig } from '../src/schemas/index';
import { formatPropose, proposeDemo } from '../src/stages/propose';

function item(index: number, summary: string, markerId: string | null = null): OutlineItem {
  return {
    index,
    line: index + 4,
    kind: markerId !== null ? 'marker' : 'statement',
    markerId,
    text: summary,
    summary: markerId !== null ? `marker "${markerId}"` : summary,
    hash: `h${index}`,
    anchor: `1:h${index}`,
  };
}

const PLAIN: OutlineItem[] = [
  item(0, 'open "http://x/"'),
  item(1, 'click button "A"'),
  item(2, 'click button "B"'),
  item(3, 'click button "C"'),
  item(4, 'click button "D"'),
  item(5, 'click button "E"'),
  item(6, 'click button "F"'),
  item(7, 'await demo.end();'),
];

const WITH_MARKER: OutlineItem[] = [
  item(0, 'open "http://x/"'),
  item(1, 'click button "A"'),
  item(2, 'click button "B"'),
  item(3, '', 'dates'),
  item(4, 'click button "C"'),
  item(5, 'click button "D"'),
  item(6, 'await demo.end();'),
];

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 10 };
  }
}

describe('empty proposals', () => {
  it('a spec that already has scenes may end with no new scenes, without asking again', async () => {
    const client = new ScriptedClient([{ scenes: [{ start: 3, id: 'x', hint: 'X.' }] }]);
    const proposal = await generateProposal(client, resolveConfig({}), WITH_MARKER);
    expect(proposal.scenes).toEqual([]);
    expect(proposal.attempts).toBe(1);
    expect(proposal.notes.join(' ')).toContain('a scene already starts at step 3');
  });

  it('without scenes in the spec an unusable answer is sent back with the valid range', async () => {
    const client = new ScriptedClient([
      { scenes: [{ start: 99, id: 'nope', hint: 'Nothing.' }] },
      { scenes: [{ start: 1, id: 'pick', hint: 'Pick.' }] },
    ]);
    const proposal = await generateProposal(client, resolveConfig({}), PLAIN);
    expect(proposal.attempts).toBe(2);
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('you proposed the starts 99');
    expect(String(last.content)).toContain('from 1 to 6');
  });

  it('the stage writes nothing and says so when no new scene is proposed', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-propose-empty-'));
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'demo-a.spec.ts'),
      [
        "import { test, expect } from '../../src/demo-fixture';",
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.goto('http://localhost/app');",
        "  await demo.scene('dates', null, { ai: 'Choose the dates.' });",
        "  await page.getByRole('button', { name: 'Apply' }).click();",
        "  await page.getByRole('button', { name: 'Clear' }).click();",
        '  await demo.end();',
        '});',
        '',
      ].join('\n'),
    );
    const client = new ScriptedClient([{ scenes: [{ start: 1, id: 'again', hint: 'Again.' }] }]);
    const result = await proposeDemo('demo-a', { root, config: resolveConfig({}), client, apply: true });
    expect(result.scenes).toEqual([]);
    expect(result.file).toBeNull();
    expect(fs.existsSync(path.join(buildDir('demo-a', root), 'proposal.json'))).toBe(false);
    expect(formatPropose(result)).toContain('no new scenes were proposed; nothing was written');
  });
});
```

**Verify:** `npx vitest run tests/ai-propose-empty.test.ts` → `3 passed`.

---

## Prompt 4: docs/ai.md

**Context:** One sentence in the `propose` section. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the sentence `The model is asked again only when nothing usable is left.`
Instruction: replace it with:
```markdown
The model is asked again only when nothing usable is left, and the question names the starts it gave and the valid range; when the spec already has scenes, "no new scenes were proposed" is a valid result and nothing is written.
```

**Verify:** `grep -n "no new scenes were proposed" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-5 and AI-5-fixes-1 applied, the totals are 89 test files and 474 tests (471 + 3).
2. Check whether `gsc-propose` still has markers: `grep -c "demo.scene" demos/gsc-propose/gsc-propose.spec.ts`. If it is not 0, make a clean copy again:
```
grep -v "demo.scene" demos/gsc-demo/gsc-demo.spec.ts > demos/gsc-propose/gsc-propose.spec.ts
```
3. `node bin/pdg.js propose gsc-propose --dry-run` with `propose: { minStatements: 3 }` in its `ai` config. Paste the output; if it fails again the message now names the starts the model gave and the valid range.
