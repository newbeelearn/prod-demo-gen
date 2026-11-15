# prd-demo-gen — AI-8 (author-probe with vision, a plan and visible-only elements)

**What your three runs showed** (goals: filter the pages by "tool", open the Countries filter and search "united", set the date range to September and turn on compare previous)
- **The machinery works.** The page gave 233 interactable elements (2000 prompt tokens), every decision took 4 to 7 seconds, and every answer was valid on the first attempt. Nothing crashed, the statements are well-formed (`await page.getByRole('button', { name: 'Countries Filters' }).click();`).
- **The choices do not depend on the goal.** All 24 steps clicked the same button, `Countries Filters` (e1004), whatever the goal was; the "reason" only repeats the goal. That button toggles a panel (233 and 242 elements alternate), so the page "changed" every time and the repeat guard never fired. The loop guard was too weak and the selection is the real problem: a 2B model has to pick one of 233 text lines, most of them below the visible part of the page.
- **So the fix is not only vision.** A picture helps the model see what is on the screen, but it still has to choose among hundreds of items. This plan changes four things together, each of which you can switch off to compare:

1. **Only what is visible is offered.** The snapshot now includes bounding boxes (`ariaSnapshot({ mode: 'ai', boxes: true })`, an option of your Playwright 1.64.1). Elements outside the viewport are dropped (iframe offsets are added). If more than `ai.author.maxElements` (now 40) remain, the ones whose names share words with the goal and the plan are kept (a plural `s` is ignored; text boxes and checkboxes get a small bonus when the goal talks about typing, searching, enabling), in page order. Elements are **numbered 1..N** and the model answers with the number instead of a reference like `e1004`.
2. **Vision:** `--vision screenshot` attaches a JPEG of the viewport to the message; `--vision marks` also draws a red box with the same number on every listed element (an overlay that is removed right after the screenshot). The pictures are saved as `.build/author-probe/step-NN.jpg` so you can see what the model saw. Default is `off` (`ai.author.vision`), because it needs a model that accepts images; yours does (`07_lfm3omni`).
3. **A plan first:** one extra model call writes 2 to 6 short steps in plain words ("Type tool into the Search Pages box", "Press Enter"); they are shown at every step, and the words also help the ranking. `--no-plan` or `ai.author.plan: false` turns it off.
4. **A stronger loop guard:** an action (same action, element and value) that was already done twice in the last four steps is refused with a message ("choose another element, do the next step of the plan, or say done"). Toggle loops no longer pass because the page "changed".

**What to expect honestly:** this may still not be enough for a 2B model. The experiment in the review gate compares four settings so that we see which part helps. If none reaches the goal, the same code runs with a bigger text model through `ai.author.role: 'implementer'`, and the pictures and the visible-only list help it too.

**Settings (all tunable):** `ai.prompt.authorSystem`, `ai.prompt.author` (now with `{{plan}}` and `{{view}}`), new `ai.prompt.authorPlanSystem`, `ai.prompt.authorPlan`, `ai.author.plan`, `ai.author.vision` (`off`, `screenshot`, `marks`), `ai.author.imageQuality` (60), `ai.author.maxElements` (default now 40).

**Limits, on purpose:** only the visible part of the page is offered (the tool does not scroll yet), so a goal that needs something below the fold fails; marks on overlapping elements can cover each other; elements inside an iframe are still approximate; the first real run of the screenshot code is the test (no browser here).

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the strings in `browser.ts` as plain strings (they are run in the page).
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Playwright 1.64.1 is already installed.

Prompts must be run in order. Between Prompt 2 and Prompt 4 the settings-documentation tests are expected to fail; they pass again after Prompt 4. Between Prompt 5 and Prompt 16 `tsc` and some author tests fail until all author files are replaced; run the full suite only at the end.

---

## Prompt 1: src/schemas/prompt-defaults.ts

**Context:** New texts for the author prompts (numbers instead of references, a plan, a line about the picture) and two new prompts for the plan step. Three edits.
**Target File:** `src/schemas/prompt-defaults.ts` (edit)

**Change 1:**
Identifier: the whole block `export const DEFAULT_AUTHOR_SYSTEM: string[] = [ ... ];`
Instruction: replace the whole block with exactly this.
```ts
export const DEFAULT_AUTHOR_SYSTEM: string[] = [
  'You operate a web page step by step to reach a goal. You see the elements you can use, numbered in a list.',
  'Rules:',
  '- Choose exactly one next action.',
  '- "action" is one of: click, fill, press, select, check, done.',
  '- "element" is the number of an element from the list. For done use 0.',
  '- fill and select need a "value" (the text to type, or the option to pick). press needs a "value" with a key name such as Enter. The other actions use an empty value.',
  '- Follow the plan in order. Do the first step of the plan that is not done yet.',
  '- Say done when the whole goal is reached.',
  '- Do not repeat an action that did not help. Use only elements from the list.',
  'Answer with a JSON object: {"action": "<action>", "element": <number>, "value": "<text>", "reason": "<short reason>"}',
];
```

**Change 2:**
Identifier: the whole block `export const DEFAULT_AUTHOR_PROMPT: string[] = [ ... ];`
Instruction: replace the whole block with exactly this.
```ts
export const DEFAULT_AUTHOR_PROMPT: string[] = [
  '{{product}}',
  'Goal: {{goal}}',
  '{{plan}}',
  'Page: {{title}} ({{url}})',
  '{{view}}',
  '',
  '{{history}}',
  '',
  'Elements you can use (the number comes first):',
  '{{elements}}',
  '',
  'What is the next action?',
];
```

**Change 3:**
Identifier: the line `export const DEFAULT_BLOCK_WORDS: string[] = [`
Instruction: insert this block directly BEFORE that line (leave a blank line between).
```ts
export const DEFAULT_AUTHOR_PLAN_SYSTEM: string[] = [
  'You plan how to reach a goal on a web page.',
  'Write 2 to 6 short steps in plain words, in order. Each step is one thing a person does with the mouse or the keyboard, for example "Type tool into the Search Pages box" or "Click the Apply button".',
  'Use the names of things as they would appear on screen. Do not invent features.',
  'Answer with a JSON object: {"steps": ["<step>", "<step>"]}',
];

export const DEFAULT_AUTHOR_PLAN_PROMPT: string[] = [
  '{{product}}',
  'Goal: {{goal}}',
  'Page: {{title}} ({{url}})',
  '',
  'Write the steps.',
];
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/schemas/config.ts

**Context:** New settings. Five edits: import the plan defaults, add the two plan prompts, change the default of `maxElements` to 40, add `plan`, `vision` and `imageQuality` to `ai.author`.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: inside the import from `'./prompt-defaults'`, the line `  DEFAULT_AUTHOR_PROMPT,`
Instruction: add these two lines directly after it.
```ts
  DEFAULT_AUTHOR_PLAN_PROMPT,
  DEFAULT_AUTHOR_PLAN_SYSTEM,
```

**Change 2:**
Identifier: inside `PromptSchema`, the line `  author: z.array(z.string()).default(DEFAULT_AUTHOR_PROMPT),`
Instruction: add these two lines directly after it.
```ts
  authorPlanSystem: z.array(z.string()).default(DEFAULT_AUTHOR_PLAN_SYSTEM),
  authorPlan: z.array(z.string()).default(DEFAULT_AUTHOR_PLAN_PROMPT),
```

**Change 3:**
Identifier: inside the `author` object of `AiSchema`, the line `      maxElements: z.number().int().min(10).default(80),`
Instruction: replace it with:
```ts
      maxElements: z.number().int().min(10).default(40),
```

**Change 4:**
Identifier: inside the `author` object of `AiSchema`, the line `      blockWords: z.array(z.string()).default(DEFAULT_BLOCK_WORDS),`
Instruction: add these three lines directly after it.
```ts
      plan: z.boolean().default(true),
      vision: z.enum(['off', 'screenshot', 'marks']).default('off'),
      imageQuality: z.number().int().min(10).max(100).default(60),
```

**Verify:**
```
npx tsc --noEmit
node -e "require('tsx/cjs'); const {resolveConfig}=require('./src/schemas/index'); const a=resolveConfig({}).ai; console.log(a.author.maxElements, a.author.plan, a.author.vision, a.author.imageQuality, a.prompt.authorSystem.length, a.prompt.author.length, a.prompt.authorPlanSystem.length, a.prompt.authorPlan.length)"
```
Expected: `tsc` no output; `40 true off 60 10 12 4 5`

---

## Prompt 3: src/config-docs.ts

**Context:** Documentation of the new settings, and updated text for two existing entries. Three edits.
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: the line that starts `  'ai.prompt.author':`
Instruction: replace that whole line with:
```ts
  'ai.prompt.author': 'message of pdg author-probe, one line per element; placeholders: {{product}} {{goal}} {{plan}} {{title}} {{url}} {{view}} {{history}} {{elements}} (empty ones disappear)',
```

**Change 2:**
Identifier: the line that starts `  'ai.author.maxElements':`
Instruction: replace that whole line with:
```ts
  'ai.author.maxElements': 'most elements shown to the model in one step (only elements inside the viewport are offered; the ones that fit the goal and the plan best are kept)',
```

**Change 3:**
Identifier: the line that starts `  'ai.author.blockWords':`
Instruction: add these five lines directly after it.
```ts
  'ai.prompt.authorPlanSystem': 'system prompt of the plan step of pdg author-probe, one line per element',
  'ai.prompt.authorPlan': 'message of the plan step, one line per element; placeholders: {{product}} {{goal}} {{title}} {{url}} (empty ones disappear)',
  'ai.author.plan': 'let the model write a short plan first and show it at every step (--no-plan switches it off)',
  'ai.author.vision': 'give the model a picture of the page at every step: off (default), screenshot, or marks (screenshot with the numbers of the listed elements drawn on it); needs a model that accepts images',
  'ai.author.imageQuality': 'JPEG quality, 10 to 100, of the screenshots',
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

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → all pass; `grep -c "ai.author" docs/config-reference.md` prints `8`.

---

## Prompt 5: src/author/snapshot.ts

**Context:** The snapshot reader now also reads `[box=x,y,width,height]` (viewport-relative CSS pixels), adds the position of the iframes an element is inside of (`absBox`), and has `isVisible(entry, width, height)` (an element without a box counts as visible). `elementsView` moved to the new `candidates.ts`.
**Target File:** `src/author/snapshot.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapshotEntry {
  index: number;
  depth: number;
  role: string;
  name: string;
  ref: string | null;
  frame: string;
  attrs: string[];
  pointer: boolean;
  value: string | null;
  box: Box | null;
  absBox: Box | null;
}

const LINE = /^(\s*)- (.*)$/;
const KEY = /^([a-zA-Z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)$/;
export const FLAGS = ['checked', 'disabled', 'expanded', 'selected', 'pressed', 'active'];

export function frameOf(ref: string): string {
  const match = /^(f\d+)e\d+$/.exec(ref);
  return match === null ? '' : match[1];
}

function splitKey(rest: string): { key: string; after: string } {
  if (rest.startsWith("'")) {
    let key = '';
    let i = 1;
    for (; i < rest.length; i++) {
      if (rest[i] === "'") {
        if (rest[i + 1] === "'") {
          key += "'";
          i++;
          continue;
        }
        break;
      }
      key += rest[i];
    }
    return { key, after: rest.slice(i + 1) };
  }
  const colon = rest.search(/:(\s|$)/);
  return colon < 0 ? { key: rest, after: '' } : { key: rest.slice(0, colon), after: rest.slice(colon) };
}

function unquoteValue(text: string): string {
  if (text.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // keep the raw text
    }
  }
  return text;
}

function parseBox(text: string | undefined): Box | null {
  if (text === undefined) return null;
  const parts = text.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

export function parseSnapshot(text: string): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  const stack: SnapshotEntry[] = [];
  for (const line of text.split('\n')) {
    const match = LINE.exec(line);
    if (match === null) continue;
    const { key, after } = splitKey(match[2]);
    const parts = KEY.exec(key);
    if (parts === null) continue;
    const attrs: string[] = [];
    let ref: string | null = null;
    let pointer = false;
    let box: Box | null = null;
    for (const attr of parts[3].matchAll(/\[([^\]=]+)(?:=([^\]]*))?\]/g)) {
      if (attr[1] === 'ref') ref = attr[2] ?? null;
      else if (attr[1] === 'cursor') pointer = attr[2] === 'pointer';
      else if (attr[1] === 'box') box = parseBox(attr[2]);
      else if (attr[1] === 'level') attrs.push(`level=${attr[2]}`);
      else if (FLAGS.includes(attr[1])) attrs.push(attr[1]);
    }
    let name = '';
    if (parts[2] !== undefined) {
      try {
        name = JSON.parse(parts[2]) as string;
      } catch {
        name = parts[2].slice(1, -1);
      }
    }
    const depth = Math.floor(match[1].length / 2);
    stack.length = depth;
    let absBox: Box | null = box;
    if (box !== null) {
      for (const ancestor of stack) {
        if (ancestor !== undefined && ancestor.role === 'iframe' && ancestor.box !== null) {
          absBox = { ...absBox!, x: absBox!.x + ancestor.box.x, y: absBox!.y + ancestor.box.y };
        }
      }
    }
    const entry: SnapshotEntry = {
      index: entries.length,
      depth,
      role: parts[1],
      name,
      ref,
      frame: ref === null ? '' : frameOf(ref),
      attrs,
      pointer,
      value: after.startsWith(': ') ? unquoteValue(after.slice(2)) : null,
      box,
      absBox,
    };
    entries.push(entry);
    stack[depth] = entry;
  }
  return entries;
}

export function isVisible(entry: SnapshotEntry, width: number, height: number): boolean {
  const box = entry.absBox;
  if (box === null) return true;
  return box.width > 0 && box.height > 0 && box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0;
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; the errors must name only files of this plan. Final check is after Prompt 16.

---

## Prompt 6: tests/author-snapshot.test.ts

**Context:** Tests for the snapshot reader with boxes.
**Target File:** `tests/author-snapshot.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { frameOf, isVisible, parseSnapshot } from '../src/author/snapshot';

const SNAPSHOT = [
  '- generic [ref=e1]:',
  '  - heading "GSC Insight" [level=1]',
  '  - button "Last 30 Days" [ref=e2] [cursor=pointer]',
  '  - textbox "Search Pages...": tool',
  '  - textbox "Queries" [ref=e3]: tool',
  '  - checkbox "Compare previous" [checked] [ref=e4] [cursor=pointer]',
  '  - \'button "Save: now" [ref=e5] [cursor=pointer]\'',
  '  - link "Docs" [ref=e6] [cursor=pointer]:',
  '    - /url: /docs',
  '  - text: Some text',
  '  - iframe [ref=e7]:',
  '    - button "Apply" [ref=f1e2] [cursor=pointer]',
  '  - combobox "Month" [ref=e8]: "8: Aug"',
].join('\n');

const BOXED = [
  '- generic [ref=e1] [box=0,0,1280,800]:',
  '  - button "Last 30 Days" [ref=e2] [cursor=pointer] [box=100,50,120,32]',
  '  - button "Below" [ref=e3] [box=100,900,80,30]',
  '  - iframe [ref=e4] [box=10,200,600,400]:',
  '    - button "Apply" [ref=f1e1] [box=20,30,60,24]',
  '  - button "NoBox" [ref=e5]',
].join('\n');

describe('parseSnapshot', () => {
  it('reads role, name, ref, flags, value and the frame of every line', () => {
    const entries = parseSnapshot(SNAPSHOT);
    const by = (ref: string) => entries.find((e) => e.ref === ref);
    expect(by('e2')).toMatchObject({ role: 'button', name: 'Last 30 Days', pointer: true, frame: '', value: null, box: null });
    expect(by('e3')).toMatchObject({ role: 'textbox', name: 'Queries', value: 'tool' });
    expect(by('e4')?.attrs).toEqual(['checked']);
    expect(by('f1e2')).toMatchObject({ role: 'button', name: 'Apply', frame: 'f1' });
    expect(entries.find((e) => e.role === 'heading')).toMatchObject({ name: 'GSC Insight', ref: null, attrs: ['level=1'] });
  });

  it('handles quoted keys, quoted values and ignores property lines', () => {
    const entries = parseSnapshot(SNAPSHOT);
    expect(entries.find((e) => e.ref === 'e5')?.name).toBe('Save: now');
    expect(entries.find((e) => e.ref === 'e8')?.value).toBe('8: Aug');
    expect(entries.some((e) => e.role === '/url')).toBe(false);
    expect(entries.find((e) => e.role === 'text')?.value).toBe('Some text');
  });

  it('knows the frame of a reference', () => {
    expect(frameOf('e12')).toBe('');
    expect(frameOf('f2e5')).toBe('f2');
  });

  it('reads bounding boxes and adds the position of the iframe to elements inside it', () => {
    const entries = parseSnapshot(BOXED);
    const by = (ref: string) => entries.find((e) => e.ref === ref)!;
    expect(by('e2').box).toEqual({ x: 100, y: 50, width: 120, height: 32 });
    expect(by('f1e1').box).toEqual({ x: 20, y: 30, width: 60, height: 24 });
    expect(by('f1e1').absBox).toEqual({ x: 30, y: 230, width: 60, height: 24 });
  });

  it('tells which elements are inside the viewport; an element without a box counts as visible', () => {
    const entries = parseSnapshot(BOXED);
    const visible = (ref: string) => isVisible(entries.find((e) => e.ref === ref)!, 1280, 800);
    expect(visible('e2')).toBe(true);
    expect(visible('e3')).toBe(false);
    expect(visible('f1e1')).toBe(true);
    expect(visible('e5')).toBe(true);
  });
});
```

**Verify:** `npx vitest run tests/author-snapshot.test.ts` → `5 passed`.

---

## Prompt 7: src/author/candidates.ts

**Context:** Chooses what the model sees: interactable elements (not unnamed `generic` or `iframe`) that are inside the viewport; when more than `maxElements` remain, the ones whose words match the goal and the plan are kept (`wordsOf`, `relevance`), in page order; numbers 1..N; visible headings and dialogs as context lines in brackets; a note with the number of elements left out.
**Target File:** `src/author/candidates.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { FLAGS, isVisible, type SnapshotEntry } from './snapshot';

export interface Candidate {
  n: number;
  entry: SnapshotEntry;
}

export interface CandidateView {
  text: string;
  candidates: Candidate[];
  total: number;
  visible: number;
  shown: number;
}

const CONTEXT_ROLES = ['heading', 'dialog', 'alertdialog', 'tabpanel'];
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

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function buildCandidates(
  entries: SnapshotEntry[],
  viewport: { width: number; height: number },
  goalText: string,
  maxElements: number,
): CandidateView {
  const usable = entries.filter(
    (e) => e.ref !== null && !(e.name === '' && (e.role === 'generic' || e.role === 'iframe')),
  );
  const visible = usable.filter((e) => isVisible(e, viewport.width, viewport.height));
  let chosen = visible;
  if (visible.length > maxElements) {
    const goalWords = new Set(wordsOf(goalText));
    const ranked = visible
      .map((entry, order) => ({ entry, order, score: relevance(entry, goalWords) }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, maxElements)
      .sort((a, b) => a.order - b.order);
    chosen = ranked.map((r) => r.entry);
  }
  const candidates: Candidate[] = chosen.map((entry, i) => ({ n: i + 1, entry }));
  const byIndex = new Map(candidates.map((c) => [c.entry.index, c]));

  const lines: string[] = [];
  const contexts = entries.filter((e) => e.ref === null && CONTEXT_ROLES.includes(e.role) && isVisible(e, viewport.width, viewport.height)).slice(0, 10);
  const merged = [...chosen.map((entry) => ({ entry, candidate: byIndex.get(entry.index) })), ...contexts.map((entry) => ({ entry, candidate: undefined }))].sort(
    (a, b) => a.entry.index - b.entry.index,
  );
  for (const { entry, candidate } of merged) {
    const name = entry.name === '' ? '' : ` "${shorten(entry.name, 80)}"`;
    if (candidate !== undefined) {
      const flags = entry.attrs.filter((a) => FLAGS.includes(a)).map((a) => ` [${a}]`).join('');
      const value = entry.value !== null && entry.value !== '' ? ` = "${shorten(entry.value, 60)}"` : '';
      lines.push(`${candidate.n} ${entry.role}${name}${flags}${value}`);
    } else {
      lines.push(`(${entry.role}${name})`);
    }
  }
  if (visible.length > chosen.length) lines.push(`... (${visible.length - chosen.length} less likely elements not shown)`);
  return { text: lines.join('\n'), candidates, total: usable.length, visible: visible.length, shown: candidates.length };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; the errors must name only files of this plan. Final check is after Prompt 16.

---

## Prompt 8: tests/author-candidates.test.ts

**Context:** Tests for the candidate selection.
**Target File:** `tests/author-candidates.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { buildCandidates, relevance, wordsOf } from '../src/author/candidates';
import { parseSnapshot } from '../src/author/snapshot';

const viewport = { width: 1280, height: 800 };

describe('buildCandidates', () => {
  it('lists only elements inside the viewport, numbered, with visible headings as context', () => {
    const entries = parseSnapshot(
      [
        '- generic [ref=e1] [box=0,0,1280,800]:',
        '  - heading "Pages" [level=1] [box=10,10,200,30]',
        '  - heading "Hidden section" [level=2] [box=10,1500,200,30]',
        '  - button "Last 30 Days" [ref=e2] [cursor=pointer] [box=100,50,120,32]',
        '  - textbox "Search" [ref=e3] [box=300,50,200,32]: tool',
        '  - checkbox "Compare previous" [checked] [ref=e4] [box=100,100,20,20]',
        '  - button "Far below" [ref=e5] [box=100,2000,80,30]',
        '  - iframe [ref=e6] [box=0,300,600,400]:',
        '    - button "Apply" [ref=f1e1] [box=20,30,60,24]',
      ].join('\n'),
    );
    const view = buildCandidates(entries, viewport, 'anything', 40);
    expect(view.text.split('\n')).toEqual([
      '(heading "Pages")',
      '1 button "Last 30 Days"',
      '2 textbox "Search" = "tool"',
      '3 checkbox "Compare previous" [checked]',
      '4 button "Apply"',
    ]);
    expect(view.candidates.map((c) => [c.n, c.entry.ref])).toEqual([
      [1, 'e2'],
      [2, 'e3'],
      [3, 'e4'],
      [4, 'f1e1'],
    ]);
    expect(view).toMatchObject({ total: 5, visible: 4, shown: 4 });
  });

  it('keeps the most relevant elements for the goal when there are too many, in page order', () => {
    const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
    const lines = [
      ...names.slice(0, 2).map((n, i) => `- button "${n}" [ref=e${i + 1}]`),
      '- textbox "Search Pages..." [ref=e3]',
      ...names.slice(2).map((n, i) => `- button "${n}" [ref=e${i + 4}]`),
    ];
    const view = buildCandidates(parseSnapshot(lines.join('\n')), viewport, 'filter the pages by the word tool', 3);
    expect(view.text.split('\n')).toEqual([
      '1 button "Alpha"',
      '2 button "Beta"',
      '3 textbox "Search Pages..."',
      '... (3 less likely elements not shown)',
    ]);
    expect(view).toMatchObject({ total: 6, visible: 6, shown: 3 });
  });

  it('skips unnamed generic elements and iframes', () => {
    const view = buildCandidates(parseSnapshot('- generic [ref=e1]\n- iframe [ref=e2]\n- button "Go" [ref=e3]'), viewport, '', 10);
    expect(view.candidates.map((c) => c.entry.ref)).toEqual(['e3']);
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

**Verify:** `npx vitest run tests/author-candidates.test.ts` → `4 passed`.

---

## Prompt 9: src/author/plan.ts

**Context:** The plan step: `makePlan` renders the two plan prompts from the settings, asks for `{"steps": [...]}` (at most 12 in the schema sent to the server, at most 8 kept, spaces tidied, empty steps removed) and asks again when no step is left.
**Target File:** `src/author/plan.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { chatJson, toJsonSchema, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';

export interface PlanInput {
  goal: string;
  title: string;
  url: string;
  product: string;
  system: string[];
  user: string[];
}

export interface PlanResult {
  steps: string[];
  attempts: number;
  promptTokens: number;
  completionTokens: number;
}

export async function makePlan(
  client: LlmClient,
  input: PlanInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<PlanResult> {
  const vars = { product: input.product, goal: input.goal, title: input.title, url: input.url };
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorPlanSystem');
  const user = renderTemplate(input.user, vars, 'ai.prompt.authorPlan');
  const forServer = z.object({ steps: z.array(z.string()).min(1).max(12) });
  const validating = z
    .object({ steps: z.array(z.string()) })
    .transform((v) => ({ steps: v.steps.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s !== '').slice(0, 8) }))
    .superRefine((v, ctx) => {
      if (v.steps.length === 0) ctx.addIssue({ code: 'custom', message: 'write at least one step', path: ['steps'] });
    });
  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'plan',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  return {
    steps: result.value.steps,
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; the errors must name only files of this plan. Final check is after Prompt 16.

---

## Prompt 10: tests/author-plan.test.ts

**Context:** Tests for the plan step.
**Target File:** `tests/author-plan.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { makePlan } from '../src/author/plan';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 12, promptTokens: 80 };
  }
}

const config = resolveConfig({});
const input = {
  goal: 'filter the pages by the word tool',
  title: 'App',
  url: 'http://app.test/',
  product: 'Product: GSC',
  system: config.ai.prompt.authorPlanSystem,
  user: config.ai.prompt.authorPlan,
};

describe('makePlan', () => {
  it('builds the prompts from the settings and returns tidy steps', async () => {
    const client = new ScriptedClient([{ steps: ['  Type tool into the   Search Pages box ', '', 'Press Enter'] }]);
    const plan = await makePlan(client, input);
    expect(plan.steps).toEqual(['Type tool into the Search Pages box', 'Press Enter']);
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('You plan how to reach a goal on a web page.');
    expect(String(user.content)).toContain('Product: GSC');
    expect(String(user.content)).toContain('Goal: filter the pages by the word tool');
    expect(String(user.content)).toContain('Page: App (http://app.test/)');
    const schema = client.requests[0].jsonSchema?.schema as { properties: { steps: { maxItems: number } } };
    expect(schema.properties.steps.maxItems).toBe(12);
  });

  it('asks again when no step is left', async () => {
    const client = new ScriptedClient([{ steps: ['   '] }, { steps: ['Click Apply'] }]);
    const plan = await makePlan(client, input);
    expect(plan.attempts).toBe(2);
    expect(plan.steps).toEqual(['Click Apply']);
  });

  it('keeps at most eight steps', async () => {
    const many = Array.from({ length: 11 }, (_, i) => `Step ${i + 1}`);
    const plan = await makePlan(new ScriptedClient([{ steps: many }]), input);
    expect(plan.steps).toHaveLength(8);
  });
});
```

**Verify:** `npx vitest run tests/author-plan.test.ts` → `3 passed`.

---

## Prompt 11: src/author/decide.ts

**Context:** The decision now answers with an element number (0 for done), sends the screenshot as an image part before the text when there is one, fills `{{plan}}` and `{{view}}`, and refuses an action that was already done twice in the recent steps (the old "page did not change" rule is replaced by this one, because a toggle changes the page every time).
**Target File:** `src/author/decide.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { z } from 'zod';
import { chatJson, toJsonSchema, type ChatMessage, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import type { CandidateView } from './candidates';
import { allowedRoles, roleAllows, type ActionChoice, type AuthorAction } from './statement';

export interface AuthorDecision {
  action: AuthorAction | 'done';
  element: number;
  ref: string;
  value: string;
  reason: string;
}

export interface DecideInput {
  goal: string;
  url: string;
  title: string;
  product: string;
  plan: string[];
  history: string[];
  view: CandidateView;
  image: string | null;
  imageNote: string;
  recent: ActionChoice[];
  system: string[];
  user: string[];
}

export interface DecideResult {
  decision: AuthorDecision;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check', 'done'] as const;

export function authorVars(input: DecideInput): Record<string, string> {
  return {
    product: input.product,
    goal: input.goal,
    title: input.title,
    url: input.url,
    plan: input.plan.length > 0 ? `Plan:\n${input.plan.map((step, i) => `${i + 1}. ${step}`).join('\n')}` : '',
    view: input.image !== null ? input.imageNote : '',
    history: input.history.length > 0 ? `Steps so far:\n${input.history.slice(-8).join('\n')}` : '',
    elements: input.view.text,
  };
}

const same = (a: ActionChoice, b: ActionChoice): boolean => a.action === b.action && a.ref === b.ref && a.value === b.value;

export async function decideNext(
  client: LlmClient,
  input: DecideInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<DecideResult> {
  const vars = authorVars(input);
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorSystem');
  const text = renderTemplate(input.user, vars, 'ai.prompt.author');
  const byNumber = new Map(input.view.candidates.map((c) => [c.n, c.entry]));
  const numbers = input.view.candidates.map((c) => c.n);

  const forServer = z.object({
    action: z.enum(ACTIONS),
    element: z.number().int().min(0).max(Math.max(numbers.length, 1)),
    value: z.string(),
    reason: z.string(),
  });
  const validating = z
    .object({ action: z.string(), element: z.number(), value: z.string(), reason: z.string() })
    .superRefine((d, ctx) => {
      const problem = (message: string): void => ctx.addIssue({ code: 'custom', message, path: ['action'] });
      if (!(ACTIONS as readonly string[]).includes(d.action)) {
        problem(`action "${d.action}" is not one of ${ACTIONS.join(', ')}`);
        return;
      }
      if (d.action === 'done') return;
      const action = d.action as AuthorAction;
      const entry = byNumber.get(d.element);
      if (entry === undefined) {
        problem(`element ${d.element} is not in the list; use a number from 1 to ${numbers.length}`);
        return;
      }
      if (!roleAllows(action, entry.role)) {
        problem(`${action} cannot be used on a ${entry.role} (element ${d.element}); ${action} works on: ${(allowedRoles(action) ?? []).join(', ')}`);
        return;
      }
      if ((action === 'fill' || action === 'select' || action === 'press') && d.value.trim() === '') {
        problem(`${action} needs a non-empty value`);
        return;
      }
      const choice: ActionChoice = { action, ref: entry.ref as string, value: d.value };
      const times = input.recent.filter((r) => same(r, choice)).length;
      if (times >= 2) problem(`this exact action was already done ${times} times; choose another element, do the next step of the plan, or say done`);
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
    name: 'action',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  const d = result.value;
  const entry = byNumber.get(d.element);
  return {
    decision: {
      action: d.action as AuthorAction | 'done',
      element: d.element,
      ref: d.action === 'done' || entry === undefined ? '' : (entry.ref as string),
      value: d.value,
      reason: d.reason,
    },
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; the errors must name only files of this plan. Final check is after Prompt 16.

---

## Prompt 12: tests/author-decide.test.ts

**Context:** Tests for the decision with numbers, the image part, the plan and the repeat rule.
**Target File:** `tests/author-decide.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildCandidates } from '../src/author/candidates';
import { decideNext, type DecideInput } from '../src/author/decide';
import { parseSnapshot } from '../src/author/snapshot';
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
  [
    '- heading "Pages" [level=1]',
    '- button "Last 30 Days" [ref=e11] [cursor=pointer]',
    '- textbox "Search Pages..." [ref=e12]',
    '- button "Apply" [ref=e13] [cursor=pointer]',
  ].join('\n'),
);
const view = buildCandidates(entries, { width: 1280, height: 800 }, 'filter the pages by tool', 40);

function input(over: Partial<DecideInput> = {}): DecideInput {
  return {
    goal: 'filter the pages by the word tool',
    url: 'http://app.test/',
    title: 'App',
    product: 'Product: GSC\nAbout: Explore search data',
    plan: [],
    history: [],
    view,
    image: null,
    imageNote: 'A screenshot of the page is attached.',
    recent: [],
    system: config.ai.prompt.authorSystem,
    user: config.ai.prompt.author,
    ...over,
  };
}

const act = (action: string, element: number, value = '', reason = 'because') => ({ action, element, value, reason });
const lastOf = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('decideNext', () => {
  it('builds the prompts from the settings and maps the element number to the reference', async () => {
    const client = new ScriptedClient([act('fill', 2, 'tool')]);
    const result = await decideNext(
      client,
      input({ plan: ['Type tool into the Search Pages box', 'Press Enter'], history: ['1. click button "Last 30 Days" -> the page changed'] }),
    );
    expect(result.decision).toEqual({ action: 'fill', element: 2, ref: 'e12', value: 'tool', reason: 'because' });
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('numbered in a list');
    const text = String(user.content);
    expect(text).toContain('Product: GSC');
    expect(text).toContain('Goal: filter the pages by the word tool');
    expect(text).toContain('Plan:\n1. Type tool into the Search Pages box\n2. Press Enter');
    expect(text).toContain('Steps so far:\n1. click button "Last 30 Days" -> the page changed');
    expect(text).toContain('Elements you can use (the number comes first):');
    expect(text).toContain('2 textbox "Search Pages..."');
    expect(text).not.toContain('screenshot');
  });

  it('sends the screenshot as an image part before the text when there is one', async () => {
    const client = new ScriptedClient([act('done', 0)]);
    const image = 'data:image/jpeg;base64,AAAA';
    await decideNext(client, input({ image, imageNote: 'A screenshot of the page is attached. The red numbers are the numbers in the list.' }));
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0]).toEqual({ type: 'image_url', image_url: { url: image } });
    expect(content[1].type).toBe('text');
    expect(String(content[1].text)).toContain('The red numbers are the numbers in the list.');
  });

  it('sends back an element number that is not in the list', async () => {
    const client = new ScriptedClient([act('click', 99), act('click', 1)]);
    const result = await decideNext(client, input());
    expect(result.attempts).toBe(2);
    expect(lastOf(client.requests[1])).toContain('element 99 is not in the list; use a number from 1 to 3');
  });

  it('refuses an action that does not fit the element, and an empty value', async () => {
    const client = new ScriptedClient([act('fill', 1, 'x'), act('fill', 2, ''), act('fill', 2, 'tool')]);
    const result = await decideNext(client, input());
    expect(result.decision).toMatchObject({ action: 'fill', element: 2, value: 'tool' });
    expect(lastOf(client.requests[1])).toContain('fill cannot be used on a button (element 1); fill works on: textbox, searchbox, spinbutton, combobox');
    expect(lastOf(client.requests[2])).toContain('fill needs a non-empty value');
  });

  it('accepts done with element 0', async () => {
    const result = await decideNext(new ScriptedClient([act('done', 0)]), input());
    expect(result.decision).toMatchObject({ action: 'done', element: 0, ref: '' });
  });

  it('refuses an action that was already done twice, but allows it once', async () => {
    const choice = { action: 'click' as const, ref: 'e11', value: '' };
    const once = await decideNext(new ScriptedClient([act('click', 1)]), input({ recent: [choice] }));
    expect(once.attempts).toBe(1);
    const client = new ScriptedClient([act('click', 1), act('click', 3)]);
    const twice = await decideNext(client, input({ recent: [choice, choice] }));
    expect(twice.decision.ref).toBe('e13');
    expect(lastOf(client.requests[1])).toContain('this exact action was already done 2 times');
  });
});
```

**Verify:** `npx vitest run tests/author-decide.test.ts` → `6 passed`.

---

## Prompt 13: src/author/page.ts

**Context:** The page interface gets `viewport()` and `screenshot(marks)`; `OpenPageOptions` gets `imageQuality`; `Mark` is a numbered box.
**Target File:** `src/author/page.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import type { ActionChoice } from './statement';

export interface Mark {
  n: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProbePage {
  url(): string;
  title(): Promise<string>;
  viewport(): { width: number; height: number };
  snapshot(): Promise<string>;
  screenshot(marks: Mark[]): Promise<string>;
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

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; the errors must name only files of this plan. Final check is after Prompt 16.

---

## Prompt 14: src/author/browser.ts

**Context:** The real page: the snapshot with `boxes: true`, `screenshot(marks)` (draws the numbered red boxes with an overlay, takes a JPEG of the viewport with the quality of the settings, removes the overlay in a `finally`). The two page scripts are plain strings because the TypeScript loader rewrites functions in a way that breaks `page.evaluate`. Not covered by tests (it needs a browser).
**Target File:** `src/author/browser.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { Mark, OpenPageOptions, ProbePage } from './page';

// Plain strings: the TypeScript loader rewrites functions in a way that breaks page.evaluate.
const MARKS_SCRIPT = `(items) => {
  const layer = document.createElement('div');
  layer.id = '__pdg_marks';
  layer.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647';
  for (const m of items) {
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:' + m.x + 'px;top:' + m.y + 'px;width:' + m.width + 'px;height:' + m.height + 'px;outline:2px solid #e11d48';
    const label = document.createElement('span');
    label.textContent = String(m.n);
    label.style.cssText = 'position:absolute;left:0;top:0;transform:translateY(-100%);background:#e11d48;color:#fff;font:bold 12px/14px sans-serif;padding:0 3px';
    box.appendChild(label);
    layer.appendChild(box);
  }
  document.documentElement.appendChild(layer);
}`;
const REMOVE_MARKS_SCRIPT = `(() => { const layer = document.getElementById('__pdg_marks'); if (layer) layer.remove(); })()`;

export async function openPlaywrightPage(url: string, opts: OpenPageOptions): Promise<ProbePage> {
  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    ...(opts.loadStorage !== undefined ? { storageState: opts.loadStorage } : {}),
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(opts.settleMs);
  return {
    url: () => page.url(),
    title: () => page.title(),
    viewport: () => ({ width: opts.width, height: opts.height }),
    snapshot: () => page.locator('body').ariaSnapshot({ mode: 'ai', boxes: true }),
    screenshot: async (marks: Mark[]): Promise<string> => {
      if (marks.length > 0) await page.evaluate(MARKS_SCRIPT, marks);
      try {
        const buffer = await page.screenshot({ type: 'jpeg', quality: opts.imageQuality });
        return `data:image/jpeg;base64,${buffer.toString('base64')}`;
      } finally {
        if (marks.length > 0) await page.evaluate(REMOVE_MARKS_SCRIPT);
      }
    },
    act: async (choice: ActionChoice): Promise<void> => {
      const locator = page.locator(`aria-ref=${choice.ref}`);
      if (choice.action === 'click') await locator.click({ timeout: 5000 });
      else if (choice.action === 'fill') await locator.fill(choice.value, { timeout: 5000 });
      else if (choice.action === 'press') await locator.press(choice.value, { timeout: 5000 });
      else if (choice.action === 'select') await locator.selectOption(choice.value, { timeout: 5000 });
      else await locator.check({ timeout: 5000 });
    },
    settle: async (ms: number): Promise<void> => {
      await page.waitForLoadState('domcontentloaded').catch(() => undefined);
      await page.waitForTimeout(ms);
    },
    close: async (): Promise<void> => {
      await browser.close();
    },
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; the errors must name only files of this plan. Final check is after Prompt 16.

---

## Prompt 15: src/stages/author-probe.ts

**Context:** The loop with the new pieces: options `vision` and `plan`, the plan step before the first decision (a failed plan is reported and the probe goes on without it), the candidate view and the screenshot at every step (saved as `.build/author-probe/step-NN.jpg` next to the details file), element numbers in the output (`elements shown/visible/total`), and the recent actions for the repeat rule. The page opener is still loaded with `require`.
**Target File:** `src/stages/author-probe.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { buildCandidates } from '../author/candidates';
import { decideNext } from '../author/decide';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { makePlan } from '../author/plan';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export type VisionMode = 'off' | 'screenshot' | 'marks';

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
  plan?: boolean;
  out?: string | null;
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export type StepOutcome = 'done' | 'not executed' | 'changed' | 'unchanged' | 'failed' | 'blocked';

export interface ProbeStep {
  n: number;
  action: string;
  element: number;
  ref: string;
  value: string;
  reason: string;
  description: string;
  statement: string | null;
  approximate: boolean;
  attempts: number;
  ms: number;
  promptTokens: number;
  elements: string;
  image: string | null;
  outcome: StepOutcome;
  note: string | null;
}

export interface ProbeResult {
  url: string;
  goal: string;
  execute: boolean;
  role: string;
  model: string;
  vision: VisionMode;
  plan: string[];
  planNote: string | null;
  steps: ProbeStep[];
  stopped: string;
  totalMs: number;
  statements: string[];
  firstElements: string;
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
const shortMessage = (e: unknown): string => String((e as Error).message ?? e).split('\n')[0].slice(0, 160);

export async function authorProbe(opts: AuthorProbeOptions): Promise<ProbeResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, opts.demo);
  const author = config.ai.author;
  const role = author.role as 'narration' | 'implementer';
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);
  const execute = opts.execute === true;
  const vision: VisionMode = opts.vision ?? author.vision;
  const usePlan = opts.plan ?? author.plan;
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

  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const history: string[] = [];
  const recent: ActionChoice[] = [];
  let plan: string[] = [];
  let planNote: string | null = null;
  let failures = 0;
  let stopped = 'step limit';
  let firstElements = '';
  const started = Date.now();

  try {
    let text = await page.snapshot();
    if (usePlan) {
      try {
        const made = await makePlan(
          client,
          {
            goal: opts.goal,
            title: await page.title(),
            url: page.url(),
            product: product.join('\n'),
            system: config.ai.prompt.authorPlanSystem,
            user: config.ai.prompt.authorPlan,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
        plan = made.steps;
      } catch (e) {
        planNote = `no plan: ${shortMessage(e)}`;
      }
    }

    for (let n = 1; n <= maxSteps; n++) {
      const entries = parseSnapshot(text);
      const viewport = page.viewport();
      const view = buildCandidates(entries, viewport, `${opts.goal} ${plan.join(' ')}`, author.maxElements);
      let image: string | null = null;
      let imageFile: string | null = null;
      if (vision !== 'off') {
        const marks =
          vision === 'marks'
            ? view.candidates.flatMap((c) => (c.entry.absBox === null ? [] : [{ n: c.n, ...c.entry.absBox }]))
            : [];
        image = await page.screenshot(marks);
        if (screensDir !== null) {
          fs.mkdirSync(screensDir, { recursive: true });
          imageFile = path.join(screensDir, `step-${String(n).padStart(2, '0')}.jpg`);
          fs.writeFileSync(imageFile, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
        }
      }
      const t0 = Date.now();
      let result;
      try {
        result = await decideNext(
          client,
          {
            goal: opts.goal,
            url: page.url(),
            title: await page.title(),
            product: product.join('\n'),
            plan,
            history,
            view,
            image,
            imageNote:
              vision === 'marks'
                ? 'A screenshot of the page is attached. The red numbers on it are the numbers of the elements in the list.'
                : 'A screenshot of the page is attached.',
            recent: recent.slice(-4),
            system: config.ai.prompt.authorSystem,
            user: config.ai.prompt.author,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
      } catch (e) {
        steps.push({
          n, action: '', element: 0, ref: '', value: '', reason: '', description: '', statement: null, approximate: false,
          attempts: 0, ms: Date.now() - t0, promptTokens: 0, elements: '', image: imageFile, outcome: 'failed', note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      if (n === 1) firstElements = view.text;
      const d = result.decision;
      const base = {
        n, action: d.action, element: d.element, ref: d.ref, value: d.value, reason: d.reason,
        attempts: result.attempts, ms: Date.now() - t0, promptTokens: result.promptTokens,
        elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
      };
      if (d.action === 'done') {
        steps.push({ ...base, description: 'done', statement: null, approximate: false, outcome: 'done', note: null });
        stopped = 'done';
        break;
      }
      const choice: ActionChoice = { action: d.action, ref: d.ref, value: d.value };
      const entry = entries.find((e) => e.ref === d.ref);
      const description = describeChoice(choice, entry);
      const statement = statementFor(choice, entries);
      const stmt = { statement: statement?.text ?? null, approximate: statement?.approximate ?? false };

      const blocked = entry === undefined ? null : blockedReason(entry, opts.goal, author.blockWords);
      if (blocked !== null) {
        steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: blocked });
        history.push(`${n}. ${description} -> not done: ${blocked}`);
        if (++failures >= 3) {
          stopped = 'too many blocked or failed steps';
          break;
        }
        continue;
      }
      if (!execute) {
        steps.push({ ...base, description, ...stmt, outcome: 'not executed', note: null });
        stopped = 'decision only (add --execute to run it and continue)';
        break;
      }
      recent.push(choice);
      try {
        await page.act(choice);
        await page.settle(author.settleMs);
      } catch (e) {
        steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e) });
        history.push(`${n}. ${description} -> failed: ${shortMessage(e)}`);
        if (++failures >= 3) {
          stopped = 'too many blocked or failed steps';
          break;
        }
        text = await page.snapshot();
        continue;
      }
      const after = await page.snapshot();
      const changed = hashOf(after) !== hashOf(text);
      steps.push({ ...base, description, ...stmt, outcome: changed ? 'changed' : 'unchanged', note: null });
      if (statement !== null) statements.push(statement.text);
      history.push(`${n}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}`);
      failures = 0;
      text = after;
      if (new URL(page.url()).origin !== startOrigin) {
        stopped = 'the page left the site';
        break;
      }
    }
  } finally {
    await page.close();
  }

  const result: ProbeResult = {
    url: opts.url, goal: opts.goal, execute, role, model: settings.model, vision, plan, planNote,
    steps, stopped, totalMs: Date.now() - started, statements, firstElements, file: null,
  };
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function formatProbe(result: ProbeResult): string {
  const lines: string[] = [`goal: ${result.goal}`, `model: ${result.model} (ai.${result.role}), vision: ${result.vision}`];
  if (result.plan.length > 0) lines.push('plan:', ...result.plan.map((s, i) => `  ${i + 1}. ${s}`));
  if (result.planNote !== null) lines.push(result.planNote);
  lines.push('');
  for (const s of result.steps) {
    if (s.outcome === 'failed' && s.action === '') {
      lines.push(`step ${s.n}  failed: ${s.note}`);
      continue;
    }
    lines.push(
      `step ${s.n}  ${s.description}  [element ${s.element}]  ${s.outcome}  attempts ${s.attempts}  ${(s.ms / 1000).toFixed(1)} s  prompt ${s.promptTokens} tokens  elements shown/visible/total ${s.elements}`,
    );
    if (s.statement !== null) lines.push(`        ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
    if (s.reason !== '') lines.push(`        reason: ${s.reason}`);
    if (s.note !== null) lines.push(`        note: ${s.note}`);
    if (s.image !== null) lines.push(`        screenshot: ${path.relative(process.cwd(), s.image)}`);
  }
  lines.push('', `stopped: ${result.stopped} after ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (all author files are replaced now).

---

## Prompt 16: tests/author-probe.test.ts

**Context:** Tests for the loop: decision only, execute until done, the destructive-word guard, a failed action, a repeated action, leaving the site and the step limit, no valid answer, the details file, the plan (and a failing plan), vision marks (viewport filtering, marks, image part, screenshot file) and plain screenshots.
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
import type { Mark, ProbePage } from '../src/author/page';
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
  shots: Mark[][] = [];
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
  async screenshot(marks: Mark[]): Promise<string> {
    this.shots.push(marks);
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

const B0 = [
  '- button "Last 30 Days" [ref=e1] [cursor=pointer] [box=100,50,120,32]',
  '- textbox "Search Pages..." [ref=e2] [box=300,50,200,32]',
  '- button "Far below" [ref=e3] [box=100,2000,80,30]',
].join('\n');

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data', author: { settleMs: 0 } } });
const act = (action: string, element: number, value = '') => ({ action, element, value, reason: 'r' });
const opts = (page: FakePage, client: LlmClient, extra: Record<string, unknown> = {}) => ({
  url: 'http://app.test/',
  goal: 'filter the pages by tool',
  config,
  client,
  openPage: async () => page,
  out: null,
  plan: false,
  ...extra,
});

describe('authorProbe', () => {
  it('without --execute it makes one decision, does not touch the page and prints the statement', async () => {
    const page = new FakePage([S0]);
    const result = await authorProbe(opts(page, new ScriptedClient([act('click', 1)])));
    expect(page.acts).toEqual([]);
    expect(page.closed).toBe(true);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toMatchObject({
      outcome: 'not executed',
      statement: "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      elements: '3/3/3',
    });
    expect(result.stopped).toContain('decision only');
    expect(result.statements).toEqual([]);
    expect(result.firstElements).toContain('1 button "Last 30 Days"');
  });

  it('with --execute it runs the steps until the model says done and collects the statements', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([act('click', 1), act('fill', 2, 'tool'), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(page.acts.map((a) => a.action)).toEqual(['click', 'fill']);
    expect(result.steps.map((s) => s.outcome)).toEqual(['changed', 'changed', 'done']);
    expect(result.statements).toEqual([
      "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
    ]);
    expect(result.stopped).toBe('done');
  });

  it('does not run a destructive action the goal does not ask for, and tells the model', async () => {
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([act('click', 3), act('click', 1), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['blocked', 'changed', 'done']);
    expect(page.acts.map((a) => a.ref)).toEqual(['e1']);
    expect(result.steps[0].note).toContain('"delete"');
    const entry = parseSnapshot(S0).find((e) => e.ref === 'e3')!;
    expect(blockedReason(entry, 'delete the report', ['delete'])).toBeNull();
    expect(blockedReason(entry, 'filter pages', ['delete'])).toContain('looks destructive');
  });

  it('a failed action is reported to the model and the loop goes on', async () => {
    const page = new FakePage([S0, S1], { failActs: [1] });
    const client = new ScriptedClient([act('click', 1), act('click', 2), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['failed', 'changed', 'done']);
    expect(result.steps[0].note).toBe('locator.click: Timeout 5000ms exceeded.');
    expect(result.statements).toHaveLength(1);
  });

  it('an action that changes nothing is reported, and a third identical action is refused', async () => {
    const page = new FakePage([S0, S0, S0]);
    const client = new ScriptedClient([act('click', 1), act('click', 1), act('click', 1), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['unchanged', 'unchanged', 'done']);
    expect(result.steps[2].attempts).toBe(2);
  });

  it('stops when the page leaves the site, and at the step limit', async () => {
    const left = new FakePage([S0, S1], { urls: ['http://app.test/', 'http://other.test/'] });
    const first = await authorProbe(opts(left, new ScriptedClient([act('click', 1)]), { execute: true }));
    expect(first.stopped).toBe('the page left the site');

    const page = new FakePage([S0, S1, S2, S3]);
    const client = new ScriptedClient([act('click', 1), act('click', 2), act('click', 4)]);
    const limited = await authorProbe(opts(page, client, { execute: true, steps: 2 }));
    expect(limited.steps).toHaveLength(2);
    expect(limited.stopped).toBe('step limit');
  });

  it('stops with the reason when the model gives no valid answer', async () => {
    const bad = act('click', 99);
    const result = await authorProbe(opts(new FakePage([S0]), new ScriptedClient([bad, bad, bad]), { execute: true }));
    expect(result.stopped).toBe('the model gave no valid answer');
    expect(result.steps[0].outcome).toBe('failed');
    expect(result.steps[0].note).toContain('not in the list');
  });

  it('writes the details file and words the result', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([act('click', 1), act('done', 0)]);
    const result = await authorProbe(opts(page, client, { execute: true, out }));
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).steps).toHaveLength(2);
    const text = formatProbe(result);
    expect(text).toContain('step 1  click button "Last 30 Days"  [element 1]  changed');
    expect(text).toContain("await page.getByRole('button', { name: 'Last 30 Days' }).click();");
    expect(text).toContain('stopped: done after 2 steps');
    expect(text).toContain('statements that worked:');
  });

  it('makes a plan first and shows it to the model at every step', async () => {
    const client = new ScriptedClient([{ steps: ['Click Last 30 Days', 'Type tool'] }, act('click', 1)]);
    const result = await authorProbe(opts(new FakePage([S0]), client, { plan: true }));
    expect(result.plan).toEqual(['Click Last 30 Days', 'Type tool']);
    expect(String(client.requests[1].messages[1].content)).toContain('Plan:\n1. Click Last 30 Days\n2. Type tool');
    expect(formatProbe(result)).toContain('plan:\n  1. Click Last 30 Days\n  2. Type tool');
  });

  it('a plan that fails is reported and the probe goes on without it', async () => {
    const bad = { steps: [] };
    const client = new ScriptedClient([bad, bad, bad, act('click', 1)]);
    const result = await authorProbe(opts(new FakePage([S0]), client, { plan: true }));
    expect(result.plan).toEqual([]);
    expect(result.planNote).toContain('no plan');
    expect(result.steps[0].outcome).toBe('not executed');
  });

  it('vision marks: only elements in the viewport are listed and marked, the screenshot goes to the model and to a file', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([B0]);
    const client = new ScriptedClient([act('click', 1)]);
    const result = await authorProbe(opts(page, client, { vision: 'marks', out }));
    expect(page.shots[0]).toEqual([
      { n: 1, x: 100, y: 50, width: 120, height: 32 },
      { n: 2, x: 300, y: 50, width: 200, height: 32 },
    ]);
    expect(result.firstElements).not.toContain('Far below');
    expect(result.steps[0].elements).toBe('2/2/3');
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(content[0].type).toBe('image_url');
    expect(String(content[1].text)).toContain('The red numbers on it are the numbers of the elements in the list.');
    const file = path.join(path.dirname(out), 'author-probe', 'step-01.jpg');
    expect(fs.existsSync(file)).toBe(true);
    expect(result.steps[0].image).toBe(file);
  });

  it('vision screenshot: the picture has no marks', async () => {
    const page = new FakePage([B0]);
    const client = new ScriptedClient([act('click', 1)]);
    await authorProbe(opts(page, client, { vision: 'screenshot' }));
    expect(page.shots[0]).toEqual([]);
    const content = client.requests[0].messages[1].content as { type: string; [k: string]: unknown }[];
    expect(String(content[1].text)).toContain('A screenshot of the page is attached.');
    expect(String(content[1].text)).not.toContain('red numbers');
  });
});
```

**Verify:** `npx vitest run tests/author-statement.test.ts tests/author-snapshot.test.ts tests/author-candidates.test.ts tests/author-plan.test.ts tests/author-decide.test.ts tests/author-probe.test.ts` → `35 passed`.

---

## Prompt 17: src/cli.ts

**Context:** Two new options of `author-probe`: `--vision <mode>` and `--no-plan`. Four edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `  .option('--headed', 'show the browser')`
Instruction: add these two lines directly after it.
```ts
  .option('--vision <mode>', 'give the model a picture of the page: off, screenshot or marks (numbered boxes); default: ai.author.vision')
  .option('--no-plan', 'do not let the model write a plan first')
```

**Change 2:**
Identifier: the line `        steps?: string;`
Instruction: add these two lines directly after it.
```ts
        vision?: string;
        plan?: boolean;
```

**Change 3:**
Identifier: the line `      if (steps !== undefined && !(steps >= 1)) throw new Error('--steps must be a positive number');`
Instruction: add these three lines directly after it.
```ts
      if (options.vision !== undefined && !['off', 'screenshot', 'marks'].includes(options.vision)) {
        throw new Error('--vision must be off, screenshot or marks');
      }
```

**Change 4:**
Identifier: the line `        execute: options.execute,`
Instruction: add these two lines directly after it.
```ts
        vision: options.vision as 'off' | 'screenshot' | 'marks' | undefined,
        plan: options.plan === false ? false : undefined,
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js author-probe --help
```
Expected: `tsc` no output; the help lists `--vision <mode>` and `--no-plan`.

---

## Prompt 18: docs/ai.md

**Context:** Document the new options in the `author-probe` section. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the sentence `Elements inside an iframe get an approximate statement.` (the end of the `pdg author-probe` paragraph)
Instruction: replace that sentence with the following text (the sentence stays, the new paragraph follows after a blank line).
````markdown
Elements inside an iframe get an approximate statement.

What the model is shown: only elements inside the viewport (the snapshot has bounding boxes), numbered 1..N, at most `ai.author.maxElements`; when there are more, the ones whose names share words with the goal and the plan are kept. The model answers with the number. A plan (2 to 6 short steps, one extra model call) is written first and shown at every step (`--no-plan` or `ai.author.plan: false` switches it off). `--vision screenshot` attaches a JPEG of the viewport, `--vision marks` also draws the number on every listed element; the pictures are saved as `.build/author-probe/step-NN.jpg`. An action that was already done twice in the last four steps is refused. The tool does not scroll: a goal that needs something below the visible part fails.
````

**Verify:** `grep -n "What the model is shown" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-7 applied (99 test files, 529 tests), the totals are 101 test files and 539 tests (529 + 10).
2. `node bin/pdg.js config-show ai.author --demo gsc-demo` and check that the model (`ai.narration`) accepts images: `node bin/pdg.js llm-check --role narration --image <any screenshot, for example one of .build/gsc-demo/observe/*.png>` (the image check of `llm-check` shows whether the server answers a picture).
3. The experiment, one goal, four settings (each prints the plan, the steps and the time). Use the goal that failed first:
```
G="filter the pages by the word tool"
U=http://localhost:8000/tools/gsc-insight/app/index.html
node bin/pdg.js author-probe $U --goal "$G" --demo gsc-demo --execute --steps 6 --no-plan --headed                     # A: only visible elements, numbered
node bin/pdg.js author-probe $U --goal "$G" --demo gsc-demo --execute --steps 6 --headed                               # B: A + plan
node bin/pdg.js author-probe $U --goal "$G" --demo gsc-demo --execute --steps 6 --vision screenshot --headed           # C: B + screenshot
node bin/pdg.js author-probe $U --goal "$G" --demo gsc-demo --execute --steps 6 --vision marks --headed                # D: B + numbered boxes
```
4. Send me the printed output of the four runs (the plan, the elements shown/visible/total per step, which element it chose, the seconds) and look at `.build/author-probe/step-01.jpg` of run D: do the red numbers sit on the right elements and can you read them? Also the first 30 lines of `firstElements` in `.build/author-probe.json`.
5. If none of A to D gets near the goal, the next experiment is the same command with a bigger text model: set `ai.implementer` (baseURL, model) and `ai.author.role: 'implementer'`.
