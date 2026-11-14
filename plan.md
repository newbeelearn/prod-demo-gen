# prd-demo-gen — AI-7 (stretch goal, step 1: `pdg author-probe`)

**Goal of the stretch:** give the tool a URL and a goal, and let the model operate the page and produce the steps (`pdg author`), which then go through `stitch`, `propose`, `narrate` and `run`. Before building that loop into the pipeline, this plan builds only a **probe** that measures whether your model can do it at all. It writes nothing into any spec.

**`pdg author-probe <url> --goal "<what to achieve>"`**
- Opens the page in Chromium (viewport of your video config, `--load-storage` for a login) and takes Playwright's **AI snapshot** of it (`locator.ariaSnapshot({ mode: 'ai' })`, available in your Playwright 1.64.1: it includes a reference such as `e12` for every element you can interact with, and the content of iframes with references such as `f1e5`).
- Shows the model a compact list of those elements (`e12 button "Apply"`, `e5 textbox "Search Pages..." = "tool"`, headings as context) with the goal and the steps so far, and asks for **one** action as JSON: `click`, `fill`, `press`, `select`, `check` or `done`, plus the reference and a value. The model never writes code: the tool turns the choice into a Playwright statement itself (`await page.getByRole('button', { name: 'Apply' }).click();`), with `exact: true` or `.nth(k)` when names clash.
- **Without `--execute`** it makes one decision on the first page state and prints it (what the model would do first, with the statement). **With `--execute`** it performs the action (`page.locator('aria-ref=e12')`), waits (`ai.author.settleMs`), takes a new snapshot and asks again, until the model says `done`, the step limit (`--steps`, default `ai.author.maxSteps`) is reached, the page leaves the site, or three steps in a row were blocked or failed.
- **Hard rules, with retries** (the model is asked again with the reason): the reference must be in the list shown; the action must fit the element (`fill` on a textbox, `check` on a checkbox, and so on); `fill`, `select` and `press` need a value; an action that was just done and changed nothing must not be repeated.
- **Guards:** an action on an element whose name contains a destructive word (`ai.author.blockWords`: delete, remove, pay, purchase, buy now, checkout, sign out, log out, logout, unsubscribe, cancel) is **not performed** unless the goal contains that word; the model is told why. Logins are not typed by the tool: use `--load-storage`.
- **Output:** one line per step (action, reference, outcome, attempts, seconds, prompt tokens, how many elements were shown of how many exist), the statement, the model's reason, and at the end the statements that worked. Details (including the element list of the first step) go to `.build/author-probe.json`.

**What the probe measures** (send me the output): seconds per decision and prompt size (does a page like GSC fit and run in reasonable time), how often the model needs a second attempt (invalid references), whether its choices reach the goal, and whether the statements are like the ones you record by hand. If the 2B model is not good enough, `ai.author.role: 'implementer'` points the same code at a bigger model (configure `ai.implementer`).

**Settings (all tunable):** `ai.prompt.authorSystem`, `ai.prompt.author` (placeholders `{{product}}`, `{{goal}}`, `{{title}}`, `{{url}}`, `{{history}}`, `{{elements}}`), `ai.author.role` (`narration` or `implementer`), `ai.author.maxElements` (80), `ai.author.settleMs` (1500), `ai.author.maxSteps` (12), `ai.author.blockWords`.

**Known limits, on purpose:** elements inside an iframe get an approximate statement (`page.frameLocator('iframe').first()...`, marked as approximate in the output); only what is in the accessibility tree is visible to the model (charts drawn on a canvas, hover-only menus, drag and drop are not); text is typed exactly as the model says it, so give a concrete goal ("filter the pages by the word tool"); the first version has no memory beyond the last eight steps.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Playwright 1.64.1 is already installed.

Prompts must be run in order. Between Prompt 2 and Prompt 4 the settings-documentation tests are expected to fail (new settings without documentation); they pass again after Prompt 4.

---

## Prompt 1: src/schemas/prompt-defaults.ts

**Context:** The default texts of the two new prompts and the list of words that block an action.
**Target File:** `src/schemas/prompt-defaults.ts` (edit)

**Change 1:**
Identifier: end of file
Instruction: add this block at the very end of the file (leave a blank line before it).
```ts
export const DEFAULT_AUTHOR_SYSTEM: string[] = [
  'You operate a web page step by step to reach a goal. You are given the list of elements you can use.',
  'Rules:',
  '- Choose exactly one next action.',
  '- "action" is one of: click, fill, press, select, check, done.',
  '- "ref" is the reference of an element from the list, for example e12. For done use an empty ref.',
  '- fill and select need a "value" (the text to type, or the option to pick). press needs a "value" with a key name such as Enter. The other actions use an empty value.',
  '- Say done when the goal is reached.',
  '- Do not repeat an action that did not change the page. Use only elements from the list.',
  'Answer with a JSON object: {"action": "<action>", "ref": "<ref>", "value": "<text>", "reason": "<short reason>"}',
];

export const DEFAULT_AUTHOR_PROMPT: string[] = [
  '{{product}}',
  'Goal: {{goal}}',
  'Page: {{title}} ({{url}})',
  '',
  '{{history}}',
  '',
  'Elements you can use (the first word of each line is the reference):',
  '{{elements}}',
  '',
  'What is the next action?',
];

export const DEFAULT_BLOCK_WORDS: string[] = [
  'delete',
  'remove',
  'pay',
  'purchase',
  'buy now',
  'checkout',
  'sign out',
  'log out',
  'logout',
  'unsubscribe',
  'cancel',
];
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/schemas/config.ts

**Context:** The new settings. Three edits: import the defaults, add the two prompts to `PromptSchema`, add `ai.author`.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: inside the import from `'./prompt-defaults'`, the line `  DEFAULT_PROPOSE_SYSTEM,`
Instruction: add these three lines directly after it.
```ts
  DEFAULT_AUTHOR_PROMPT,
  DEFAULT_AUTHOR_SYSTEM,
  DEFAULT_BLOCK_WORDS,
```

**Change 2:**
Identifier: inside `PromptSchema`, the line `  propose: z.array(z.string()).default(DEFAULT_PROPOSE_PROMPT),`
Instruction: add these two lines directly after it.
```ts
  authorSystem: z.array(z.string()).default(DEFAULT_AUTHOR_SYSTEM),
  author: z.array(z.string()).default(DEFAULT_AUTHOR_PROMPT),
```

**Change 3:**
Identifier: inside `AiSchema`, the line `  prompt: PromptSchema.prefault({}),`
Instruction: add these lines directly after it.
```ts
  author: z
    .object({
      role: z.enum(['narration', 'implementer']).default('narration'),
      maxElements: z.number().int().min(10).default(80),
      settleMs: z.number().int().min(0).default(1500),
      maxSteps: z.number().int().min(1).default(12),
      blockWords: z.array(z.string()).default(DEFAULT_BLOCK_WORDS),
    })
    .prefault({}),
```

**Verify:**
```
npx tsc --noEmit
node -e "require('tsx/cjs'); const {resolveConfig}=require('./src/schemas/index'); const a=resolveConfig({}).ai; console.log(a.author.role, a.author.maxElements, a.author.settleMs, a.author.maxSteps, a.author.blockWords.length, a.prompt.authorSystem.length, a.prompt.author.length)"
```
Expected: `tsc` no output; `narration 80 1500 12 11 9 10`

---

## Prompt 3: src/config-docs.ts

**Context:** Documentation of the seven new settings (the documentation test requires one entry per setting). One edit.
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: the line that starts `  'ai.propose.minStatements':`
Instruction: add these seven lines directly after it.
```ts
  'ai.prompt.authorSystem': 'system prompt of pdg author-probe, one line per element',
  'ai.prompt.author': 'message of pdg author-probe, one line per element; placeholders: {{product}} {{goal}} {{title}} {{url}} {{history}} {{elements}} (empty ones disappear)',
  'ai.author.role': 'which model settings pdg author-probe uses: narration (default) or implementer',
  'ai.author.maxElements': 'most page elements shown to the model in one step; the rest is cut',
  'ai.author.settleMs': 'milliseconds to wait after opening the page and after each action before the next snapshot',
  'ai.author.maxSteps': 'most steps of pdg author-probe --execute (--steps overrides it)',
  'ai.author.blockWords': 'an action on an element whose name contains one of these words is not performed unless the goal contains the word',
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

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → all pass; `grep -c "ai.author" docs/config-reference.md` prints `5`.

---

## Prompt 5: src/author/snapshot.ts

**Context:** Reads the AI snapshot text of Playwright. `parseSnapshot` turns each line (`- button "Apply" [ref=e12] [cursor=pointer]`, also quoted keys, `: value` and iframe references such as `f1e5`) into an entry with role, name, reference, frame, flags, pointer flag and value, and ignores property lines like `- /url:`. `elementsView` builds the compact list the model sees: every element with a reference (except unnamed `generic` and `iframe`), plus headings and dialogs as context in brackets, cut at `maxElements` with a note.
**Target File:** `src/author/snapshot.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
}

const LINE = /^(\s*)- (.*)$/;
const KEY = /^([a-zA-Z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)$/;
const FLAGS = ['checked', 'disabled', 'expanded', 'selected', 'pressed', 'active'];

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

export function parseSnapshot(text: string): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  for (const line of text.split('\n')) {
    const match = LINE.exec(line);
    if (match === null) continue;
    const { key, after } = splitKey(match[2]);
    const parts = KEY.exec(key);
    if (parts === null) continue;
    const attrs: string[] = [];
    let ref: string | null = null;
    let pointer = false;
    for (const attr of parts[3].matchAll(/\[([^\]=]+)(?:=([^\]]*))?\]/g)) {
      if (attr[1] === 'ref') ref = attr[2] ?? null;
      else if (attr[1] === 'cursor') pointer = attr[2] === 'pointer';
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
    entries.push({
      index: entries.length,
      depth: Math.floor(match[1].length / 2),
      role: parts[1],
      name,
      ref,
      frame: ref === null ? '' : frameOf(ref),
      attrs,
      pointer,
      value: after.startsWith(': ') ? unquoteValue(after.slice(2)) : null,
    });
  }
  return entries;
}

const CONTEXT_ROLES = ['heading', 'dialog', 'alertdialog', 'tabpanel'];

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export interface ElementsView {
  text: string;
  refs: string[];
  shown: number;
  total: number;
}

export function elementsView(entries: SnapshotEntry[], maxElements: number): ElementsView {
  const lines: string[] = [];
  const refs: string[] = [];
  let total = 0;
  for (const entry of entries) {
    const isRef = entry.ref !== null;
    if (isRef && entry.name === '' && (entry.role === 'generic' || entry.role === 'iframe')) continue;
    if (!isRef && !CONTEXT_ROLES.includes(entry.role)) continue;
    total++;
    if (lines.length >= maxElements) continue;
    const name = entry.name === '' ? '' : ` "${shorten(entry.name, 80)}"`;
    if (isRef) {
      const flags = entry.attrs.filter((a) => FLAGS.includes(a)).map((a) => ` [${a}]`).join('');
      const value = entry.value !== null && entry.value !== '' ? ` = "${shorten(entry.value, 60)}"` : '';
      lines.push(`${entry.ref} ${entry.role}${name}${flags}${value}`);
      refs.push(entry.ref as string);
    } else {
      lines.push(`(${entry.role}${name})`);
    }
  }
  if (total > lines.length) lines.push(`... (${total - lines.length} more elements not shown)`);
  return { text: lines.join('\n'), refs, shown: refs.length, total: total - entries.filter((e) => e.ref === null && CONTEXT_ROLES.includes(e.role)).length };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/author-snapshot.test.ts

**Context:** Tests for the snapshot reader.
**Target File:** `tests/author-snapshot.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { elementsView, frameOf, parseSnapshot } from '../src/author/snapshot';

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

describe('parseSnapshot', () => {
  it('reads role, name, ref, flags, value and the frame of every line', () => {
    const entries = parseSnapshot(SNAPSHOT);
    const by = (ref: string) => entries.find((e) => e.ref === ref);
    expect(by('e2')).toMatchObject({ role: 'button', name: 'Last 30 Days', pointer: true, frame: '', value: null });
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
});

describe('elementsView', () => {
  it('lists elements with a reference and headings as context, and skips unnamed generic and iframe elements', () => {
    const view = elementsView(parseSnapshot(SNAPSHOT), 100);
    expect(view.text.split('\n')).toEqual([
      '(heading "GSC Insight")',
      'e2 button "Last 30 Days"',
      'e3 textbox "Queries" = "tool"',
      'e4 checkbox "Compare previous" [checked]',
      'e5 button "Save: now"',
      'e6 link "Docs"',
      'f1e2 button "Apply"',
      'e8 combobox "Month" = "8: Aug"',
    ]);
    expect(view.refs).toEqual(['e2', 'e3', 'e4', 'e5', 'e6', 'f1e2', 'e8']);
    expect(view).toMatchObject({ shown: 7, total: 7 });
  });

  it('cuts the list and says how many elements are missing', () => {
    const view = elementsView(parseSnapshot(SNAPSHOT), 3);
    expect(view.text.split('\n')).toHaveLength(4);
    expect(view.text).toContain('more elements not shown');
    expect(view.refs).toEqual(['e2', 'e3']);
  });

  it('shortens very long names', () => {
    const long = 'x'.repeat(200);
    const view = elementsView(parseSnapshot(`- button "${long}" [ref=e1]`), 10);
    expect(view.text.length).toBeLessThan(120);
    expect(view.text).toContain('…');
  });
});
```

**Verify:** `npx vitest run tests/author-snapshot.test.ts` → `6 passed`.

---

## Prompt 7: src/author/statement.ts

**Context:** Turns a choice (action, reference, value) into the Playwright statement, checks which element roles an action fits, and words a choice for messages. `getByRole(role, { name })` with `exact: true` when another element of the same role has a name that contains this one, `.nth(k)` for identical elements, a `page.frameLocator('iframe').first()` prefix (marked approximate) for elements inside an iframe, and `null` for a reference that does not exist.
**Target File:** `src/author/statement.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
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
  const target = entry === undefined ? choice.ref : `${entry.role}${entry.name === '' ? '' : ` "${entry.name}"`}`;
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
  const same = entries.filter((e) => e.ref !== null && e.frame === entry.frame && e.role === entry.role && e.name === entry.name);
  const options: string[] = [];
  if (entry.name !== '') options.push(`name: ${quote(entry.name)}`);
  const contained = entries.some(
    (e) => e.ref !== null && e.frame === entry.frame && e.role === entry.role && e.name !== entry.name && e.name.toLowerCase().includes(entry.name.toLowerCase()),
  );
  if (entry.name !== '' && contained) options.push('exact: true');
  let locator = `${approximate ? "page.frameLocator('iframe').first()" : 'page'}.getByRole(${quote(entry.role)}${options.length > 0 ? `, { ${options.join(', ')} }` : ''})`;
  if (same.length > 1) locator += `.nth(${same.findIndex((e) => e.ref === entry.ref)})`;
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

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 8: tests/author-statement.test.ts

**Context:** Tests for the statements.
**Target File:** `tests/author-statement.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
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
});
```

**Verify:** `npx vitest run tests/author-statement.test.ts` → `5 passed`.

---

## Prompt 9: src/author/decide.ts

**Context:** Asks the model for the next action. `authorVars` builds the placeholders; `decideNext` renders the two prompts from the settings, asks with a JSON schema (action enum, ref, value, reason; no length limits, so nothing is cut) and validates the answer with the hard rules; each violation becomes a message that is sent back with the retry (unknown reference with the first 30 valid ones, wrong role with the roles that fit, empty value, repeated action that changed nothing). Only the references that are shown to the model are valid.
**Target File:** `src/author/decide.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { chatJson, toJsonSchema, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import { elementsView, type SnapshotEntry } from './snapshot';
import { allowedRoles, roleAllows, type ActionChoice, type AuthorAction } from './statement';

export interface AuthorDecision {
  action: AuthorAction | 'done';
  ref: string;
  value: string;
  reason: string;
}

export interface DecideInput {
  goal: string;
  url: string;
  title: string;
  product: string;
  history: string[];
  entries: SnapshotEntry[];
  maxElements: number;
  system: string[];
  user: string[];
  previous: { choice: ActionChoice; changed: boolean } | null;
}

export interface DecideResult {
  decision: AuthorDecision;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
  elementsText: string;
  shown: number;
  total: number;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check', 'done'] as const;

export function authorVars(input: DecideInput, elementsText: string): Record<string, string> {
  return {
    product: input.product,
    goal: input.goal,
    title: input.title,
    url: input.url,
    history: input.history.length > 0 ? `Steps so far:\n${input.history.slice(-8).join('\n')}` : '',
    elements: elementsText,
  };
}

export async function decideNext(
  client: LlmClient,
  input: DecideInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<DecideResult> {
  const view = elementsView(input.entries, input.maxElements);
  const vars = authorVars(input, view.text);
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorSystem');
  const user = renderTemplate(input.user, vars, 'ai.prompt.author');
  const byRef = new Map(input.entries.filter((e) => e.ref !== null).map((e) => [e.ref as string, e]));
  const shown = new Set(view.refs);

  const forServer = z.object({
    action: z.enum(ACTIONS),
    ref: z.string(),
    value: z.string(),
    reason: z.string(),
  });
  const validating = z
    .object({ action: z.string(), ref: z.string(), value: z.string(), reason: z.string() })
    .superRefine((d, ctx) => {
      const problem = (message: string): void => ctx.addIssue({ code: 'custom', message, path: ['action'] });
      if (!(ACTIONS as readonly string[]).includes(d.action)) {
        problem(`action "${d.action}" is not one of ${ACTIONS.join(', ')}`);
        return;
      }
      if (d.action === 'done') return;
      const action = d.action as AuthorAction;
      const entry = byRef.get(d.ref);
      if (entry === undefined || !shown.has(d.ref)) {
        problem(`ref "${d.ref}" is not in the list; use one of: ${view.refs.slice(0, 30).join(', ')}`);
        return;
      }
      if (!roleAllows(action, entry.role)) {
        problem(`${action} cannot be used on a ${entry.role}; ${action} works on: ${(allowedRoles(action) ?? []).join(', ')}`);
        return;
      }
      if ((action === 'fill' || action === 'select' || action === 'press') && d.value.trim() === '') {
        problem(`${action} needs a non-empty value`);
        return;
      }
      const prev = input.previous;
      if (prev !== null && !prev.changed && prev.choice.action === action && prev.choice.ref === d.ref && prev.choice.value === d.value) {
        problem('this action was just done and the page did not change; choose another action or say done');
      }
    });

  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'action',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  const d = result.value;
  return {
    decision: { action: d.action as AuthorAction | 'done', ref: d.ref, value: d.value, reason: d.reason },
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
    elementsText: view.text,
    shown: view.shown,
    total: view.total,
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: tests/author-decide.test.ts

**Context:** Tests for the decision with a scripted model.
**Target File:** `tests/author-decide.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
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
    '- button "Last 30 Days" [ref=e1] [cursor=pointer]',
    '- textbox "Search Pages..." [ref=e2]',
    '- button "Apply" [ref=e3] [cursor=pointer]',
  ].join('\n'),
);

function input(over: Partial<DecideInput> = {}): DecideInput {
  return {
    goal: 'filter the pages by tool',
    url: 'http://app.test/',
    title: 'App',
    product: 'Product: GSC\nAbout: Explore search data',
    history: [],
    entries,
    maxElements: 80,
    system: config.ai.prompt.authorSystem,
    user: config.ai.prompt.author,
    previous: null,
    ...over,
  };
}

const act = (action: string, ref: string, value = '', reason = 'because') => ({ action, ref, value, reason });

describe('decideNext', () => {
  it('builds the prompts from the settings and returns a valid decision', async () => {
    const client = new ScriptedClient([act('click', 'e2')]);
    const result = await decideNext(client, input());
    expect(result.decision).toEqual({ action: 'click', ref: 'e2', value: '', reason: 'because' });
    expect(result.attempts).toBe(1);
    expect(result.shown).toBe(3);
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('You operate a web page step by step');
    const text = String(user.content);
    expect(text).toContain('Product: GSC');
    expect(text).toContain('Goal: filter the pages by tool');
    expect(text).toContain('Page: App (http://app.test/)');
    expect(text).toContain('e1 button "Last 30 Days"');
    expect(text).toContain('(heading "Pages")');
    expect(text).not.toContain('Steps so far');
  });

  it('shows the last steps when there is a history', async () => {
    const client = new ScriptedClient([act('done', '')]);
    await decideNext(client, input({ history: ['1. click button "Last 30 Days" -> the page changed'] }));
    expect(String(client.requests[0].messages[1].content)).toContain('Steps so far:\n1. click button "Last 30 Days" -> the page changed');
  });

  it('sends back a reference that is not in the list, with valid ones', async () => {
    const client = new ScriptedClient([act('click', 'e99'), act('click', 'e1')]);
    const result = await decideNext(client, input());
    expect(result.attempts).toBe(2);
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('ref "e99" is not in the list; use one of: e1, e2, e3');
  });

  it('refuses an action that does not fit the element, and an empty value', async () => {
    const client = new ScriptedClient([act('fill', 'e1', 'x'), act('fill', 'e2', ''), act('fill', 'e2', 'tool')]);
    const result = await decideNext(client, input());
    expect(result.decision).toMatchObject({ action: 'fill', ref: 'e2', value: 'tool' });
    const second = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(second.content)).toContain('fill cannot be used on a button; fill works on: textbox, searchbox, spinbutton, combobox');
    const third = client.requests[2].messages[client.requests[2].messages.length - 1];
    expect(String(third.content)).toContain('fill needs a non-empty value');
  });

  it('accepts done without a reference, and refuses to repeat an action that changed nothing', async () => {
    expect((await decideNext(new ScriptedClient([act('done', '')]), input())).decision.action).toBe('done');
    const previous = { choice: { action: 'click' as const, ref: 'e1', value: '' }, changed: false };
    const client = new ScriptedClient([act('click', 'e1'), act('click', 'e3')]);
    const result = await decideNext(client, input({ previous }));
    expect(result.decision.ref).toBe('e3');
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('the page did not change');
  });

  it('does not offer references beyond the element limit', async () => {
    const client = new ScriptedClient([act('click', 'e3'), act('click', 'e1')]);
    const result = await decideNext(client, input({ maxElements: 2 }));
    expect(result.decision.ref).toBe('e1');
    expect(result.shown).toBe(1);
  });
});
```

**Verify:** `npx vitest run tests/author-decide.test.ts` → `6 passed`.

---

## Prompt 11: src/author/page.ts

**Context:** The small interface the probe needs from a page (so tests can use a fake page) and the options for opening one.
**Target File:** `src/author/page.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { ActionChoice } from './statement';

export interface ProbePage {
  url(): string;
  title(): Promise<string>;
  snapshot(): Promise<string>;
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
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 12: src/author/browser.ts

**Context:** The real page: Chromium with the viewport of the video config and an optional storage state, `page.goto` (domcontentloaded) plus a settle wait, the AI snapshot of `body`, actions through `page.locator('aria-ref=<ref>')` with a 5 s timeout, and `close`. Not covered by tests (it needs a browser); the first real run is the test.
**Target File:** `src/author/browser.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';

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
    snapshot: () => page.locator('body').ariaSnapshot({ mode: 'ai' }),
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

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 13: src/stages/author-probe.ts

**Context:** `authorProbe` runs the loop described above and returns a result (steps, statements that worked, why it stopped, the element list of the first step); it writes the result to `.build/author-probe.json` (or `opts.out`, `null` for no file); the page opener is injectable and the real one is loaded only when needed. `blockedReason` is the guard for destructive actions. `formatProbe` words the result.
**Target File:** `src/stages/author-probe.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { decideNext } from '../author/decide';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { parseSnapshot, type SnapshotEntry } from '../author/snapshot';
import { describeChoice, statementFor, type ActionChoice } from '../author/statement';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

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
  out?: string | null;
  client?: LlmClient;
  openPage?: (url: string, opts: OpenPageOptions) => Promise<ProbePage>;
}

export type StepOutcome = 'done' | 'not executed' | 'changed' | 'unchanged' | 'failed' | 'blocked';

export interface ProbeStep {
  n: number;
  action: string;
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
  outcome: StepOutcome;
  note: string | null;
}

export interface ProbeResult {
  url: string;
  goal: string;
  execute: boolean;
  role: string;
  model: string;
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
  const maxSteps = execute ? (opts.steps ?? author.maxSteps) : 1;
  const startOrigin = new URL(opts.url).origin;
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const open =
    opts.openPage ?? (await import('../author/browser')).openPlaywrightPage;
  const page = await open(opts.url, {
    width: config.video.width,
    height: config.video.height,
    headed: opts.headed === true,
    loadStorage: opts.loadStorage,
    settleMs: author.settleMs,
  });

  const steps: ProbeStep[] = [];
  const statements: string[] = [];
  const history: string[] = [];
  let previous: { choice: ActionChoice; changed: boolean } | null = null;
  let failures = 0;
  let stopped = 'step limit';
  let firstElements = '';
  const started = Date.now();

  try {
    let text = await page.snapshot();
    for (let n = 1; n <= maxSteps; n++) {
      const entries = parseSnapshot(text);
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
            history,
            entries,
            maxElements: author.maxElements,
            system: config.ai.prompt.authorSystem,
            user: config.ai.prompt.author,
            previous,
          },
          { retries: settings.retries, settingsPath: `ai.${role}` },
        );
      } catch (e) {
        steps.push({
          n, action: '', ref: '', value: '', reason: '', description: '', statement: null, approximate: false,
          attempts: 0, ms: Date.now() - t0, promptTokens: 0, elements: '', outcome: 'failed', note: shortMessage(e),
        });
        stopped = 'the model gave no valid answer';
        break;
      }
      if (n === 1) firstElements = result.elementsText;
      const d = result.decision;
      const base = {
        n, action: d.action, ref: d.ref, value: d.value, reason: d.reason,
        attempts: result.attempts, ms: Date.now() - t0, promptTokens: result.promptTokens,
        elements: `${result.shown}/${result.total}`,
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
        previous = null;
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
      try {
        await page.act(choice);
        await page.settle(author.settleMs);
      } catch (e) {
        steps.push({ ...base, description, ...stmt, outcome: 'failed', note: shortMessage(e) });
        history.push(`${n}. ${description} -> failed: ${shortMessage(e)}`);
        previous = null;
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
      previous = { choice, changed };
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
    url: opts.url, goal: opts.goal, execute, role, model: settings.model,
    steps, stopped, totalMs: Date.now() - started, statements, firstElements, file: null,
  };
  const out = opts.out === undefined ? path.join(root, '.build', 'author-probe.json') : opts.out;
  if (out !== null) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    result.file = out;
  }
  return result;
}

export function formatProbe(result: ProbeResult): string {
  const lines: string[] = [`goal: ${result.goal}`, `model: ${result.model} (ai.${result.role})`, ''];
  for (const s of result.steps) {
    if (s.outcome === 'failed' && s.action === '') {
      lines.push(`step ${s.n}  failed: ${s.note}`);
      continue;
    }
    lines.push(
      `step ${s.n}  ${s.description}  [${s.ref || '-'}]  ${s.outcome}  attempts ${s.attempts}  ${(s.ms / 1000).toFixed(1)} s  prompt ${s.promptTokens} tokens  elements ${s.elements}`,
    );
    if (s.statement !== null) lines.push(`        ${s.statement}${s.approximate ? '   // inside an iframe: approximate' : ''}`);
    if (s.reason !== '') lines.push(`        reason: ${s.reason}`);
    if (s.note !== null) lines.push(`        note: ${s.note}`);
  }
  lines.push('', `stopped: ${result.stopped} after ${result.steps.length} step${result.steps.length === 1 ? '' : 's'}, ${(result.totalMs / 1000).toFixed(1)} s`);
  if (result.statements.length > 0) lines.push('', 'statements that worked:', ...result.statements.map((s) => `  ${s}`));
  if (result.file !== null) lines.push('', `details: ${path.relative(process.cwd(), result.file)}`);
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 14: tests/author-probe.test.ts

**Context:** Tests for the loop with a fake page and a scripted model: decision only, execute until done, the guard, a failed action, an unchanged page, leaving the site, the step limit, no valid answer, the details file and the wording.
**Target File:** `tests/author-probe.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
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
  calls = 0;
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    this.calls++;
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
  async snapshot(): Promise<string> {
    return this.snapshots[Math.min(this.index, this.snapshots.length - 1)];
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
const act = (action: string, ref: string, value = '') => ({ action, ref, value, reason: 'r' });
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
  it('without --execute it makes one decision, does not touch the page and prints the statement', async () => {
    const page = new FakePage([S0]);
    const result = await authorProbe(opts(page, new ScriptedClient([act('click', 'e1')])));
    expect(page.acts).toEqual([]);
    expect(page.closed).toBe(true);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toMatchObject({
      outcome: 'not executed',
      statement: "await page.getByRole('button', { name: 'Last 30 Days' }).click();",
    });
    expect(result.stopped).toContain('decision only');
    expect(result.statements).toEqual([]);
    expect(result.firstElements).toContain('e1 button "Last 30 Days"');
  });

  it('with --execute it runs the steps until the model says done and collects the statements', async () => {
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([act('click', 'e1'), act('fill', 'e2', 'tool'), act('done', '')]);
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
    const client = new ScriptedClient([act('click', 'e3'), act('click', 'e1'), act('done', '')]);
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
    const client = new ScriptedClient([act('click', 'e1'), act('click', 'e2'), act('done', '')]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['failed', 'changed', 'done']);
    expect(result.steps[0].note).toBe('locator.click: Timeout 5000ms exceeded.');
    expect(result.statements).toHaveLength(1);
  });

  it('an action that changes nothing is reported, and the same action is refused next time', async () => {
    const page = new FakePage([S0, S0]);
    const client = new ScriptedClient([act('click', 'e1'), act('click', 'e1'), act('done', '')]);
    const result = await authorProbe(opts(page, client, { execute: true }));
    expect(result.steps.map((s) => s.outcome)).toEqual(['unchanged', 'done']);
    expect(result.steps[1].attempts).toBe(2);
  });

  it('stops when the page leaves the site, and at the step limit', async () => {
    const left = new FakePage([S0, S1], { urls: ['http://app.test/', 'http://other.test/'] });
    const first = await authorProbe(opts(left, new ScriptedClient([act('click', 'e1')]), { execute: true }));
    expect(first.stopped).toBe('the page left the site');

    const page = new FakePage([S0, S1, S2, S3]);
    const client = new ScriptedClient([act('click', 'e1'), act('click', 'e2'), act('click', 'e4')]);
    const limited = await authorProbe(opts(page, client, { execute: true, steps: 2 }));
    expect(limited.steps).toHaveLength(2);
    expect(limited.stopped).toBe('step limit');
  });

  it('stops with the reason when the model gives no valid answer', async () => {
    const bad = act('click', 'e99');
    const result = await authorProbe(opts(new FakePage([S0]), new ScriptedClient([bad, bad, bad]), { execute: true }));
    expect(result.stopped).toBe('the model gave no valid answer');
    expect(result.steps[0].outcome).toBe('failed');
    expect(result.steps[0].note).toContain('not in the list');
  });

  it('writes the details file and words the result', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-probe-')), 'probe.json');
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([act('click', 'e1'), act('done', '')]);
    const result = await authorProbe(opts(page, client, { execute: true, out }));
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).steps).toHaveLength(2);
    const text = formatProbe(result);
    expect(text).toContain('step 1  click button "Last 30 Days"  [e1]  changed');
    expect(text).toContain('await page.getByRole(\'button\', { name: \'Last 30 Days\' }).click();');
    expect(text).toContain('stopped: done after 2 steps');
    expect(text).toContain('statements that worked:');
  });
});
```

**Verify:** `npx vitest run tests/author-probe.test.ts` → `8 passed`.

---

## Prompt 15: src/cli.ts

**Context:** The `author-probe` command. Two edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { codegenDemo, formatCodegen } from './stages/codegen';`
Instruction: add this line directly after it.
```ts
import { authorProbe, formatProbe } from './stages/author-probe';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('author-probe <url>')
  .description('probe: let the model operate a page toward a goal and print what it would do (nothing is written to a spec)')
  .requiredOption('--goal <text>', 'what the model should achieve on the page')
  .option('--demo <name>', 'use the settings of demos/<name>/demo.config.ts')
  .option('--execute', 'really perform the actions and continue until the goal is reached')
  .option('--steps <n>', 'most steps with --execute (default: ai.author.maxSteps)')
  .option('--headed', 'show the browser')
  .option('--load-storage <file>', 'start logged in with a storage state file')
  .option('--out <file>', 'where to write the details (default: .build/author-probe.json)')
  .action(
    async (
      url: string,
      options: {
        goal: string;
        demo?: string;
        execute?: boolean;
        steps?: string;
        headed?: boolean;
        loadStorage?: string;
        out?: string;
      },
    ) => {
      const steps = options.steps === undefined ? undefined : Number.parseInt(options.steps, 10);
      if (steps !== undefined && !(steps >= 1)) throw new Error('--steps must be a positive number');
      const result = await authorProbe({
        url,
        goal: options.goal,
        demo: options.demo,
        execute: options.execute,
        steps,
        headed: options.headed,
        loadStorage: options.loadStorage,
        out: options.out,
      });
      console.log(formatProbe(result));
    },
  );
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js author-probe --help
```
Expected: `tsc` no output; the help lists `--goal`, `--demo`, `--execute`, `--steps`, `--headed`, `--load-storage` and `--out`.

---

## Prompt 16: docs/ai.md

**Context:** Document the probe. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the line `## Troubleshooting`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
````markdown
## pdg author-probe (experiment)

```
node bin/pdg.js author-probe <url> --goal "filter the pages by the word tool" --demo <demo>             # one decision, nothing is touched
node bin/pdg.js author-probe <url> --goal "..." --demo <demo> --execute --steps 8 --headed              # performs the steps
```

The model sees the AI snapshot of the page as a list of elements (`e12 button "Apply"`), the goal and the steps so far, and answers one action as JSON (`click`, `fill`, `press`, `select`, `check` or `done`); the tool turns it into a Playwright statement. Without `--execute` it stops after the first decision. With `--execute` it performs each action, takes a new snapshot and asks again until `done`, the step limit, the page leaving the site, or three blocked or failed steps in a row. An action on an element whose name contains a word of `ai.author.blockWords` (delete, pay, sign out, ...) is not performed unless the goal contains that word. Logins are not typed: use `--load-storage`. Results are printed and saved to `.build/author-probe.json`. Settings: `ai.prompt.authorSystem`, `ai.prompt.author`, `ai.author.role`, `ai.author.maxElements`, `ai.author.settleMs`, `ai.author.maxSteps`, `ai.author.blockWords`. Elements inside an iframe get an approximate statement.
````

**Verify:** `grep -n "## pdg author-probe" docs/ai.md` shows the heading.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-6 applied (95 test files, 504 tests), the totals are 99 test files and 529 tests (504 + 6 + 5 + 6 + 8).
2. `node bin/pdg.js config-show ai.author --demo gsc-demo` and `node bin/pdg.js config-show ai.narration --demo gsc-demo`: check the model address (the probe uses `ai.narration` unless `ai.author.role` is `implementer`).
3. One decision, no browser actions:
```
node bin/pdg.js author-probe http://localhost:8000/tools/gsc-insight/app/index.html --goal "filter the pages by the word tool" --demo gsc-demo
```
   Look at: seconds for the decision, prompt tokens, `elements shown/total` (if the page has more than 80 elements, raise `ai.author.maxElements`), and whether the proposed first action is sensible.
4. The loop, with the browser visible:
```
node bin/pdg.js author-probe http://localhost:8000/tools/gsc-insight/app/index.html --goal "filter the pages by the word tool" --demo gsc-demo --execute --steps 8 --headed
```
5. Try two more goals of different difficulty: `"open the Countries filter and search for united"` and `"set the date range to September 2026 and turn on compare previous"` (the second one needs a date picker, which is hard).
6. Send me the printed output of each run and the first 40 lines of `firstElements` from `.build/author-probe.json`. I will look at the number of retries per step, the time per step, whether the goal was reached and how the statements compare with the ones you record by hand, and then decide whether the next step (`pdg author`, which writes the statements as a codegen file and hands them to `stitch`) is worth building with this model or needs a bigger one.
