# prd-demo-gen — AI-10 (author-probe: fields without a name, copied lines, what a step changed)

**What your nine runs showed** (the 2B omni model with and without screenshots, and Qwen 3.6 35B-A3B)

1. **The most important finding is in your `firstSnapshot`:** the Search Pages field is
   ```
   - textbox [ref=e113] [box=673,809,571,30]:
     - /placeholder: Search Pages...
   ```
   It has **no accessible name**, only a placeholder, and my snapshot reader skipped the placeholder line and the list dropped every element without a name. So the field you need (and the Queries and Countries search fields) was never offered to any model. That is why the 2B model kept clicking `Page Filters`, `Countries Filters` and, for "united", the table cells `United States` and `United Kingdom`: the right element did not exist for it. (The unnamed month and year selects of the date picker were dropped for the same reason.)
2. **The list was mostly noise:** 193 entries, most of them headings, column headers and table cells. Only 5 elements are in the 800 px that are visible (the page is 3968 px tall), so the useful ones are below the fold, which the new list already includes, but the noise pushed the real controls out.
3. **The models copy a whole line of the list into `target`** (`checkbox 'Compare previous'`, `input "Start Date"`), which then matched nothing (`unresolved`).
4. **The history said only "changed".** After opening the date menu the model did not learn that `Custom Range...` and `Compare previous` had appeared; the 35B model guessed inputs that do not exist ("Start Date").
5. **The 35B model works but is slow and wordy:** about 25 s per answer, and its `reason` field filled with thousands of words of deliberation (one answer took 101 s, the whole run 394 s). The reason field is not needed, so it is removed. If its server has thinking switched on, `ai.narration.extra` for that server can turn it off (`chat_template_kwargs: { enable_thinking: false }`).
6. **Screenshots did not help** (+1000 tokens, +5 s per answer, decisions no better), so `--vision` stays off by default; the option remains.
7. **The loop itself behaves:** the repeat guard stopped the toggle loops, blocked and failed steps are reported, the statements are well-formed.

**What this plan changes**
- **Fields without a name:** the reader keeps `/placeholder:` lines; a field without a name is listed by its placeholder (`textbox "Search Pages..."`) and written like codegen does (`await page.getByPlaceholder('Search Pages...').fill('tool');`). A field with neither (the month and year selects) is listed as `combobox 1`, `combobox 2`, `textbox 1` ... and written as `getByRole('combobox').nth(1)`. Unnamed buttons are still left out.
- **Only controls are offered:** buttons, links, text fields, checkboxes, radios, switches, selects, options, menu items, tabs, spin buttons, sliders, tree items, and cells or rows only when the page marks them clickable. Headings, column headers, plain cells and text are not offered.
- **Copied lines are understood:** `checkbox "Compare previous"`, `"checkbox 'Compare previous'"` and `input "Start Date"` are read as the name plus a role hint; an element of that role wins, and if there is none the hint is ignored.
- **The history says what appeared:** `1. click button "Last 30 Days" -> the page changed; new elements: button "Custom Range...", checkbox "Compare previous"` (up to 8), also shown in the output as `new: ...`. The system prompt tells the model to use them.
- **No `reason` in the answer** (shorter, faster answers).
- **`--codegen`** (with `--demo`): the statements that worked are written as `.build/<demo>/codegen.ts` in the format of Playwright's codegen, so `pdg stitch <demo>` inserts them into the spec; this connects the probe to the rest of the pipeline.

**Settings:** only the default text of `ai.prompt.authorSystem` changes (one new rule, no reason); there are no new settings.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Playwright 1.64.1 is already installed.

Prompts must be run in order. Between Prompt 2 and Prompt 9 `tsc` and some author tests fail until all author files are replaced; run the full suite only at the end.

---

## Prompt 1: src/schemas/prompt-defaults.ts

**Context:** The default system prompt of the author: a rule about the new elements in the history, and no `reason` in the answer. One edit.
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
  '- The steps so far show what each step changed, including the new elements that appeared; use them.',
  '- When the whole goal is reached, answer with done true and no steps.',
  'Answer with a JSON object: {"done": false, "steps": [{"action": "<action>", "target": "<name>", "value": "<text>"}]}',
];
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: docs/config-reference.md

**Context:** Generated file (it shows the number of lines of the prompt). Do not type it by hand.
**Target File:** `docs/config-reference.md` (generated)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
node bin/pdg.js config-docs > docs/config-reference.md
```

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → all pass; `node -e "require('tsx/cjs'); console.log(require('./src/schemas/index').resolveConfig({}).ai.prompt.authorSystem.length)"` prints `10`.

---

## Prompt 3: src/author/snapshot.ts

**Context:** The snapshot reader keeps `- /placeholder: text` lines (they belong to the element above them) and gives every entry a `label`: the name, else the placeholder, else for fields without anything (`textbox`, `searchbox`, `combobox`, `spinbutton`, `checkbox`, `radio`, `switch`, `slider`, `listbox` with a reference) the role with a number (`combobox 1`, `combobox 2`); other unnamed elements have an empty label.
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
  placeholder: string | null;
  label: string;
}

const LINE = /^(\s*)- (.*)$/;
const KEY = /^([a-zA-Z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)$/;
export const FLAGS = ['checked', 'disabled', 'expanded', 'selected', 'pressed', 'active'];
export const INPUT_ROLES = ['textbox', 'searchbox', 'combobox', 'spinbutton', 'checkbox', 'radio', 'switch', 'slider', 'listbox'];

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
    if (key === '/placeholder') {
      const owner = stack[Math.floor(match[1].length / 2) - 1];
      if (owner !== undefined && after.startsWith(': ')) owner.placeholder = unquoteValue(after.slice(2));
      continue;
    }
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
      placeholder: null,
      label: '',
    };
    entries.push(entry);
    stack[depth] = entry;
  }
  const unnamed = new Map<string, number>();
  for (const entry of entries) {
    if (entry.name !== '') entry.label = entry.name;
    else if (entry.placeholder !== null) entry.label = entry.placeholder;
    else if (entry.ref !== null && INPUT_ROLES.includes(entry.role)) {
      const k = (unnamed.get(entry.role) ?? 0) + 1;
      unnamed.set(entry.role, k);
      entry.label = `${entry.role} ${k}`;
    }
  }
  return entries;
}

export function isVisible(entry: SnapshotEntry, width: number, height: number): boolean {
  const box = entry.absBox;
  if (box === null) return true;
  return box.width > 0 && box.height > 0 && box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0;
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 10.

---

## Prompt 4: tests/author-snapshot.test.ts

**Context:** Tests for the snapshot reader, with placeholders and numbered labels.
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

  it('uses the placeholder of an unnamed field as its label', () => {
    const entries = parseSnapshot(
      ['- textbox [ref=e113] [box=673,809,571,30]:', '  - /placeholder: Search Pages...', '- button "Go" [ref=e114]'].join('\n'),
    );
    expect(entries.find((e) => e.ref === 'e113')).toMatchObject({ name: '', placeholder: 'Search Pages...', label: 'Search Pages...' });
    expect(entries.find((e) => e.ref === 'e114')).toMatchObject({ placeholder: null, label: 'Go' });
  });

  it('numbers unnamed fields by role and leaves unnamed buttons without a label', () => {
    const entries = parseSnapshot(
      ['- combobox [ref=e1]: "8"', '- combobox [ref=e2]: "2026"', '- textbox [ref=e3]', '- button [ref=e4]'].join('\n'),
    );
    expect(entries.map((e) => e.label)).toEqual(['combobox 1', 'combobox 2', 'textbox 1', '']);
  });
});
```

**Verify:** `npx vitest run tests/author-snapshot.test.ts` → `7 passed`.

---

## Prompt 5: src/author/statement.ts

**Context:** Statements for fields without a name: `getByPlaceholder(...)` (with `.nth(k)` when several share the placeholder), and `getByRole(role)` with `.nth(k)` for fields with nothing at all; elements with a name are written as before. `describeChoice` uses the label.
**Target File:** `src/author/statement.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import type { SnapshotEntry } from './snapshot';

export type AuthorAction = 'click' | 'fill' | 'press' | 'select' | 'check';

export interface ActionChoice {
  action: AuthorAction;
  ref: string;
  value: string;
}

const ROLES: Record<AuthorAction, string[] | null> = {
  click: null,
  press: null,
  fill: ['textbox', 'searchbox', 'spinbutton', 'combobox'],
  select: ['combobox', 'listbox'],
  check: ['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'],
};

export function allowedRoles(action: AuthorAction): string[] | null {
  return ROLES[action];
}

export function roleAllows(action: AuthorAction, role: string): boolean {
  const roles = ROLES[action];
  return roles === null || roles.includes(role);
}

export function quote(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

export function describeChoice(choice: ActionChoice, entry: SnapshotEntry | undefined): string {
  const target = entry === undefined ? choice.ref : `${entry.role}${entry.label === '' ? '' : ` "${entry.label}"`}`;
  if (choice.action === 'fill') return `fill ${target} with "${choice.value}"`;
  if (choice.action === 'select') return `select "${choice.value}" in ${target}`;
  if (choice.action === 'press') return `press ${choice.value} in ${target}`;
  return `${choice.action} ${target}`;
}

export interface StatementResult {
  text: string;
  approximate: boolean;
}

export function statementFor(choice: ActionChoice, entries: SnapshotEntry[]): StatementResult | null {
  const entry = entries.find((e) => e.ref === choice.ref);
  if (entry === undefined) return null;
  const approximate = entry.frame !== '';
  const base = approximate ? "page.frameLocator('iframe').first()" : 'page';
  const inFrame = entries.filter((e) => e.ref !== null && e.frame === entry.frame);
  let locator: string;
  if (entry.name !== '') {
    const same = inFrame.filter((e) => e.role === entry.role && e.name === entry.name);
    const options = [`name: ${quote(entry.name)}`];
    const contained = inFrame.some(
      (e) => e.role === entry.role && e.name !== entry.name && e.name.toLowerCase().includes(entry.name.toLowerCase()),
    );
    if (contained) options.push('exact: true');
    locator = `${base}.getByRole(${quote(entry.role)}, { ${options.join(', ')} })`;
    if (same.length > 1) locator += `.nth(${same.findIndex((e) => e.ref === entry.ref)})`;
  } else if (entry.placeholder !== null) {
    const same = inFrame.filter((e) => e.name === '' && e.placeholder === entry.placeholder);
    locator = `${base}.getByPlaceholder(${quote(entry.placeholder)})`;
    if (same.length > 1) locator += `.nth(${same.findIndex((e) => e.ref === entry.ref)})`;
  } else {
    const same = inFrame.filter((e) => e.role === entry.role);
    locator = `${base}.getByRole(${quote(entry.role)})`;
    if (same.length > 1) locator += `.nth(${same.findIndex((e) => e.ref === entry.ref)})`;
  }
  const call =
    choice.action === 'fill'
      ? `fill(${quote(choice.value)})`
      : choice.action === 'press'
        ? `press(${quote(choice.value)})`
        : choice.action === 'select'
          ? `selectOption(${quote(choice.value)})`
          : choice.action === 'check'
            ? 'check()'
            : 'click()';
  return { text: `await ${locator}.${call};`, approximate };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 10.

---

## Prompt 6: tests/author-statement.test.ts

**Context:** Tests for the statements.
**Target File:** `tests/author-statement.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { parseSnapshot } from '../src/author/snapshot';
import { describeChoice, quote, roleAllows, statementFor } from '../src/author/statement';

const entries = parseSnapshot(
  [
    '- button "Day" [ref=e1] [cursor=pointer]',
    '- button "Week" [ref=e2] [cursor=pointer]',
    '- button "Weekday" [ref=e3] [cursor=pointer]',
    '- textbox "Search Pages..." [ref=e4]',
    '- combobox "Month" [ref=e5]',
    '- checkbox "Compare previous" [ref=e6]',
    '- button "Apply" [ref=e7]',
    '- button "Apply" [ref=e8]',
    '- iframe [ref=e9]:',
    '  - button "Go" [ref=f1e1]',
  ].join('\n'),
);

describe('statementFor', () => {
  it('builds the statement for each action', () => {
    expect(statementFor({ action: 'click', ref: 'e3', value: '' }, entries)?.text).toBe(
      "await page.getByRole('button', { name: 'Weekday' }).click();",
    );
    expect(statementFor({ action: 'fill', ref: 'e4', value: "it's a tool" }, entries)?.text).toBe(
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('it\\'s a tool');",
    );
    expect(statementFor({ action: 'press', ref: 'e4', value: 'Enter' }, entries)?.text).toBe(
      "await page.getByRole('textbox', { name: 'Search Pages...' }).press('Enter');",
    );
    expect(statementFor({ action: 'select', ref: 'e5', value: '8' }, entries)?.text).toBe(
      "await page.getByRole('combobox', { name: 'Month' }).selectOption('8');",
    );
    expect(statementFor({ action: 'check', ref: 'e6', value: '' }, entries)?.text).toBe(
      "await page.getByRole('checkbox', { name: 'Compare previous' }).check();",
    );
  });

  it('adds exact when another name contains this one, and nth for identical elements', () => {
    expect(statementFor({ action: 'click', ref: 'e1', value: '' }, entries)?.text).toBe(
      "await page.getByRole('button', { name: 'Day', exact: true }).click();",
    );
    expect(statementFor({ action: 'click', ref: 'e8', value: '' }, entries)?.text).toBe(
      "await page.getByRole('button', { name: 'Apply' }).nth(1).click();",
    );
  });

  it('marks elements inside an iframe as approximate and returns null for an unknown reference', () => {
    expect(statementFor({ action: 'click', ref: 'f1e1', value: '' }, entries)).toEqual({
      text: "await page.frameLocator('iframe').first().getByRole('button', { name: 'Go' }).click();",
      approximate: true,
    });
    expect(statementFor({ action: 'click', ref: 'e99', value: '' }, entries)).toBeNull();
  });
});

describe('roles and words', () => {
  it('checks which role an action fits', () => {
    expect(roleAllows('click', 'button')).toBe(true);
    expect(roleAllows('fill', 'textbox')).toBe(true);
    expect(roleAllows('fill', 'button')).toBe(false);
    expect(roleAllows('check', 'checkbox')).toBe(true);
    expect(roleAllows('select', 'textbox')).toBe(false);
  });

  it('quotes text and words an action', () => {
    expect(quote("a'b\\c")).toBe("'a\\'b\\\\c'");
    const entry = entries.find((e) => e.ref === 'e4');
    expect(describeChoice({ action: 'fill', ref: 'e4', value: 'tool' }, entry)).toBe('fill textbox "Search Pages..." with "tool"');
    expect(describeChoice({ action: 'press', ref: 'e4', value: 'Enter' }, entry)).toBe('press Enter in textbox "Search Pages..."');
    expect(describeChoice({ action: 'click', ref: 'e2', value: '' }, undefined)).toBe('click e2');
  });

  it('uses getByPlaceholder for a field without a name, and the role with nth for a field without anything', () => {
    const fields = parseSnapshot(
      [
        '- textbox [ref=e1]:',
        '  - /placeholder: Search Pages...',
        '- textbox [ref=e2]:',
        '  - /placeholder: Queries Search...',
        '- combobox [ref=e3]: "8"',
        '- combobox [ref=e4]: "2026"',
      ].join('\n'),
    );
    expect(statementFor({ action: 'fill', ref: 'e1', value: 'tool' }, fields)?.text).toBe(
      "await page.getByPlaceholder('Search Pages...').fill('tool');",
    );
    expect(statementFor({ action: 'select', ref: 'e4', value: '2026' }, fields)?.text).toBe(
      "await page.getByRole('combobox').nth(1).selectOption('2026');",
    );
    const same = parseSnapshot(['- textbox [ref=e1]:', '  - /placeholder: Search', '- textbox [ref=e2]:', '  - /placeholder: Search'].join('\n'));
    expect(statementFor({ action: 'press', ref: 'e2', value: 'Enter' }, same)?.text).toBe(
      "await page.getByPlaceholder('Search').nth(1).press('Enter');",
    );
    expect(describeChoice({ action: 'fill', ref: 'e1', value: 'tool' }, fields[0])).toBe('fill textbox "Search Pages..." with "tool"');
  });
});
```

**Verify:** `npx vitest run tests/author-statement.test.ts` → `6 passed`.

---

## Prompt 7: src/author/vocabulary.ts

**Context:** What the model sees: only controls (`TARGET_ROLES`; cells, grid cells and rows only when they have a pointer cursor), identified by their label; the list shows `role "label"`.
**Target File:** `src/author/vocabulary.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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
  const words = new Set(wordsOf(`${entry.label} ${entry.value ?? ''}`));
  let score = 0;
  for (const word of words) if (goalWords.has(word)) score += 2;
  if (['textbox', 'searchbox', 'combobox'].includes(entry.role) && FILL_WORDS.some((w) => goalWords.has(w))) score += 1;
  if (['checkbox', 'switch'].includes(entry.role) && CHECK_WORDS.some((w) => goalWords.has(w))) score += 1;
  return score;
}

export const TARGET_ROLES = [
  'button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'switch', 'combobox', 'listbox', 'option',
  'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'spinbutton', 'slider', 'treeitem', 'cell', 'gridcell', 'row',
];
const NEEDS_POINTER = ['cell', 'gridcell', 'row'];

export function isUsable(entry: SnapshotEntry): boolean {
  return (
    entry.ref !== null &&
    entry.label.trim() !== '' &&
    TARGET_ROLES.includes(entry.role) &&
    (!NEEDS_POINTER.includes(entry.role) || entry.pointer)
  );
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function describeElement(entry: SnapshotEntry): string {
  const name = entry.label === '' ? '' : ` "${shorten(entry.label, 80)}"`;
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

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 10.

---

## Prompt 8: tests/author-vocabulary.test.ts

**Context:** Tests for the vocabulary.
**Target File:** `tests/author-vocabulary.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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

describe('which elements are offered', () => {
  it('offers interactive roles only: no headings or column headers, cells only when they are clickable', () => {
    const entries = parseSnapshot(
      [
        '- heading "Pages" [level=3] [ref=e1]',
        '- columnheader "Clicks" [ref=e2]',
        '- cell "United States" [ref=e3]',
        '- cell "Germany" [ref=e4] [cursor=pointer]',
        '- link "Docs" [ref=e5] [cursor=pointer]',
        '- generic [ref=e6] [cursor=pointer]: E',
        '- tab "Overview" [ref=e7]',
      ].join('\n'),
    );
    const view = buildVocabulary(entries, viewport, '', 40);
    expect(view.text.split('\n')).toEqual(['cell "Germany"', 'link "Docs"', 'tab "Overview"']);
  });

  it('lists fields by placeholder or by a numbered label', () => {
    const entries = parseSnapshot(
      ['- textbox [ref=e1]:', '  - /placeholder: Search Pages...', '- combobox [ref=e2]: "8"', '- button [ref=e3]'].join('\n'),
    );
    const view = buildVocabulary(entries, viewport, 'search pages', 40);
    expect(view.text.split('\n')).toEqual(['textbox "Search Pages..."', 'combobox "combobox 1" = "8"']);
  });
});
```

**Verify:** `npx vitest run tests/author-vocabulary.test.ts` → `6 passed`.

---

## Prompt 9: src/author/resolve.ts

**Context:** Resolution works on labels; `parseTarget` reads a copied line (`role "name"`, with or without extra quotes, also `input` and `field`) into a name and a role hint; an element of the hinted role is preferred and the hint is dropped when that role has no match.
**Target File:** `src/author/resolve.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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

const ROLE_HINTS: Record<string, string[]> = {
  button: ['button'],
  link: ['link'],
  textbox: ['textbox', 'searchbox'],
  searchbox: ['searchbox', 'textbox'],
  field: ['textbox', 'searchbox', 'combobox', 'spinbutton'],
  input: ['textbox', 'searchbox', 'spinbutton'],
  checkbox: ['checkbox', 'switch'],
  switch: ['switch', 'checkbox'],
  radio: ['radio'],
  combobox: ['combobox', 'listbox'],
  select: ['combobox', 'listbox'],
  dropdown: ['combobox', 'listbox'],
  listbox: ['listbox'],
  tab: ['tab'],
  cell: ['cell', 'gridcell'],
  option: ['option', 'menuitem'],
  menuitem: ['menuitem'],
  spinbutton: ['spinbutton'],
};

const QUOTES = `"'\u201C\u201D\u2018\u2019\``;

function unquote(text: string): string {
  const t = text.trim();
  if (t.length >= 2 && QUOTES.includes(t[0]) && QUOTES.includes(t[t.length - 1])) return t.slice(1, -1).trim();
  return t;
}

// The model often copies a whole line of the list, for example: checkbox "Compare previous"
export function parseTarget(target: string): { name: string; roles: string[] | null } {
  const t = unquote(target);
  const match = /^([A-Za-z]+)\s*["'\u201C\u2018`](.*)$/.exec(t);
  if (match !== null && ROLE_HINTS[match[1].toLowerCase()] !== undefined) {
    return { name: match[2].replace(/["'\u201D\u2019`]+$/, '').trim(), roles: ROLE_HINTS[match[1].toLowerCase()] };
  }
  return { name: t, roles: null };
}

export function matchScore(entry: SnapshotEntry, target: string): number {
  const n = clean(entry.label);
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
  const parsed = parseTarget(target);
  const found = find(entries, action, parsed.name, parsed.roles, viewport);
  return found !== null || parsed.roles === null ? found : find(entries, action, parsed.name, null, viewport);
}

function find(
  entries: SnapshotEntry[],
  action: AuthorAction,
  target: string,
  roles: string[] | null,
  viewport: { width: number; height: number },
): Resolved | null {
  const wanted = clean(target);
  const scored = entries
    .filter((e) => isUsable(e) && roleAllows(action, e.role) && (roles === null || roles.includes(e.role)))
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
    .filter((e) => isUsable(e) && roleAllows(action, e.role))
    .map((entry, order) => ({ entry, order, score: matchScore(entry, parseTarget(target).name) }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows) {
    if (seen.has(row.entry.label)) continue;
    seen.add(row.entry.label);
    names.push(row.entry.label);
    if (names.length >= limit) break;
  }
  return names;
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 10.

---

## Prompt 10: tests/author-resolve.test.ts

**Context:** Tests for the resolution, with copied lines.
**Target File:** `tests/author-resolve.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { matchScore, parseTarget, resolveTarget, suggestNames } from '../src/author/resolve';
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

describe('targets copied from the list', () => {
  it('takes the name out of a copied line and remembers the role', () => {
    expect(parseTarget('checkbox "Compare previous"')).toEqual({ name: 'Compare previous', roles: ['checkbox', 'switch'] });
    expect(parseTarget(`"checkbox 'Compare previous'"`)).toEqual({ name: 'Compare previous', roles: ['checkbox', 'switch'] });
    expect(parseTarget('input "Start Date"')).toEqual({ name: 'Start Date', roles: ['textbox', 'searchbox', 'spinbutton'] });
    expect(parseTarget('Search Pages...')).toEqual({ name: 'Search Pages...', roles: null });
    expect(parseTarget('"Apply"')).toEqual({ name: 'Apply', roles: null });
    expect(parseTarget('Save "now"')).toEqual({ name: 'Save "now"', roles: null });
  });

  it('resolves a copied line, prefers the named role, and falls back when that role has no match', () => {
    expect(ref('check', 'checkbox "Compare previous"')).toBe('e5');
    expect(ref('click', 'button "Apply"')).toBe('e2');
    expect(ref('click', 'textbox "Last 30 Days"')).toBe('e1');
  });
});
```

**Verify:** `npx vitest run tests/author-resolve.test.ts` → `7 passed`.

---

## Prompt 11: src/author/steps.ts

**Context:** The answer has no `reason` any more (schema, validation and result).
**Target File:** `src/author/steps.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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
  });
  const validating = z
    .object({
      done: z.boolean(),
      steps: z.array(z.object({ action: z.string(), target: z.string(), value: z.string() })),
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
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
```

**Verify:** `npx tsc --noEmit` → may still report errors in other author files that are replaced by later prompts; they must name only files of this plan. The final check is after Prompt 10.

---

## Prompt 12: tests/author-steps.test.ts

**Context:** Tests for the step decision.
**Target File:** `tests/author-steps.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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
const answer = (steps: unknown[], done = false) => ({ done, steps });
const lastOf = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('decideSteps', () => {
  it('builds the prompts from the settings and returns the steps', async () => {
    const client = new ScriptedClient([answer([step('fill', 'Search Pages', 'tool'), step('press', 'Search Pages', 'Enter')])]);
    const result = await decideSteps(client, input({ history: ['1. click button "Last 30 Days" -> the page changed'] }));
    expect(result).toMatchObject({ done: false, attempts: 1 });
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

## Prompt 13: src/stages/author-probe.ts

**Context:** The loop with the new pieces: the history and the output list the new elements that appeared after a step (`newElements`), the answer has no reason, and the option `codegen` writes the statements that worked as a Playwright codegen file (`codegenText`; `result.codegenFile`).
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
import { buildVocabulary, isUsable } from '../author/vocabulary';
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
  codegen?: string;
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
  appeared: string[];
}

export interface ProbeAsk {
  n: number;
  ms: number;
  attempts: number;
  promptTokens: number;
  elements: string;
  image: string | null;
  done: boolean;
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
  codegenFile: string | null;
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

export function newElements(before: SnapshotEntry[], after: SnapshotEntry[], limit: number = 8): string[] {
  const key = (e: SnapshotEntry): string => `${e.role} "${e.label}"`;
  const known = new Set(before.filter(isUsable).map(key));
  const result: string[] = [];
  for (const entry of after.filter(isUsable)) {
    const k = key(entry);
    if (known.has(k) || result.includes(k)) continue;
    result.push(k);
    if (result.length >= limit) break;
  }
  return result;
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
          done: false, planned: [], note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      asks.push({
        n: ask, ms: Date.now() - t0, attempts: decided.attempts, promptTokens: decided.promptTokens,
        elements: `${view.shown}/${view.visible}/${view.total}`, image: imageFile,
        done: decided.done, planned: decided.steps, note: null,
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
          steps.push({ ...base, description: `${step.action} "${step.target}"`, statement: null, approximate: false, outcome: 'unresolved', note: 'no element with that name on the page now', appeared: [] });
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
          steps.push({ ...base, description, ...stmt, outcome: 'blocked', note: blocked, appeared: [] });
          history.push(`${steps.length}. ${description} -> not done: ${blocked}`);
          failures++;
          break;
        }
        if (recent.slice(-4).filter((r) => sameChoice(r, choice)).length >= 2) {
          steps.push({ ...base, description, ...stmt, outcome: 'repeat', note: 'the same action was already done twice', appeared: [] });
          history.push(`${steps.length}. ${description} -> not done: it was already done twice, do something else`);
          failures++;
          break;
        }
        if (!execute) {
          steps.push({ ...base, description, ...stmt, outcome: 'planned', note, appeared: [] });
          continue;
        }
        recent.push(choice);
        executed++;
        try {
          await page.act(choice);
          await page.settle(author.settleMs);
        } catch (e) {
          steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e), appeared: [] });
          history.push(`${steps.length}. ${description} -> failed: ${shortMessage(e)}`);
          failures++;
          text = await page.snapshot();
          break;
        }
        const after = await page.snapshot();
        const changed = hashOf(after) !== hashOf(text);
        const afterEntries = parseSnapshot(after);
        const appeared = changed ? newElements(entries, afterEntries) : [];
        steps.push({ ...base, description, ...stmt, outcome: changed ? 'changed' : 'unchanged', note, appeared });
        if (statement !== null) statements.push(statement.text);
        history.push(
          `${steps.length}. ${description} -> ${changed ? 'the page changed' : 'nothing changed'}${appeared.length > 0 ? `; new elements: ${appeared.join(', ')}` : ''}`,
        );
        failures = 0;
        text = after;
        entries = afterEntries;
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
    asks, steps, stopped, totalMs: Date.now() - started, statements, firstElements, firstSnapshot, file: null, codegenFile: null,
  };
  if (opts.codegen !== undefined && statements.length > 0) {
    fs.mkdirSync(path.dirname(opts.codegen), { recursive: true });
    fs.writeFileSync(opts.codegen, codegenText(opts.url, statements));
    result.codegenFile = opts.codegen;
  }
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function codegenText(url: string, statements: string[]): string {
  return [
    "import { test, expect } from '@playwright/test';",
    '',
    "test('test', async ({ page }) => {",
    `  await page.goto(${JSON.stringify(url)});`,
    ...statements.map((s) => `  ${s}`),
    '});',
    '',
  ].join('\n');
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
    if (a.image !== null) lines.push(`  screenshot: ${path.relative(process.cwd(), a.image)}`);
    for (const s of result.steps.filter((x) => x.ask === a.n)) {
      lines.push(`  step ${s.n}  ${s.description}  ${s.outcome}`);
      if (s.statement !== null) lines.push(`      ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
      if (s.note !== null) lines.push(`      note: ${s.note}`);
      if (s.appeared.length > 0) lines.push(`      new: ${s.appeared.join(', ')}`);
    }
  }
  lines.push('', `stopped: ${result.stopped} after ${result.asks.length} ask${result.asks.length === 1 ? '' : 's'} and ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.codegenFile !== null) {
    lines.push('', `codegen file: ${path.relative(process.cwd(), result.codegenFile)} (insert it into a demo spec with: pdg stitch <demo>)`);
  }
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (all author files are replaced now).

---

## Prompt 14: tests/author-probe.test.ts

**Context:** Tests for the loop, including the new elements in the history, a field with a placeholder only, and the codegen file.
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
const answer = (steps: unknown[], done = false) => ({ done, steps });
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

  it('tells the model which new elements a step made appear', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps[0].appeared).toEqual(['button "Apply"']);
    expect(String(client.requests[1].messages[1].content)).toContain(
      '1. click button "Last 30 Days" -> the page changed; new elements: button "Apply"',
    );
    expect(formatProbe(result)).toContain('new: button "Apply"');
  });

  it('a field without a name is offered by its placeholder and written with getByPlaceholder', async () => {
    const snap = ['- button "Page Filters" [ref=e1] [cursor=pointer]', '- textbox [ref=e2]:', '  - /placeholder: Search Pages...'].join('\n');
    const client = new ScriptedClient([answer([step('fill', 'textbox "Search Pages..."', 'tool'), step('press', 'Search Pages', 'Enter')])]);
    const result = await authorProbe(opts(new FakePage([snap]), client));
    expect(result.firstElements).toContain('textbox "Search Pages..."');
    expect(result.steps.map((s) => s.statement)).toEqual([
      "await page.getByPlaceholder('Search Pages...').fill('tool');",
      "await page.getByPlaceholder('Search Pages...').press('Enter');",
    ]);
  });

  it('writes the statements that worked as a codegen file for pdg stitch', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'codegen.ts');
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('fill', 'Search Pages', 'tool')]), answer([], true)]);
    const result = await authorProbe(opts(page, client, { execute: true, codegen: file }));
    expect(fs.readFileSync(file, 'utf8')).toBe(
      [
        "import { test, expect } from '@playwright/test';",
        '',
        "test('test', async ({ page }) => {",
        '  await page.goto("http://app.test/");',
        "  await page.getByRole('button', { name: 'Last 30 Days' }).click();",
        "  await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
        '});',
        '',
      ].join('\n'),
    );
    expect(result.codegenFile).toBe(file);
    expect(formatProbe(result)).toContain('codegen file: ');
  });
});
```

**Verify:** `npx vitest run tests/author-statement.test.ts tests/author-snapshot.test.ts tests/author-vocabulary.test.ts tests/author-resolve.test.ts tests/author-steps.test.ts tests/author-probe.test.ts` → `45 passed`.

---

## Prompt 15: src/cli.ts

**Context:** The option `--codegen` of `author-probe` (writes `.build/<demo>/codegen.ts`, needs `--demo`). Five edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatStitch, stitchDemo, stitchModeFromFlags } from './stages/stitch';`
Instruction: replace it with:
```ts
import { formatStitch, recordedFileOf, stitchDemo, stitchModeFromFlags } from './stages/stitch';
```

**Change 2:**
Identifier: the line that starts `  .option('--vision <mode>',`
Instruction: add this line directly after it.
```ts
  .option('--codegen', 'write the statements that worked to .build/<demo>/codegen.ts (needs --demo); insert them with pdg stitch')
```

**Change 3:**
Identifier: the line `        vision?: string;`
Instruction: add this line directly after it.
```ts
        codegen?: boolean;
```

**Change 4:**
Identifier: the line `      if (steps !== undefined && !(steps >= 1)) throw new Error('--steps must be a positive number');`
Instruction: add this line directly after it.
```ts
      if (options.codegen === true && options.demo === undefined) throw new Error('--codegen needs --demo <name>');
```

**Change 5:**
Identifier: the line `        vision: options.vision as 'off' | 'screenshot' | undefined,`
Instruction: add this line directly after it.
```ts
        codegen: options.codegen === true && options.demo !== undefined ? recordedFileOf(options.demo) : undefined,
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js author-probe --help
```
Expected: `tsc` no output; the help lists `--codegen`.

---

## Prompt 16: docs/ai.md

**Context:** Document the changes in the `author-probe` section. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the sentence `The tool does not scroll by itself; Playwright scrolls an element into view when it acts on it.` (the end of the `pdg author-probe` paragraph)
Instruction: replace that sentence with the following text (the sentence stays at the end of the paragraph).
````markdown
Only controls are offered (buttons, links, text fields, checkboxes, selects, tabs, ...; cells only when the page marks them clickable). A field without a name is listed by its placeholder (`textbox "Search Pages..."`, written as `getByPlaceholder`), and a field with neither as `combobox 1`, `textbox 2` (written with the role and `.nth`); a target copied with its role word (`checkbox "Compare previous"`) is understood. After each step the history lists the new elements that appeared, so that the model can use a menu it just opened. `--codegen --demo <name>` also writes the statements that worked as `.build/<demo>/codegen.ts`; `pdg stitch <demo>` inserts them into the spec. The tool does not scroll by itself; Playwright scrolls an element into view when it acts on it.
````

**Verify:** `grep -n "getByPlaceholder" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-9 applied (101 test files, 539 tests), the totals are 101 test files and 549 tests (539 + 10).
2. One answer, nothing touched, goal 1:
```
node bin/pdg.js author-probe $U --goal "filter the pages by the word tool" --demo gsc-demo
```
   Expected now: the first answer is a `fill` on `Search Pages...` (value `tool`), probably followed by `press Enter`, and the statements use `getByPlaceholder('Search Pages...')`. Look at `firstElements` in `.build/author-probe.json`: it should have buttons, text fields and clickable cells, no headings.
3. With the browser, the three goals (add `--codegen` to the first):
```
node bin/pdg.js author-probe $U --goal "filter the pages by the word tool" --demo gsc-demo --execute --steps 6 --headed --codegen
node bin/pdg.js author-probe $U --goal "open the Countries filter and search for united" --demo gsc-demo --execute --steps 8 --headed
node bin/pdg.js author-probe $U --goal "set the date range to September 2026 and turn on compare previous" --demo gsc-demo --execute --steps 12 --headed
```
4. If the first goal works, insert the recorded statements into a demo spec that has a `page.goto` (for example the bare demo `gsc-new` from before, or a copy of your GSC demo) and look at the result: `node bin/pdg.js stitch gsc-new --append --dry-run` first, then without `--dry-run`. The file it reads is the `.build/gsc-demo/codegen.ts` that `--codegen --demo gsc-demo` wrote; for another demo name give the file: `node bin/pdg.js stitch gsc-new .build/gsc-demo/codegen.ts --append`.
5. Send me the printed output of the runs. For the larger model, tell me whether its server has thinking switched on; the answers should be much shorter without the `reason` field.
