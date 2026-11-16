# prd-demo-gen — AI-9 (author-probe: the model names targets, the tool finds and runs them)

**What your four runs showed**
- **Run 1 (numbers, no plan):** the first decision had only **6 of 233** elements in view, and the first of them was a button without a name; the model clicked "element 1" in nearly every step, and its reasons ("type tool into the Search Pages box") did not match the action. The element it needed, the Search Pages field, was not among the six (it is further down the page, and the page may not have finished loading after 1.5 s).
- **Run 2 (numbers + plan):** the plan the model wrote was good ("Type tool into the Search Pages box", "Click the Apply button"), but at every step the model still picked a wrong number (a nameless button, a list, a combobox). So **writing a plan in words works, picking a number from a list does not**; that is what a 2B model cannot do reliably.
- **Runs 3 and 4 (screenshot, numbered boxes):** the choices were not better, the prompt grew to about 1400 tokens, and `step-01.jpg` has no red numbers. From the output I cannot tell why the numbers are missing (the elements may have had no box, or the app draws an open dialog in the browser's top layer, which hides an ordinary overlay). Since numbers are not needed by the new design, the overlay is removed instead of repaired.

**The new design: plan and resolve.** The model never picks a number or a reference again.
1. **What the model sees:** a list of element names with their role (`button "Apply"`, `textbox "Search Pages..." = "tool"`, `checkbox "Compare previous" [checked]`). The list contains **all** elements of the page that have a name (also those below the fold; nameless buttons are left out), the ones that share words with the goal first, those in the visible part get a small bonus, at most `ai.author.maxElements` (40).
2. **What the model answers:** the next 1 to 4 steps in words, as JSON: `{"done": false, "steps": [{"action": "fill", "target": "Search Pages", "value": "tool"}, {"action": "press", "target": "Search Pages", "value": "Enter"}], "reason": "..."}`. `target` is a name copied from the list; the tool does not need it to be exact.
3. **The tool resolves each target** to an element on the **current** page: exact name (a trailing `...` is ignored) beats a name that contains the target or the other way round (so "Search Pages box" finds "Search Pages..."), then shared words; only elements the action fits are considered (`fill` needs a text field, `check` a checkbox); a role word in the target ("Apply button") and being visible are small bonuses; the best match wins and the output says when several fit equally. No match: the step is `unresolved`.
4. **Hard rules with retries:** the first step must resolve on the current page (otherwise the model is asked again with the real names that fit); `fill`, `select` and `press` need a value; at most 4 steps; `done true` ends. Later steps may refer to elements that only appear after the earlier steps (a menu that opens), so they are not checked in advance.
5. **The loop:** the tool runs the steps of one answer in order, taking a new snapshot after each; when a step cannot be resolved, is blocked, repeats, or fails, the round ends, the reason goes into the history, and the model is asked again. It stops at `done`, at the step limit, when the page leaves the site, or after three such problems in a row. An action done twice in the last four steps is refused (toggle loops), and the destructive-word guard (`ai.author.blockWords`) is unchanged.
6. **Vision is kept in its simple form:** `--vision screenshot` attaches a JPEG of the viewport to the question (`.build/author-probe/ask-NN.jpg`). Numbered boxes (`marks`) and the separate plan call are gone.
7. **The page is given time to settle:** after opening and after each action the browser waits `ai.author.settleMs`, then until two snapshots in a row are identical (up to 6 s). The details file now also keeps the first 60 lines of the raw snapshot (`firstSnapshot`), so that we can see what the page looked like to the tool.

**What to expect honestly:** this removes the part the model failed at (choosing by number among many items) and keeps what it did well (naming things in words). It may still fail where the plan needs knowledge the page does not show. If it does, the same code runs with a bigger text model through `ai.author.role: 'implementer'`.

**Settings (all tunable):** `ai.prompt.authorSystem`, `ai.prompt.author` (placeholders `{{product}}`, `{{goal}}`, `{{title}}`, `{{url}}`, `{{view}}`, `{{history}}`, `{{elements}}`), `ai.author.role`, `maxElements`, `settleMs`, `maxSteps`, `blockWords`, `vision` (`off` or `screenshot`), `imageQuality`. The settings `ai.author.plan`, `ai.prompt.authorPlanSystem` and `ai.prompt.authorPlan` are removed.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File (Prompt 5 deletes six files).
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Playwright 1.64.1 is already installed.

Prompts must be run in order. Between Prompt 2 and Prompt 4 the settings-documentation tests are expected to fail; they pass again after Prompt 4. Between Prompt 5 and Prompt 14 `tsc` and some author tests fail until all author files are replaced; run the full suite only at the end.

---

## Prompt 1: src/schemas/prompt-defaults.ts

**Context:** New texts for the author prompts (the model names targets) and removal of the two plan prompts. Four edits.
**Target File:** `src/schemas/prompt-defaults.ts` (edit)

**Change 1:**
Identifier: the whole block `export const DEFAULT_AUTHOR_SYSTEM: string[] = [ ... ];`
Instruction: replace the whole block with exactly this.
```ts
export const DEFAULT_AUTHOR_SYSTEM: string[] = [
  'You operate a web page to reach a goal. You see the elements you can use.',
  'Rules:',
  '- Answer with the next 1 to 4 steps, in order. Each step is one action on one element.',
  '- "action" is one of: click, fill, press, select, check.',
  '- "target" is the name of the element, copied from the list (for example Search Pages... or Apply).',
  '- fill and select need a "value" (the text to type, or the option to pick). press needs a "value" with a key name such as Enter. The other actions use an empty value.',
  '- Do not repeat steps that are already done. Use only elements from the list.',
  '- When the whole goal is reached, answer with done true and no steps.',
  'Answer with a JSON object: {"done": false, "steps": [{"action": "<action>", "target": "<name>", "value": "<text>"}], "reason": "<short reason>"}',
];
```

**Change 2:**
Identifier: the whole block `export const DEFAULT_AUTHOR_PROMPT: string[] = [ ... ];`
Instruction: replace the whole block with exactly this.
```ts
export const DEFAULT_AUTHOR_PROMPT: string[] = [
  '{{product}}',
  'Goal: {{goal}}',
  'Page: {{title}} ({{url}})',
  '{{view}}',
  '',
  '{{history}}',
  '',
  'Elements you can use (copy the name exactly):',
  '{{elements}}',
  '',
  'What are the next steps?',
];
```

**Change 3:**
Identifier: the whole block `export const DEFAULT_AUTHOR_PLAN_SYSTEM: string[] = [ ... ];`
Instruction: delete the whole block, including the blank line after it.

**Change 4:**
Identifier: the whole block `export const DEFAULT_AUTHOR_PLAN_PROMPT: string[] = [ ... ];`
Instruction: delete the whole block, including the blank line after it.

**Verify:** `npx tsc --noEmit` → may report that `DEFAULT_AUTHOR_PLAN_PROMPT` and `DEFAULT_AUTHOR_PLAN_SYSTEM` are missing in `src/schemas/config.ts`; that is fixed by the next prompt.

---

## Prompt 2: src/schemas/config.ts

**Context:** Remove the plan settings and the `marks` mode. Five edits.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: inside the import from `'./prompt-defaults'`, the two lines `  DEFAULT_AUTHOR_PLAN_PROMPT,` and `  DEFAULT_AUTHOR_PLAN_SYSTEM,`
Instruction: delete both lines.

**Change 2:**
Identifier: inside `PromptSchema`, the line `  authorPlanSystem: z.array(z.string()).default(DEFAULT_AUTHOR_PLAN_SYSTEM),`
Instruction: delete the line.

**Change 3:**
Identifier: inside `PromptSchema`, the line `  authorPlan: z.array(z.string()).default(DEFAULT_AUTHOR_PLAN_PROMPT),`
Instruction: delete the line.

**Change 4:**
Identifier: inside the `author` object of `AiSchema`, the line `      plan: z.boolean().default(true),`
Instruction: delete the line.

**Change 5:**
Identifier: inside the `author` object of `AiSchema`, the line `      vision: z.enum(['off', 'screenshot', 'marks']).default('off'),`
Instruction: replace it with:
```ts
      vision: z.enum(['off', 'screenshot']).default('off'),
```

**Verify:**
```
npx tsc --noEmit
node -e "require('tsx/cjs'); const {resolveConfig}=require('./src/schemas/index'); const a=resolveConfig({}).ai; console.log(a.author.maxElements, a.author.vision, a.author.imageQuality, a.author.plan, a.prompt.authorSystem.length, a.prompt.author.length, a.prompt.authorPlan)"
```
Expected: `tsc` no output; `40 off 60 undefined 9 11 undefined`

---

## Prompt 3: src/config-docs.ts

**Context:** Remove the documentation of the removed settings and update four entries. Seven edits.
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: the line that starts `  'ai.prompt.authorPlanSystem':`
Instruction: delete the line.

**Change 2:**
Identifier: the line that starts `  'ai.prompt.authorPlan':`
Instruction: delete the line.

**Change 3:**
Identifier: the line that starts `  'ai.author.plan':`
Instruction: delete the line.

**Change 4:**
Identifier: the line that starts `  'ai.prompt.author':`
Instruction: replace that whole line with:
```ts
  'ai.prompt.author': 'message of pdg author-probe, one line per element; placeholders: {{product}} {{goal}} {{title}} {{url}} {{view}} {{history}} {{elements}} (empty ones disappear)',
```

**Change 5:**
Identifier: the line that starts `  'ai.author.maxElements':`
Instruction: replace that whole line with:
```ts
  'ai.author.maxElements': 'most elements listed to the model in one step; all named elements of the page are candidates, the ones that fit the goal best come first, those in the visible part get a small bonus',
```

**Change 6:**
Identifier: the line that starts `  'ai.author.settleMs':`
Instruction: replace that whole line with:
```ts
  'ai.author.settleMs': 'milliseconds to wait after opening the page and after each action; then it waits (up to 6 seconds) until the page stops changing',
```

**Change 7:**
Identifier: the line that starts `  'ai.author.vision':`
Instruction: replace that whole line with:
```ts
  'ai.author.vision': 'give the model a screenshot of the page at every step: off (default) or screenshot; needs a model that accepts images',
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: docs/config-reference.md

**Context:** Generated file. Do not type it by hand.
**Target File:** `docs/config-reference.md` (generated)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
node bin/pdg.js config-docs > docs/config-reference.md
```

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → all pass; `grep -c "ai.author" docs/config-reference.md` prints `7`.

---

## Prompt 5: delete the files of the old design

**Context:** The number-based decision, the candidate list and the plan call are replaced by the new files of the next prompts.
**Target File:** six files (deleted)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
rm src/author/candidates.ts src/author/plan.ts src/author/decide.ts tests/author-candidates.test.ts tests/author-plan.test.ts tests/author-decide.test.ts
```

**Verify:** `ls src/author` lists `browser.ts  page.ts  snapshot.ts  statement.ts` (the new files follow).

---

## Prompt 6: src/author/vocabulary.ts

**Context:** What the model sees. `buildVocabulary` takes every element that has a reference and a name (`isUsable`), ranks them by `relevance` to the goal (and the last history lines; the visible part of the page gets a small bonus), keeps the first `maxElements`, and writes one line each (`describeElement`: role, name, flags such as `[checked]`, a value as `= "..."`, long names shortened) plus a note with the number of elements left out; `total`, `visible` and `shown` are counted for the output.
**Target File:** `src/author/vocabulary.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { FLAGS, isVisible, type SnapshotEntry } from './snapshot';

export interface VocabularyView {
  text: string;
  entries: SnapshotEntry[];
  total: number;
  visible: number;
  shown: number;
}

const FILL_WORDS = ['type', 'search', 'enter', 'write', 'fill', 'find', 'filter', 'name'];
const CHECK_WORDS = ['check', 'enable', 'toggle', 'compare', 'turn'];

function stem(word: string): string {
  return word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
}

export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).map(stem);
}

export function relevance(entry: SnapshotEntry, goalWords: Set<string>): number {
  const words = new Set(wordsOf(`${entry.name} ${entry.value ?? ''}`));
  let score = 0;
  for (const word of words) if (goalWords.has(word)) score += 2;
  if (['textbox', 'searchbox', 'combobox'].includes(entry.role) && FILL_WORDS.some((w) => goalWords.has(w))) score += 1;
  if (['checkbox', 'switch'].includes(entry.role) && CHECK_WORDS.some((w) => goalWords.has(w))) score += 1;
  return score;
}

export function isUsable(entry: SnapshotEntry): boolean {
  return entry.ref !== null && entry.name.trim() !== '';
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function describeElement(entry: SnapshotEntry): string {
  const name = entry.name === '' ? '' : ` "${shorten(entry.name, 80)}"`;
  const flags = entry.attrs.filter((a) => FLAGS.includes(a)).map((a) => ` [${a}]`).join('');
  const value = entry.value !== null && entry.value !== '' ? ` = "${shorten(entry.value, 60)}"` : '';
  return `${entry.role}${name}${flags}${value}`;
}

export function buildVocabulary(
  entries: SnapshotEntry[],
  viewport: { width: number; height: number },
  goalText: string,
  maxElements: number,
): VocabularyView {
  const usable = entries.filter(isUsable);
  const goalWords = new Set(wordsOf(goalText));
  const ranked = usable
    .map((entry, order) => ({
      entry,
      order,
      score: relevance(entry, goalWords) * 10 + (isVisible(entry, viewport.width, viewport.height) ? 3 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, maxElements);
  const chosen = ranked.map((r) => r.entry);
  const lines = chosen.map(describeElement);
  if (usable.length > chosen.length) lines.push(`... (${usable.length - chosen.length} less likely elements not shown)`);
  return {
    text: lines.join('\n'),
    entries: chosen,
    total: usable.length,
    visible: usable.filter((e) => isVisible(e, viewport.width, viewport.height)).length,
    shown: chosen.length,
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 14.

---

## Prompt 7: tests/author-vocabulary.test.ts

**Context:** Tests for the vocabulary.
**Target File:** `tests/author-vocabulary.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { parseSnapshot } from '../src/author/snapshot';
import { buildVocabulary, describeElement, relevance, wordsOf } from '../src/author/vocabulary';

const viewport = { width: 1280, height: 800 };

describe('buildVocabulary', () => {
  it('offers every element, the best match for the goal first, also elements below the visible part', () => {
    const entries = parseSnapshot(
      [
        '- button "Alpha" [ref=e1] [box=10,10,80,30]',
        '- textbox "Search Pages..." [ref=e2] [box=10,2000,200,30]',
        '- button "Beta" [ref=e3] [box=100,10,80,30]',
        '- generic [ref=e4]',
        '- iframe [ref=e5]',
      ].join('\n'),
    );
    const view = buildVocabulary(entries, viewport, 'filter the pages by tool', 40);
    expect(view.text.split('\n')).toEqual(['textbox "Search Pages..."', 'button "Alpha"', 'button "Beta"']);
    expect(view.entries.map((e) => e.ref)).toEqual(['e2', 'e1', 'e3']);
    expect(view).toMatchObject({ total: 3, visible: 2, shown: 3 });
  });

  it('cuts the list at maxElements and says how many are left out', () => {
    const entries = parseSnapshot(Array.from({ length: 6 }, (_, i) => `- button "B${i}" [ref=e${i + 1}]`).join('\n'));
    const view = buildVocabulary(entries, viewport, '', 4);
    expect(view.text.split('\n')).toHaveLength(5);
    expect(view.text.split('\n')[4]).toBe('... (2 less likely elements not shown)');
    expect(view.shown).toBe(4);
  });

  it('describes flags and values and shortens long names', () => {
    const [box, field, long] = parseSnapshot(
      ['- checkbox "Compare previous" [checked] [ref=e1]', '- textbox "Queries": tool', `- button "${'x'.repeat(200)}" [ref=e3]`].join('\n'),
    );
    expect(describeElement(box)).toBe('checkbox "Compare previous" [checked]');
    expect(describeElement(field)).toBe('textbox "Queries" = "tool"');
    expect(describeElement(long).length).toBeLessThan(100);
  });
});

describe('relevance', () => {
  it('splits words, drops a plural s, and scores matches with the goal', () => {
    expect(wordsOf('Filters the Pages!')).toEqual(['filter', 'the', 'page']);
    const goal = new Set(wordsOf('compare previous data'));
    const [box, button] = parseSnapshot('- checkbox "Compare previous" [ref=e1]\n- button "Apply" [ref=e2]');
    expect(relevance(box, goal)).toBe(5);
    expect(relevance(button, goal)).toBe(0);
  });
});
```

**Verify:** `npx vitest run tests/author-vocabulary.test.ts` → `4 passed`.

---

## Prompt 8: src/author/resolve.ts

**Context:** Finds the element for a target in words. `matchScore` (100 for equal names ignoring case and a trailing `...`; otherwise shared words weighted by size plus 20 when one text contains the other; 0 when nothing is shared), `resolveTarget` (only elements the action fits, base score at least 30, small bonuses for a role word in the target and for being visible, best match, `ambiguous` when another element is within 5 points) and `suggestNames` (the closest names the action can use, for the retry message).
**Target File:** `src/author/resolve.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { isUsable, wordsOf } from './vocabulary';
import { isVisible, type SnapshotEntry } from './snapshot';
import { roleAllows, type AuthorAction } from './statement';

export interface Resolved {
  entry: SnapshotEntry;
  score: number;
  ambiguous: boolean;
}

const ROLE_WORDS: Record<string, string[]> = {
  button: ['button'],
  textbox: ['box', 'field', 'input', 'textbox'],
  searchbox: ['box', 'field', 'search'],
  checkbox: ['checkbox', 'box', 'toggle'],
  combobox: ['dropdown', 'select', 'list', 'combobox'],
  link: ['link'],
  tab: ['tab'],
};

const clean = (text: string): string => text.toLowerCase().replace(/[.…]+$/g, '').replace(/\s+/g, ' ').trim();

export function matchScore(entry: SnapshotEntry, target: string): number {
  const n = clean(entry.name);
  const t = clean(target);
  if (n === '' || t === '') return 0;
  if (n === t) return 100;
  const nameWords = new Set(wordsOf(n));
  const targetWords = new Set(wordsOf(t));
  const contains = n.includes(t) || t.includes(n);
  if (nameWords.size === 0 || targetWords.size === 0) return contains ? 40 : 0;
  let shared = 0;
  for (const word of nameWords) if (targetWords.has(word)) shared++;
  if (shared === 0) return 0;
  return (40 * 2 * shared) / (nameWords.size + targetWords.size) + (contains ? 20 : 0);
}

export function resolveTarget(
  entries: SnapshotEntry[],
  action: AuthorAction,
  target: string,
  viewport: { width: number; height: number },
): Resolved | null {
  const wanted = clean(target);
  const scored = entries
    .filter((e) => isUsable(e) && roleAllows(action, e.role))
    .map((entry, order) => {
      const base = matchScore(entry, target);
      const roleBonus = (ROLE_WORDS[entry.role] ?? []).some((w) => wanted.split(' ').includes(w)) ? 5 : 0;
      const visibleBonus = isVisible(entry, viewport.width, viewport.height) ? 3 : 0;
      return { entry, order, base, total: base + roleBonus + visibleBonus };
    })
    .filter((s) => s.base >= 30)
    .sort((a, b) => b.total - a.total || a.order - b.order);
  if (scored.length === 0) return null;
  const [best, second] = scored;
  return { entry: best.entry, score: best.total, ambiguous: second !== undefined && second.base >= best.base - 5 };
}

export function suggestNames(entries: SnapshotEntry[], action: AuthorAction, target: string, limit: number): string[] {
  const rows = entries
    .filter((e) => isUsable(e) && e.name !== '' && roleAllows(action, e.role))
    .map((entry, order) => ({ entry, order, score: matchScore(entry, target) }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows) {
    if (seen.has(row.entry.name)) continue;
    seen.add(row.entry.name);
    names.push(row.entry.name);
    if (names.length >= limit) break;
  }
  return names;
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 14.

---

## Prompt 9: tests/author-resolve.test.ts

**Context:** Tests for the resolution.
**Target File:** `tests/author-resolve.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { matchScore, resolveTarget, suggestNames } from '../src/author/resolve';
import { parseSnapshot } from '../src/author/snapshot';

const viewport = { width: 1280, height: 800 };
const entries = parseSnapshot(
  [
    '- button "Last 30 Days" [ref=e1]',
    '- button "Apply" [ref=e2]',
    '- textbox "Search Pages..." [ref=e3]',
    '- textbox "Queries Search..." [ref=e4]',
    '- checkbox "Compare previous" [ref=e5]',
    '- combobox "Month" [ref=e6]',
    '- button "Apply" [ref=e7]',
    '- button "Go" [ref=e8]',
  ].join('\n'),
);
const ref = (action: 'click' | 'fill' | 'check', target: string): string | null =>
  resolveTarget(entries, action, target, viewport)?.entry.ref ?? null;

describe('matchScore', () => {
  it('scores exact, partial and unrelated names', () => {
    const [apply] = parseSnapshot('- button "Apply" [ref=e1]');
    expect(matchScore(apply, 'apply')).toBe(100);
    expect(matchScore(apply, 'Apply button')).toBeGreaterThan(40);
    expect(matchScore(apply, 'Download report')).toBe(0);
    const [go, search] = parseSnapshot('- button "Go" [ref=e1]\n- textbox "Search Pages..." [ref=e2]');
    expect(matchScore(go, 'go')).toBe(100);
    expect(matchScore(search, 'Search Pages')).toBe(100);
  });
});

describe('resolveTarget', () => {
  it('finds the element by its name, also when the plan adds words like box or checkbox', () => {
    expect(ref('fill', 'Search Pages')).toBe('e3');
    expect(ref('fill', 'Search Pages box')).toBe('e3');
    expect(ref('check', 'the Compare previous checkbox')).toBe('e5');
    expect(ref('click', 'Last 30 Days')).toBe('e1');
  });

  it('only considers elements the action fits, and gives up on weak matches', () => {
    expect(ref('fill', 'Apply')).toBeNull();
    expect(ref('click', 'Download report')).toBeNull();
    expect(ref('click', 'Search Pages')).toBe('e3');
  });

  it('uses the first of several equal matches and says so', () => {
    const result = resolveTarget(entries, 'click', 'Apply', viewport);
    expect(result?.entry.ref).toBe('e2');
    expect(result?.ambiguous).toBe(true);
    expect(resolveTarget(entries, 'click', 'Last 30 Days', viewport)?.ambiguous).toBe(false);
  });
});

describe('suggestNames', () => {
  it('lists the closest names the action can use, without duplicates', () => {
    expect(suggestNames(entries, 'fill', 'search', 2)).toEqual(['Search Pages...', 'Queries Search...']);
    expect(suggestNames(entries, 'click', 'apply', 3)[0]).toBe('Apply');
    expect(suggestNames(entries, 'click', 'apply', 10).filter((n) => n === 'Apply')).toHaveLength(1);
  });
});
```

**Verify:** `npx vitest run tests/author-resolve.test.ts` → `5 passed`.

---

## Prompt 10: src/author/steps.ts

**Context:** Asks the model for the next steps. `decideSteps` renders the two prompts from the settings (the screenshot, if any, goes first as an image part), asks with a JSON schema (`done`, up to 4 steps of action, target and value, `reason`; no length limits) and validates the answer with the hard rules; only the first step must resolve on the current page, the retry message lists real names that fit.
**Target File:** `src/author/steps.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { chatJson, toJsonSchema, type ChatMessage, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import { resolveTarget, suggestNames } from './resolve';
import type { SnapshotEntry } from './snapshot';
import type { AuthorAction } from './statement';
import type { VocabularyView } from './vocabulary';

export interface PlannedStep {
  action: AuthorAction;
  target: string;
  value: string;
}

export interface StepsInput {
  goal: string;
  url: string;
  title: string;
  product: string;
  history: string[];
  entries: SnapshotEntry[];
  view: VocabularyView;
  viewport: { width: number; height: number };
  image: string | null;
  system: string[];
  user: string[];
}

export interface StepsResult {
  done: boolean;
  steps: PlannedStep[];
  reason: string;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check'] as const;

export function stepsVars(input: StepsInput): Record<string, string> {
  return {
    product: input.product,
    goal: input.goal,
    title: input.title,
    url: input.url,
    view: input.image !== null ? 'A screenshot of the page is attached.' : '',
    history: input.history.length > 0 ? `Steps so far:\n${input.history.slice(-8).join('\n')}` : '',
    elements: input.view.text,
  };
}

export async function decideSteps(
  client: LlmClient,
  input: StepsInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<StepsResult> {
  const vars = stepsVars(input);
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorSystem');
  const text = renderTemplate(input.user, vars, 'ai.prompt.author');

  const forServer = z.object({
    done: z.boolean(),
    steps: z.array(z.object({ action: z.enum(ACTIONS), target: z.string(), value: z.string() })).max(4),
    reason: z.string(),
  });
  const validating = z
    .object({
      done: z.boolean(),
      steps: z.array(z.object({ action: z.string(), target: z.string(), value: z.string() })),
      reason: z.string(),
    })
    .superRefine((d, ctx) => {
      if (d.done) return;
      const issue = (message: string): void => ctx.addIssue({ code: 'custom', message, path: ['steps'] });
      if (d.steps.length === 0) {
        issue('give at least one step, or answer done true when the goal is reached');
        return;
      }
      if (d.steps.length > 4) {
        issue('give at most 4 steps');
        return;
      }
      for (let i = 0; i < d.steps.length; i++) {
        const s = d.steps[i];
        const label = `step ${i + 1}`;
        if (!(ACTIONS as readonly string[]).includes(s.action)) {
          issue(`${label}: action "${s.action}" is not one of ${ACTIONS.join(', ')}`);
          return;
        }
        const action = s.action as AuthorAction;
        if (s.target.trim() === '') {
          issue(`${label}: target is empty; copy the name of an element from the list`);
          return;
        }
        if ((action === 'fill' || action === 'select' || action === 'press') && s.value.trim() === '') {
          issue(`${label}: ${action} needs a non-empty value`);
          return;
        }
        if (i === 0 && resolveTarget(input.entries, action, s.target, input.viewport) === null) {
          const names = suggestNames(input.entries, action, s.target, 10);
          issue(`${label}: no element for ${action} is called "${s.target}"; use one of these names: ${names.join(', ')}`);
          return;
        }
      }
    });

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    {
      role: 'user',
      content:
        input.image === null
          ? text
          : [
              { type: 'image_url', image_url: { url: input.image } },
              { type: 'text', text },
            ],
    },
  ];
  const result = await chatJson(client, {
    messages,
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'steps',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  const d = result.value;
  return {
    done: d.done,
    steps: d.done ? [] : d.steps.map((s) => ({ action: s.action as AuthorAction, target: s.target.trim(), value: s.value })),
    reason: d.reason,
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 14.

---

## Prompt 11: tests/author-steps.test.ts

**Context:** Tests for the step decision with a scripted model.
**Target File:** `tests/author-steps.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { parseSnapshot } from '../src/author/snapshot';
import { decideSteps, type StepsInput } from '../src/author/steps';
import { buildVocabulary } from '../src/author/vocabulary';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 12, promptTokens: 300 };
  }
}

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data' } });
const entries = parseSnapshot(
  ['- button "Last 30 Days" [ref=e1]', '- textbox "Search Pages..." [ref=e2]', '- button "Apply" [ref=e3]'].join('\n'),
);
const viewport = { width: 1280, height: 800 };

function input(over: Partial<StepsInput> = {}): StepsInput {
  return {
    goal: 'filter the pages by the word tool',
    url: 'http://app.test/',
    title: 'App',
    product: 'Product: GSC\nAbout: Explore search data',
    history: [],
    entries,
    view: buildVocabulary(entries, viewport, 'filter the pages by the word tool', 40),
    viewport,
    image: null,
    system: config.ai.prompt.authorSystem,
    user: config.ai.prompt.author,
    ...over,
  };
}

const step = (action: string, target: string, value = '') => ({ action, target, value });
const answer = (steps: unknown[], done = false) => ({ done, steps, reason: 'because' });
const lastOf = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('decideSteps', () => {
  it('builds the prompts from the settings and returns the steps', async () => {
    const client = new ScriptedClient([answer([step('fill', 'Search Pages', 'tool'), step('press', 'Search Pages', 'Enter')])]);
    const result = await decideSteps(client, input({ history: ['1. click button "Last 30 Days" -> the page changed'] }));
    expect(result).toMatchObject({ done: false, attempts: 1, reason: 'because' });
    expect(result.steps).toEqual([step('fill', 'Search Pages', 'tool'), step('press', 'Search Pages', 'Enter')]);
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('You operate a web page to reach a goal');
    const text = String(user.content);
    expect(text).toContain('Product: GSC');
    expect(text).toContain('Goal: filter the pages by the word tool');
    expect(text).toContain('Page: App (http://app.test/)');
    expect(text).toContain('Steps so far:\n1. click button "Last 30 Days" -> the page changed');
    expect(text).toContain('Elements you can use (copy the name exactly):');
    expect(text).toContain('textbox "Search Pages..."');
    expect(text).not.toContain('screenshot');
  });

  it('sends the screenshot as an image part before the text', async () => {
    const client = new ScriptedClient([answer([], true)]);
    const image = 'data:image/jpeg;base64,AAAA';
    const result = await decideSteps(client, input({ image }));
    expect(result.done).toBe(true);
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0]).toEqual({ type: 'image_url', image_url: { url: image } });
    expect(String(content[1].text)).toContain('A screenshot of the page is attached.');
  });

  it('sends back a first step whose element is not on the page, with real names', async () => {
    const client = new ScriptedClient([answer([step('click', 'Foo')]), answer([step('click', 'Apply')])]);
    const result = await decideSteps(client, input());
    expect(result.attempts).toBe(2);
    expect(lastOf(client.requests[1])).toContain('step 1: no element for click is called "Foo"; use one of these names: ');
    expect(lastOf(client.requests[1])).toContain('Apply');
  });

  it('only checks the first step against the page: later steps may use elements that appear afterwards', async () => {
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Custom Range')])]);
    const result = await decideSteps(client, input());
    expect(result.attempts).toBe(1);
    expect(result.steps).toHaveLength(2);
  });

  it('refuses a step that does not fit the element, a missing value, and an answer without steps', async () => {
    const client = new ScriptedClient([
      answer([step('fill', 'Apply', 'x')]),
      answer([step('fill', 'Search Pages', '')]),
      answer([]),
      answer([step('click', 'Apply')]),
    ]);
    const result = await decideSteps(client, input(), { retries: 3 });
    expect(result.steps).toEqual([step('click', 'Apply')]);
    expect(lastOf(client.requests[1])).toContain('no element for fill is called "Apply"; use one of these names: Search Pages...');
    expect(lastOf(client.requests[2])).toContain('step 1: fill needs a non-empty value');
    expect(lastOf(client.requests[3])).toContain('give at least one step, or answer done true');
  });

  it('done true ends without steps, even when the model also lists steps', async () => {
    const result = await decideSteps(new ScriptedClient([answer([step('click', 'Apply')], true)]), input());
    expect(result).toMatchObject({ done: true, steps: [] });
  });
});
```

**Verify:** `npx vitest run tests/author-steps.test.ts` → `6 passed`.

---

## Prompt 12: src/author/page.ts

**Context:** The page interface: `screenshot()` has no marks any more.
**Target File:** `src/author/page.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import type { ActionChoice } from './statement';

export interface ProbePage {
  url(): string;
  title(): Promise<string>;
  viewport(): { width: number; height: number };
  snapshot(): Promise<string>;
  screenshot(): Promise<string>;
  act(choice: ActionChoice): Promise<void>;
  settle(ms: number): Promise<void>;
  close(): Promise<void>;
}

export interface OpenPageOptions {
  width: number;
  height: number;
  headed: boolean;
  loadStorage?: string;
  settleMs: number;
  imageQuality: number;
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 14.

---

## Prompt 13: src/author/browser.ts

**Context:** The real page: the snapshot with `boxes: true`, a plain screenshot, actions through `page.locator('aria-ref=<ref>')` (5 s timeout), and `settle`: wait `settleMs`, then poll the snapshot every 500 ms until two in a row are identical (at most 6 s). Not covered by tests (it needs a browser).
**Target File:** `src/author/browser.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';

const STABLE_POLL_MS = 500;
const STABLE_MAX_MS = 6000;

export async function openPlaywrightPage(url: string, opts: OpenPageOptions): Promise<ProbePage> {
  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    ...(opts.loadStorage !== undefined ? { storageState: opts.loadStorage } : {}),
  });
  const page = await context.newPage();
  const snapshot = (): Promise<string> => page.locator('body').ariaSnapshot({ mode: 'ai', boxes: true });

  // wait the minimum time, then until two snapshots in a row are the same (the page has stopped loading and moving)
  const settle = async (ms: number): Promise<void> => {
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await page.waitForTimeout(ms);
    let previous = await snapshot().catch(() => '');
    for (let waited = 0; waited < STABLE_MAX_MS; waited += STABLE_POLL_MS) {
      await page.waitForTimeout(STABLE_POLL_MS);
      const current = await snapshot().catch(() => '');
      if (current === previous) return;
      previous = current;
    }
  };

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await settle(opts.settleMs);
  return {
    url: () => page.url(),
    title: () => page.title(),
    viewport: () => ({ width: opts.width, height: opts.height }),
    snapshot,
    screenshot: async (): Promise<string> => {
      const buffer = await page.screenshot({ type: 'jpeg', quality: opts.imageQuality });
      return `data:image/jpeg;base64,${buffer.toString('base64')}`;
    },
    act: async (choice: ActionChoice): Promise<void> => {
      const locator = page.locator(`aria-ref=${choice.ref}`);
      if (choice.action === 'click') await locator.click({ timeout: 5000 });
      else if (choice.action === 'fill') await locator.fill(choice.value, { timeout: 5000 });
      else if (choice.action === 'press') await locator.press(choice.value, { timeout: 5000 });
      else if (choice.action === 'select') await locator.selectOption(choice.value, { timeout: 5000 });
      else await locator.check({ timeout: 5000 });
    },
    settle,
    close: async (): Promise<void> => {
      await browser.close();
    },
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 14.

---

## Prompt 14: src/stages/author-probe.ts

**Context:** The loop described above: `asks` (one per model call) and `steps` (one per action tried) in the result, outcomes `planned`, `changed`, `unchanged`, `failed`, `blocked`, `unresolved` and `repeat`, the vision option `off` or `screenshot`, the first 60 raw snapshot lines in `firstSnapshot`, and the page opener loaded with `require`.
**Target File:** `src/stages/author-probe.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { resolveTarget } from '../author/resolve';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { decideSteps, type PlannedStep } from '../author/steps';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { buildVocabulary } from '../author/vocabulary';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export type VisionMode = 'off' | 'screenshot';

export interface AuthorProbeOptions {
  url: string;
  goal: string;
  root?: string;
  demo?: string;
  config?: Config;
  execute?: boolean;
  steps?: number;
  headed?: boolean;
  loadStorage?: string;
  vision?: VisionMode;
  out?: string | null;
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export type StepOutcome = 'planned' | 'changed' | 'unchanged' | 'failed' | 'blocked' | 'unresolved' | 'repeat';

export interface ProbeStep {
  n: number;
  ask: number;
  action: string;
  target: string;
  value: string;
  description: string;
  statement: string | null;
  approximate: boolean;
  outcome: StepOutcome;
  note: string | null;
}

export interface ProbeAsk {
  n: number;
  ms: number;
  attempts: number;
  promptTokens: number;
  elements: string;
  image: string | null;
  done: boolean;
  reason: string;
  planned: PlannedStep[];
  note: string | null;
}

export interface ProbeResult {
  url: string;
  goal: string;
  execute: boolean;
  role: string;
  model: string;
  vision: VisionMode;
  asks: ProbeAsk[];
  steps: ProbeStep[];
  stopped: string;
  totalMs: number;
  statements: string[];
  firstElements: string;
  firstSnapshot: string[];
  file: string | null;
}

export function blockedReason(entry: SnapshotEntry, goal: string, words: string[]): string | null {
  const name = entry.name.toLowerCase();
  const wanted = goal.toLowerCase();
  for (const word of words) {
    const w = word.toLowerCase();
    if (name.includes(w) && !wanted.includes(w)) return `"${entry.name}" looks destructive ("${word}") and the goal does not mention it`;
  }
  return null;
}

const hashOf = (text: string): string => createHash('sha1').update(text).digest('hex').slice(0, 12);
const shortMessage = (e: unknown): string => String((e as Error).message ?? e).split('\n')[0].slice(0, 200);
const sameChoice = (a: ActionChoice, b: ActionChoice): boolean => a.action === b.action && a.ref === b.ref && a.value === b.value;

export async function authorProbe(opts: AuthorProbeOptions): Promise<ProbeResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, opts.demo);
  const author = config.ai.author;
  const role = author.role as 'narration' | 'implementer';
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);
  const execute = opts.execute === true;
  const vision: VisionMode = opts.vision ?? author.vision;
  const maxSteps = execute ? (opts.steps ?? author.maxSteps) : 1;
  const startOrigin = new URL(opts.url).origin;
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const out = opts.out === undefined ? path.join(root, '.build', 'author-probe.json') : opts.out;
  const screensDir = out === null ? null : path.join(path.dirname(out), 'author-probe');

  const open =
    opts.openPage ??
    (require('../author/browser') as typeof import('../author/browser')).openPlaywrightPage;
  const page = await open(opts.url, {
    width: config.video.width,
    height: config.video.height,
    headed: opts.headed === true,
    loadStorage: opts.loadStorage,
    settleMs: author.settleMs,
    imageQuality: author.imageQuality,
  });

  const asks: ProbeAsk[] = [];
  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const history: string[] = [];
  const recent: ActionChoice[] = [];
  let failures = 0;
  let executed = 0;
  let stopped = 'step limit';
  let firstElements = '';
  let firstSnapshot: string[] = [];
  const started = Date.now();

  try {
    let text = await page.snapshot();
    firstSnapshot = text.split('\n').slice(0, 60);
    const viewport = page.viewport();

    for (let ask = 1; ask <= maxSteps && executed < maxSteps; ask++) {
      let entries = parseSnapshot(text);
      const view = buildVocabulary(entries, viewport, `${opts.goal} ${history.slice(-3).join(' ')}`, author.maxElements);
      if (ask === 1) firstElements = view.text;
      let image: string | null = null;
      let imageFile: string | null = null;
      if (vision === 'screenshot') {
        image = await page.screenshot();
        if (screensDir !== null) {
          fs.mkdirSync(screensDir, { recursive: true });
          imageFile = path.join(screensDir, `ask-${String(ask).padStart(2, '0')}.jpg`);
          fs.writeFileSync(imageFile, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
        }
      }
      const t0 = Date.now();
      let decided;
      try {
        decided = await decideSteps(
          client,
          {
            goal: opts.goal,
            url: page.url(),
            title: await page.title(),
            product: product.join('\n'),
            history,
            entries,
            view,
            viewport,
            image,
            system: config.ai.prompt.authorSystem,
            user: config.ai.prompt.author,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
      } catch (e) {
        asks.push({
          n: ask, ms: Date.now() - t0, attempts: 0, promptTokens: 0, elements: '', image: imageFile,
          done: false, reason: '', planned: [], note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      asks.push({
        n: ask, ms: Date.now() - t0, attempts: decided.attempts, promptTokens: decided.promptTokens,
        elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
        done: decided.done, reason: decided.reason, planned: decided.steps, note: null,
      });
      if (decided.done) {
        stopped = 'done';
        break;
      }

      let stopRound = false;
      for (const step of decided.steps) {
        if (executed >= maxSteps) break;
        const base = { n: steps.length + 1, ask, action: step.action, target: step.target, value: step.value };
        const resolved = resolveTarget(entries, step.action, step.target, viewport);
        if (resolved === null) {
          steps.push({ ...base, description: `${step.action} "${step.target}"`, statement: null, approximate: false, outcome: 'unresolved', note: 'no element with that name on the page now' });
          history.push(`${steps.length}. ${step.action} "${step.target}" -> no such element on the page`);
          failures++;
          break;
        }
        const choice: ActionChoice = { action: step.action, ref: resolved.entry.ref as string, value: step.value };
        const description = describeChoice(choice, resolved.entry);
        const statement = statementFor(choice, entries);
        const stmt = { statement: statement?.text ?? null, approximate: statement?.approximate ?? false };
        const note = resolved.ambiguous ? 'several elements fit this name; the best one was used' : null;

        const blocked = blockedReason(resolved.entry, opts.goal, author.blockWords);
        if (blocked !== null) {
          steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: blocked });
          history.push(`${steps.length}. ${description} -> not done: ${blocked}`);
          failures++;
          break;
        }
        if (recent.slice(-4).filter((r) => sameChoice(r, choice)).length >= 2) {
          steps.push({ ...base, description, ...stmt, outcome: 'repeat', note: 'the same action was already done twice' });
          history.push(`${steps.length}. ${description} -> not done: it was already done twice, do something else`);
          failures++;
          break;
        }
        if (!execute) {
          steps.push({ ...base, description, ...stmt, outcome: 'planned', note });
          continue;
        }
        recent.push(choice);
        executed++;
        try {
          await page.act(choice);
          await page.settle(author.settleMs);
        } catch (e) {
          steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e) });
          history.push(`${steps.length}. ${description} -> failed: ${shortMessage(e)}`);
          failures++;
          text = await page.snapshot();
          break;
        }
        const after = await page.snapshot();
        const changed = hashOf(after) !== hashOf(text);
        steps.push({ ...base, description, ...stmt, outcome: changed ? 'changed' : 'unchanged', note });
        if (statement !== null) statements.push(statement.text);
        history.push(`${steps.length}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}`);
        failures = 0;
        text = after;
        entries = parseSnapshot(text);
        if (new URL(page.url()).origin !== startOrigin) {
          stopped = 'the page left the site';
          stopRound = true;
          break;
        }
      }
      if (stopRound) break;
      if (!execute) {
        stopped = 'decision only (add --execute to run the steps and continue)';
        break;
      }
      if (failures >= 3) {
        stopped = 'too many blocked, failed or unresolved steps';
        break;
      }
    }
  } finally {
    await page.close();
  }

  const result: ProbeResult = {
    url: opts.url, goal: opts.goal, execute, role, model: settings.model, vision,
    asks, steps, stopped, totalMs: Date.now() - started, statements, firstElements, firstSnapshot, file: null,
  };
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function formatProbe(result: ProbeResult): string {
  const lines: string[] = [`goal: ${result.goal}`, `model: ${result.model} (ai.${result.role}), vision: ${result.vision}`, ''];
  for (const a of result.asks) {
    if (a.note !== null) {
      lines.push(`ask ${a.n}  failed: ${a.note}`);
      continue;
    }
    lines.push(
      `ask ${a.n}  ${a.done ? 'done' : `${a.planned.length} step${a.planned.length === 1 ? '' : 's'}`}  attempts ${a.attempts}  ${(a.ms / 1000).toFixed(1)} s  prompt ${a.promptTokens} tokens  elements shown/visible/total ${a.elements}`,
    );
    if (a.reason !== '') lines.push(`  reason: ${a.reason}`);
    if (a.image !== null) lines.push(`  screenshot: ${path.relative(process.cwd(), a.image)}`);
    for (const s of result.steps.filter((x) => x.ask === a.n)) {
      lines.push(`  step ${s.n}  ${s.description}  ${s.outcome}`);
      if (s.statement !== null) lines.push(`      ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
      if (s.note !== null) lines.push(`      note: ${s.note}`);
    }
  }
  lines.push('', `stopped: ${result.stopped} after ${result.asks.length} ask${result.asks.length === 1 ? '' : 's'} and ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (all author files are replaced now).

---

## Prompt 15: tests/author-probe.test.ts

**Context:** Tests for the loop with a fake page and a scripted model: decision only, several steps from one answer, an unresolved later step, the destructive-word guard, a failed action, the repeat refusal, leaving the site and the step limit, no valid answer, the details file and the wording, and the screenshot.
**Target File:** `tests/author-probe.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { ProbePage } from '../src/author/page';
import { parseSnapshot } from '../src/author/snapshot';
import type { ActionChoice } from '../src/author/statement';
import { resolveConfig } from '../src/schemas/index';
import { authorProbe, blockedReason, formatProbe } from '../src/stages/author-probe';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 10, promptTokens: 100 };
  }
}

class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
  closed = false;
  private index = 0;
  private attempts = 0;
  constructor(
    private snapshots: string[],
    private opts: { urls?: string[]; failActs?: number[] } = {},
  ) {}
  url(): string {
    const urls = this.opts.urls ?? ['http://app.test/'];
    return urls[Math.min(this.index, urls.length - 1)];
  }
  async title(): Promise<string> {
    return 'App';
  }
  viewport(): { width: number; height: number } {
    return { width: 1280, height: 800 };
  }
  async snapshot(): Promise<string> {
    return this.snapshots[Math.min(this.index, this.snapshots.length - 1)];
  }
  async screenshot(): Promise<string> {
    return 'data:image/jpeg;base64,AAAA';
  }
  async act(choice: ActionChoice): Promise<void> {
    this.attempts++;
    if (this.opts.failActs?.includes(this.attempts)) throw new Error('locator.click: Timeout 5000ms exceeded.\nCall log: ...');
    this.acts.push(choice);
    this.index++;
  }
  async settle(): Promise<void> {}
  async close(): Promise<void> {
    this.closed = true;
  }
}

const S0 = [
  '- heading "Pages" [level=1]',
  '- button "Last 30 Days" [ref=e1] [cursor=pointer]',
  '- textbox "Search Pages..." [ref=e2]',
  '- button "Delete report" [ref=e3] [cursor=pointer]',
].join('\n');
const S1 = `${S0}\n- button "Apply" [ref=e4] [cursor=pointer]`;
const S2 = `${S1}\n- text: Result table`;
const S3 = `${S2}\n- text: More`;

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data', author: { settleMs: 0 } } });
const step = (action: string, target: string, value = '') => ({ action, target, value });
const answer = (steps: unknown[], done = false) => ({ done, steps, reason: 'r' });
const opts = (page: FakePage, client: LlmClient, extra: Record<string, unknown> = {}) => ({
  url: 'http://app.test/',
  goal: 'filter the pages by tool',
  config,
  client,
  openPage: async () => page,
  out: null,
  ...extra,
});

describe('authorProbe', () => {
  it('without --execute it makes one decision, does not touch the page and prints the statements', async () => {
    const page = new FakePage([S0]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('fill', 'Search Pages', 'tool')])]);
    const result = await authorProbe(opts(page, client));
    expect(page.acts).toEqual([]);
    expect(page.closed).toBe(true);
    expect(result.steps.map((s) => s.outcome)).toEqual(['planned', 'planned']);
    expect(result.steps.map((s) => s.statement)).toEqual([
      "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
    ]);
    expect(result.stopped).toContain('decision only');
    expect(result.statements).toEqual([]);
    expect(result.asks[0].elements).toBe('3/3/3');
    expect(result.firstElements).toContain('button "Last 30 Days"');
    expect(result.firstSnapshot[0]).toBe('- heading "Pages" [level=1]');
  });

  it('with --execute it runs all steps of an answer that resolve, asks again, and stops at done', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days'), step('fill', 'Search Pages', 'tool')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(page.acts.map((a) => a.action)).toEqual(['click', 'fill']);
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'changed']);
    expect(result.statements).toEqual([
      "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
    ]);
    expect(result.asks).toHaveLength(2);
    expect(result.stopped).toBe('done');
  });

  it('a later step whose element does not appear ends the round, and the model is asked again with that in the history', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days'), step('click', 'Missing thing')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'unresolved']);
    const second = String(client.requests[1].messages[1].content);
    expect(second).toContain('2. click "Missing thing" -> no such element on the page');
    expect(result.stopped).toBe('done');
  });

  it('does not run a destructive action the goal does not ask for, and tells the model', async () => {
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([
      answer([step('click', 'Delete report')]),
      answer([step('click', 'Last 30 Days')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['blocked', 'changed']);
    expect(page.acts.map((a) => a.ref)).toEqual(['e1']);
    expect(result.steps[0].note).toContain('"delete"');
    expect(String(client.requests[1].messages[1].content)).toContain('not done: "Delete report" looks destructive');
    const entry = parseSnapshot(S0).find((e) => e.ref === 'e3')!;
    expect(blockedReason(entry, 'delete the report', ['delete'])).toBeNull();
    expect(blockedReason(entry, 'filter pages', ['delete'])).toContain('looks destructive');
  });

  it('a failed action is reported to the model and the loop goes on', async () => {
    const page = new FakePage([S0, S1], { failActs: [1] });
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days')]),
      answer([step('click', 'Search Pages')]),
      answer([], true),
    ]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['failed', 'changed']);
    expect(result.steps[0].note).toBe('locator.click: Timeout 5000ms exceeded.');
    expect(result.statements).toHaveLength(1);
  });

  it('a third identical action is refused', async () => {
    const page = new FakePage([S0, S0, S0, S0]);
    const same = answer([step('click', 'Last 30 Days')]);
    const client = new ScriptedClient([same, same, same, answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, steps: 6 }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['unchanged', 'unchanged', 'repeat']);
    expect(result.stopped).toBe('done');
  });

  it('stops when the page leaves the site, and at the step limit', async () => {
    const left = new FakePage([S0, S1], { urls: ['http://app.test/', 'http://other.test/'] });
    const first = await authorProbe(opts(left, new ScriptedClient([answer([step('click', 'Last 30 Days')])]), { execute: true }));
    expect(first.stopped).toBe('the page left the site');

    const page = new FakePage([S0, S1, S2, S3]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Search Pages')])]);
    const limited = await authorProbe(opts(page, client, { execute: true, steps: 1 }));
    expect(limited.steps).toHaveLength(1);
    expect(limited.stopped).toBe('step limit');
  });

  it('stops with the reason when the model gives no valid answer', async () => {
    const bad = answer([step('click', 'Nothing here')]);
    const result = await authorProbe(opts(new FakePage([S0]), new ScriptedClient([bad, bad, bad]), { execute: true }));
    expect(result.stopped).toBe('the model gave no valid answer');
    expect(result.asks[0].note).toContain('no element for click is called "Nothing here"');
  });

  it('writes the details file and words the result', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, out }));
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).steps).toHaveLength(1);
    const text = formatProbe(result);
    expect(text).toContain('ask 1  1 step  attempts 1');
    expect(text).toContain('step 1  click button "Last 30 Days"  changed');
    expect(text).toContain("await page.getByRole('button', { name: 'Last 30 Days' }).click();");
    expect(text).toContain('ask 2  done');
    expect(text).toContain('stopped: done after 2 asks and 1 step');
    expect(text).toContain('statements that worked:');
  });

  it('vision screenshot: the picture goes to the model and to a file', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')])]);
    const result = await authorProbe(opts(new FakePage([S0]), client, { vision: 'screenshot', out }));
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0].type).toBe('image_url');
    expect(String(content[1].text)).toContain('A screenshot of the page is attached.');
    const file = path.join(path.dirname(out), 'author-probe', 'ask-01.jpg');
    expect(fs.existsSync(file)).toBe(true);
    expect(result.asks[0].image).toBe(file);
    expect(formatProbe(result)).toContain('screenshot: ');
  });
});
```

**Verify:** `npx vitest run tests/author-statement.test.ts tests/author-snapshot.test.ts tests/author-vocabulary.test.ts tests/author-resolve.test.ts tests/author-steps.test.ts tests/author-probe.test.ts` → `35 passed`.

---

## Prompt 16: src/cli.ts

**Context:** `--vision` has two values now and `--no-plan` is gone. Seven edits in the `author-probe` command.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line that starts `  .option('--vision <mode>',`
Instruction: replace that whole line with:
```ts
  .option('--vision <mode>', 'give the model a screenshot of the page: off or screenshot; default: ai.author.vision')
```

**Change 2:**
Identifier: the line `  .option('--no-plan', 'do not let the model write a plan first')`
Instruction: delete the line.

**Change 3:**
Identifier: the line `        plan?: boolean;`
Instruction: delete the line.

**Change 4:**
Identifier: the line `      if (options.vision !== undefined && !['off', 'screenshot', 'marks'].includes(options.vision)) {`
Instruction: replace it with:
```ts
      if (options.vision !== undefined && !['off', 'screenshot'].includes(options.vision)) {
```

**Change 5:**
Identifier: the line `        throw new Error('--vision must be off, screenshot or marks');`
Instruction: replace it with:
```ts
        throw new Error('--vision must be off or screenshot');
```

**Change 6:**
Identifier: the line `        vision: options.vision as 'off' | 'screenshot' | 'marks' | undefined,`
Instruction: replace it with:
```ts
        vision: options.vision as 'off' | 'screenshot' | undefined,
```

**Change 7:**
Identifier: the line `        plan: options.plan === false ? false : undefined,`
Instruction: delete the line.

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js author-probe --help
```
Expected: `tsc` no output; the help lists `--vision <mode>` and no `--no-plan`.

---

## Prompt 17: docs/ai.md

**Context:** The description of the probe is rewritten for the new design. Two edits.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the paragraph that starts `The model sees the AI snapshot of the page as a list of elements` (the paragraph of the `pdg author-probe` section that ends with `Elements inside an iframe get an approximate statement.`)
Instruction: replace the whole paragraph with the following text.
````markdown
The model sees a list of element names with their role (`button "Apply"`, `textbox "Search Pages..." = "tool"`), taken from the AI snapshot of the page: all named elements of the page, the ones that share words with the goal first, at most `ai.author.maxElements`. It answers the next 1 to 4 steps in words (`{"action": "fill", "target": "Search Pages", "value": "tool"}`), never a number or a reference; the tool finds the element for each target on the current page (exact name first, then names that contain the target or share words, only elements the action fits) and turns the step into a Playwright statement. Without `--execute` it stops after the first answer. With `--execute` it runs the steps of an answer in order with a fresh snapshot after each, and asks again when a step cannot be resolved, is blocked, repeats or fails, until `done`, the step limit, the page leaving the site, or three such problems in a row. An action on an element whose name contains a word of `ai.author.blockWords` (delete, pay, sign out, ...) is not performed unless the goal contains that word; an action done twice in the last four steps is refused. `--vision screenshot` attaches a screenshot of the viewport (`.build/author-probe/ask-NN.jpg`). After opening the page and after each action the tool waits `ai.author.settleMs`, then until the page stops changing. Logins are not typed: use `--load-storage`. Results are printed and saved to `.build/author-probe.json` (with the first 60 lines of the raw snapshot). Settings: `ai.prompt.authorSystem`, `ai.prompt.author`, `ai.author.role`, `maxElements`, `settleMs`, `maxSteps`, `blockWords`, `vision`, `imageQuality`. Elements inside an iframe get an approximate statement. The tool does not scroll by itself; Playwright scrolls an element into view when it acts on it.
````

**Change 2:**
Identifier: the paragraph that starts `What the model is shown:` (added by the previous plan)
Instruction: delete the whole paragraph and the blank line before it.

**Verify:** `grep -n "What the model is shown" docs/ai.md` prints nothing; `grep -n "never a number or a reference" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-8 applied (101 test files, 539 tests), the totals stay at 101 test files and 539 tests (three test files are removed and three are added; 35 author tests before and after).
2. One answer, nothing touched (`G` and `U` as before):
```
node bin/pdg.js author-probe $U --goal "$G" --demo gsc-demo
```
   Check: the planned steps and their statements (do they name real elements: "Search Pages", "Apply"?), `elements shown/visible/total`, the seconds, and in `.build/author-probe.json` the lines of `firstElements` and `firstSnapshot`.
3. The loop with the browser visible:
```
node bin/pdg.js author-probe $U --goal "$G" --demo gsc-demo --execute --steps 8 --headed
node bin/pdg.js author-probe $U --goal "open the Countries filter and search for united" --demo gsc-demo --execute --steps 8 --headed
node bin/pdg.js author-probe $U --goal "set the date range to September 2026 and turn on compare previous" --demo gsc-demo --execute --steps 10 --headed
```
4. With a screenshot (does it change the answers?): `... --vision screenshot`.
5. Send me the printed output of each run and the first 60 lines of `firstSnapshot` of the first run. I will look at whether the first answer already names the right elements, where steps stay `unresolved`, and whether the statements match what you record by hand.
