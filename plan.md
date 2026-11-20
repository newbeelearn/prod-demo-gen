# prd-demo-gen — AI-12-fixes-2 (numbers in a goal)

**What your spec shows:** the date scene of `gsc-new-2` ends with `click '3'` and the range button `2026-09-01 → 2026-09-03`, but the goal said "from September 1 to September 30". The model did not click `30`. The cause is mine, in the list of elements that the model is shown:
- Words of one or two characters were thrown away when the elements were ranked against the goal, **also numbers**. So `1` and `30` in the goal counted for nothing, the 30 day buttons were ranked only by their position on the page, and with a budget of 40 elements the button `30` was probably cut off (the model could only see `3`).
- (The resolver itself is fine: `30` matches the button `30` exactly; the model asked for something it could not see.)

**What this plan changes:** numbers of any length count as words (`wordsOf('from September 1 to September 30')` is now `from, september, 1, september, 30`), so the buttons `1` and `30` rank first when the goal names them, in the same way as `Search Pages` ranks first for "filter the pages". Two tests show it: with 60 numbered buttons and a budget of 5, `1` and `30` are in the list first; and a target `30` resolves to the button `30`, `3` to the button `3`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/author/vocabulary.ts

**Context:** One edit: `wordsOf` also keeps numbers of one or two digits.
**Target File:** `src/author/vocabulary.ts` (edit)

**Change 1:**
Identifier: the line `  return (text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).map(stem);`
Instruction: replace it with:
```ts
  return (text.toLowerCase().match(/[a-z0-9]{3,}|[0-9]+/g) ?? []).map(stem);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/author-vocabulary.test.ts

**Context:** Tests for the vocabulary, with numbers in the goal. This replaces the whole file.
**Target File:** `tests/author-vocabulary.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { parseSnapshot } from '../src/author/snapshot';
import { buildVocabulary, describeElement, relevance, renderVocabularyText, wordsOf } from '../src/author/vocabulary';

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
    expect(wordsOf('from September 1 to September 30')).toEqual(['from', 'september', '1', 'september', '30']);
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

describe('select options', () => {
  it('shows the options of a list, at most 15, and the number of hidden elements', () => {
    const [list] = parseSnapshot('- combobox [ref=e1]: "8"');
    list.options = ['Jan', 'Feb', 'Mar'];
    expect(describeElement(list)).toBe('combobox "combobox 1" = "8" [options: Jan | Feb | Mar]');
    list.options = Array.from({ length: 20 }, (_, i) => `M${i + 1}`);
    expect(describeElement(list)).toContain('M15 | ...]');
    list.options = null;
    expect(renderVocabularyText([list], 3)).toBe('combobox "combobox 1" = "8"\n... (3 less likely elements not shown)');
  });
});

describe('numbers in the goal', () => {
  it('keeps the buttons whose names are numbers from the goal, also when many other buttons compete', () => {
    const entries = parseSnapshot(Array.from({ length: 60 }, (_, i) => `- button "${i + 1}" [ref=e${i + 1}]`).join('\n'));
    const view = buildVocabulary(entries, viewport, 'set the range from September 1 to September 30', 5);
    expect(view.text.split('\n').slice(0, 5)).toEqual(['button "1"', 'button "30"', 'button "2"', 'button "3"', 'button "4"']);
  });
});
```

**Verify:** `npx vitest run tests/author-vocabulary.test.ts` → `8 passed`.

---

## Prompt 3: tests/author-resolve.test.ts

**Context:** Tests for the resolution, with numbers. This replaces the whole file.
**Target File:** `tests/author-resolve.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { isRoleWord, matchOption, matchScore, parseTarget, resolveTarget, suggestNames } from '../src/author/resolve';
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


describe('matchOption', () => {
  const months = ['January', 'February', 'September', 'October'];

  it('finds an option by its name, ignoring case, or by a unique prefix in either direction', () => {
    expect(matchOption(months, 'september')).toBe('September');
    expect(matchOption(months, 'Sep')).toBe('September');
    expect(matchOption(['Sep', 'Oct'], 'September')).toBe('Sep');
    expect(matchOption(months, 'Smarch')).toBeNull();
    expect(matchOption(['Jun', 'July'], 'Ju')).toBeNull();
    expect(matchOption(['Jul', 'July'], 'Jul')).toBe('Jul');
    expect(matchOption(months, '  ')).toBeNull();
  });

  it('knows a bare role word', () => {
    expect(isRoleWord('textbox')).toBe(true);
    expect(isRoleWord(' Button ')).toBe(true);
    expect(isRoleWord('Search Pages')).toBe(false);
  });
});

describe('numbers', () => {
  it('a number matches only the element with exactly that number', () => {
    const days = parseSnapshot(['- button "3" [ref=e1]', '- button "30" [ref=e2]', '- button "Last 30 Days" [ref=e3]'].join('\n'));
    const which = (target: string): string | null => resolveTarget(days, 'click', target, viewport)?.entry.ref ?? null;
    expect(which('30')).toBe('e2');
    expect(which('3')).toBe('e1');
    expect(which('button "30"')).toBe('e2');
    expect(which('Last 30 Days')).toBe('e3');
  });
});
```

**Verify:** `npx vitest run tests/author-resolve.test.ts` → `10 passed`; `npm run check` → all pass (102 test files, 575 tests: 573 + 2).

---

## Review gate (human)

1. Rerun the date goal on a fresh demo (delete the old demo folder first, or use a new name):
```
node bin/pdg.js author gsc-new-3 --url $U --goal "set the date range to September 2026, from September 1 to September 30, and turn on compare previous" --headed
```
   Expected in the spec: `click '1'`, then `click '30'` (not `3`), and the range button `2026-09-01 → 2026-09-30`.
