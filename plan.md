# prd-demo-gen — AI-5-fixes-1

**What your `propose gsc-propose --dry-run` showed.** Compared with your manual markers, the proposal starts scenes at steps 1, 9, 13, 18, 23 and 33, which are exactly your `dates-intro`, `grouping-intro`, `pages-intro`, `queries-intro`, `top-queries` and `countries-intro`. It adds three scenes you did not want, each a small split of a bigger one: `enable-comparison` (step 7, part of the dates scene), `clear-queries-filter` (step 29, part of the filter scene) and `close-notification` (step 31, two steps).

**Why raising `minStatements` does not help yet.** The repair code drops a scene that starts too close to the one before it. With `minStatements: 3` it would drop `toggle-aggregation` (step 9, a good scene) because `enable-comparison` before it is only two steps long, and keep the small one. The rule has to be the other way round: a scene that is too short (counted to the start of the next scene) is merged into its neighbour by dropping its own start. I simulated your nine proposals with the new rule: with `minStatements: 3` the result is exactly your six manual boundaries (1, 9, 13, 18, 23, 33); with 2 all nine stay.

**Changes**
1. **Merge too-short scenes** (`src/ai/propose.ts`): a scene whose length (steps up to the next scene, the next existing marker or the end) is below `minStatements` loses its own start, so it becomes part of the previous scene. If it is the first scene, the next scene is dropped instead, so that the first scene absorbs it. One remaining scene is never dropped. A proposal right after an existing marker is still dropped when that marker's scene would be too short.
2. **Readable steps for the model:** a quoted string of 30 or more characters that looks like a CSS selector (contains `>`, `[` or `:nth-`) is shown as `(a page element)` in the list the model reads (`click element "div:nth-child(19) > .card > ..."` becomes `click element (a page element)`). `pdg outline` is unchanged.
3. **Shorter hints:** the default prompt asks for a short phrase of at most 12 words that says what the scene shows ("Compare the metrics with the previous period"), not "The user ...". The hint becomes the `Goal` line of the narration prompt, so a clean phrase works better there.

**What to do in your config after applying this:** `ai: { propose: { minStatements: 3 } }`. The default stays 2 until we have seen more demos.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/ai/propose.ts

**Context:** Three edits. (1) The scene filter and the new merge loop replace the old "too close" checks. The filter now only drops a scene at an existing marker, a second scene at the same step, and a scene right after an existing marker when that marker's own scene would have fewer than `minStatements` steps; then the merge loop applies the rule described above. (2) A new exported `plainSummary`. (3) The outline text uses it.
**Target File:** `src/ai/propose.ts` (edit)

**Change 1:**
Identifier: the block that starts with the line `  const kept: RawScene[] = [];` and ends with the lines `    kept.push(r);` and `  }` (the closing brace of its `for` loop; the block contains the checks `markerAt.has(r.start)`, `kept[kept.length - 1].start === r.start`, `previousMarker`, `previousKept` and `nextMarker`)
Instruction: replace the whole block with exactly this.
```ts
  const kept: RawScene[] = [];
  for (const r of sorted) {
    if (markerAt.has(r.start)) {
      notes.push(`scene "${r.id}" dropped: a scene already starts at step ${r.start}`);
      continue;
    }
    if (kept.length > 0 && kept[kept.length - 1].start === r.start) {
      notes.push(`scene "${r.id}" dropped: another scene starts at step ${r.start}`);
      continue;
    }
    const previousMarker = markers.filter((m) => m < r.start).pop();
    if (previousMarker !== undefined && !kept.some((k) => k.start > previousMarker)) {
      const steps = r.start - previousMarker - 1;
      if (steps < limits.minStatements) {
        notes.push(`scene "${r.id}" dropped: fewer than ${limits.minStatements} steps since the scene at step ${previousMarker}`);
        continue;
      }
    }
    kept.push(r);
  }

  for (let again = true; again && kept.length > 1; ) {
    again = false;
    for (let i = 0; i < kept.length; i++) {
      const nextMarker = markers.find((m) => m > kept[i].start);
      const end = Math.min(i + 1 < kept.length ? kept[i + 1].start : usable, nextMarker ?? usable);
      if (end - kept[i].start >= limits.minStatements) continue;
      const hasPrevious = i > 0 || markers.some((m) => m < kept[i].start);
      const drop = !hasPrevious && i + 1 < kept.length ? i + 1 : i;
      notes.push(
        `scene "${kept[drop].id}" dropped: a scene with fewer than ${limits.minStatements} steps is merged into its neighbour`,
      );
      kept.splice(drop, 1);
      again = true;
      break;
    }
  }
```

**Change 2:**
Identifier: the line `export function proposeVars(config: Config, items: OutlineItem[]): Record<string, string> {`
Instruction: insert this block directly BEFORE that line (leave a blank line between).
```ts
export function plainSummary(summary: string): string {
  return summary.replace(/"([^"]{30,})"/g, (match, inner: string) => (/[>[]|:nth-/.test(inner) ? '(a page element)' : match));
}
```

**Change 3:**
Identifier: the line ``    .map((item) => (item.kind === 'marker' ? `[${item.index}] (scene "${item.markerId}" starts here)` : `[${item.index}] ${item.summary}`))``
Instruction: replace it with:
```ts
    .map((item) => (item.kind === 'marker' ? `[${item.index}] (scene "${item.markerId}" starts here)` : `[${item.index}] ${plainSummary(item.summary)}`))
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-propose.test.ts tests/propose.test.ts` → `10 passed` (the existing tests keep their expectations).

---

## Prompt 2: tests/ai-propose-merge.test.ts

**Context:** Tests for the merge rule (with the nine proposals of your GSC run) and for `plainSummary`.
**Target File:** `tests/ai-propose-merge.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { OutlineItem } from '../src/ast/outline';
import { normalizeScenes, plainSummary, proposeVars } from '../src/ai/propose';
import { resolveConfig } from '../src/schemas/index';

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

// 0 = open, 1..38 = steps, 39 = the closing demo.end()
const LONG: OutlineItem[] = Array.from({ length: 40 }, (_, i) =>
  item(i, i === 39 ? 'await demo.end();' : i === 0 ? 'open "http://x/"' : `click button "S${i}"`),
);

const NINE = [1, 7, 9, 13, 18, 23, 29, 31, 33].map((start, i) => ({ start, id: `s${i + 1}`, hint: `h${i + 1}` }));

describe('merging scenes that are too short', () => {
  it('turns the nine proposals of the GSC run into six scenes with minStatements 3, and keeps nine with 2', () => {
    const three = normalizeScenes(NINE, LONG, { maxScenes: 12, minStatements: 3 });
    expect(three.scenes.map((s) => s.insertBefore)).toEqual([1, 9, 13, 18, 23, 33]);
    expect(three.scenes.map((s) => s.id)).toEqual(['s1', 's3', 's4', 's5', 's6', 's9']);
    expect(three.notes).toHaveLength(3);
    const two = normalizeScenes(NINE, LONG, { maxScenes: 12, minStatements: 2 });
    expect(two.scenes.map((s) => s.insertBefore)).toEqual([1, 7, 9, 13, 18, 23, 29, 31, 33]);
  });

  it('a first scene that is too short absorbs the next scene', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: 'A.' },
        { start: 2, id: 'b', hint: 'B.' },
        { start: 6, id: 'c', hint: 'C.' },
      ],
      LONG,
      { maxScenes: 12, minStatements: 3 },
    );
    expect(result.scenes.map((s) => [s.insertBefore, s.id])).toEqual([
      [1, 'a'],
      [6, 'c'],
    ]);
    expect(result.notes.join(' ')).toContain('scene "b" dropped');
  });

  it('a last scene that is too short is merged into the one before it', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: 'A.' },
        { start: 38, id: 'b', hint: 'B.' },
      ],
      LONG,
      { maxScenes: 12, minStatements: 3 },
    );
    expect(result.scenes.map((s) => s.id)).toEqual(['a']);
  });

  it('keeps a single scene even when it is short', () => {
    const tiny = [item(0, 'open "http://x/"'), item(1, 'click button "A"'), item(2, 'await demo.end();')];
    const result = normalizeScenes([{ start: 1, id: 'a', hint: 'A.' }], tiny, { maxScenes: 12, minStatements: 2 });
    expect(result.scenes).toEqual([{ insertBefore: 1, id: 'a', hint: 'A.' }]);
  });

  it('drops a scene right after an existing marker when the marker scene would be too short', () => {
    const items = [
      item(0, 'open "http://x/"'),
      item(1, 'click button "A"'),
      item(2, 'click button "B"'),
      item(3, '', 'm'),
      item(4, 'click button "C"'),
      item(5, 'await demo.end();'),
    ];
    const result = normalizeScenes([{ start: 4, id: 'x', hint: 'X.' }], items, { maxScenes: 12, minStatements: 2 });
    expect(result.scenes).toEqual([]);
    expect(result.notes.join(' ')).toContain('since the scene at step 3');
  });
});

describe('plainSummary', () => {
  it('hides long CSS selectors but keeps ordinary long text', () => {
    expect(plainSummary('click element "div:nth-child(19) > .card > .flex.items-center > .btn"')).toBe(
      'click element (a page element)',
    );
    const ordinary = 'fill field "x" with "this is an ordinary sentence of text"';
    expect(plainSummary(ordinary)).toBe(ordinary);
    expect(plainSummary('click button "Apply"')).toBe('click button "Apply"');
  });

  it('is used in the list the model reads', () => {
    const items = [
      item(0, 'open "http://x/"'),
      item(1, 'click element "div:nth-child(19) > .card > .flex.items-center > .btn"'),
      item(2, 'await demo.end();'),
    ];
    expect(proposeVars(resolveConfig({}), items).outline).toBe('[0] open "http://x/"\n[1] click element (a page element)');
  });
});
```

**Verify:** `npx vitest run tests/ai-propose-merge.test.ts` → `7 passed`.

---

## Prompt 3: src/schemas/prompt-defaults.ts

**Context:** The hint rule of the default propose prompt: a short phrase, not "The user ...". One edit.
**Target File:** `src/schemas/prompt-defaults.ts` (edit)

**Change 1:**
Identifier: the line that starts `  '- "hint" is one plain sentence about what the scene shows the viewer and why it matters.`
Instruction: replace that whole line with:
```ts
  '- "hint" is a short phrase of at most 12 words that says what the scene shows, for example "Compare the metrics with the previous period". Do not start it with "The user". Do not list button labels and do not mention code.',
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `node bin/pdg.js config-docs > docs/config-reference.md` and then `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → all pass (the reference only shows the number of lines of an array, so it normally does not change).

---

## Prompt 4: docs/ai.md

**Context:** The paragraph about `propose` now describes the merge rule. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the text `scenes with fewer than `minStatements` steps are dropped,` (inside the paragraph that starts `A small model cannot be trusted with numbers`)
Instruction: replace that text with:
```markdown
a scene with fewer than `minStatements` steps is merged into its neighbour (its start is dropped; a first scene absorbs the next one instead),
```

**Change 2:**
Identifier: the sentence ending the same paragraph: `Review the result with `git diff` after `--apply`.`
Instruction: replace it with:
```markdown
`ai.propose.minStatements` is the main knob for how finely the demo is split: a higher value gives fewer, longer scenes (default 2). Review the result with `git diff` after `--apply`.
```

**Verify:** `grep -n "merged into its neighbour" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-5 applied, the totals are 88 test files and 471 tests (464 + 7).
2. In `demos/gsc-propose/demo.config.ts` add `propose: { minStatements: 3 }` inside `ai`, then:
```
node bin/pdg.js propose gsc-propose --dry-run
```
   Expected: six scenes at steps 1, 9, 13, 18, 23 and 33 (your manual boundaries), with `note:` lines for the three merged scenes, and no selector text in the hints.
3. If it looks right: `node bin/pdg.js propose gsc-propose --apply`, then `node bin/pdg.js narrate gsc-propose --samples 3` and compare with your manual narrations.
4. Tell me how long `propose` took.
