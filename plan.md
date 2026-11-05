# prd-demo-gen — AI-3-fixes-1

**What your results showed** (all three problems are mine, in the design, not in the model):
1. **"You can organize your notes by time"**: the real prompt had no product line at all (`ai.title` and `ai.description` were not set for `gsc-demo`), so the only product the model ever saw was "Notes" from my two generic examples, and it copied it. The tool must (a) isolate the examples (label them as a different product and tell the model never to reuse their topic) and (b) warn loudly when the product is not described. A new soft check also flags words that come only from the examples (`notes`, `groceries`, ...), because the mechanical numbers said GOOD although the meaning was wrong.
2. **The page text is bloated and unreadable**: the whole page text includes menus that are closed (`All Time / Last 7 Days / ...`), one table cell per line, and the "what changed" list was filled with the first 20 menu lines before it reached any number (the real data, `433`, `-19.1% vs previous`, was cut off). The fix is to capture what the viewer can actually see: the text that is visible in the viewport (like the screenshot), laid out in reading order with table cells joined into rows (`Blog | 308,503 | 0 | 11 | 3K(66%)`), plus the state of form fields (`[Search Pages: tool]`, `[x] Compare previous`, `[Group by: Week]`). The full `innerText` is still saved next to it.
3. **Your own narrations are very short** ("search pages", "top queries"), so the word-overlap number is meaningless for now. This plan does not change the style; see the question after the gate.

You must re-run `pdg observe gsc-demo` after this plan, because the saved page text format changes.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve". In particular keep the browser script in `src/runtime/observe-text.ts` a plain string (it runs inside the browser and must not be rewritten as a function).
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Chromium installed for Playwright.

Prompts must be run in order.

---

## Prompt 1: src/ai/prompt.ts

**Context:** Isolate the examples and describe a missing product. Four edits.
1. Export the words that belong only to the examples.
2. A new rule in the system prompt: the examples are about a different product.
3. When neither title nor description is set, the user message says so instead of saying nothing.
4. Every example turn starts with `Example (a different product, only to show the format and the length):`.
**Target File:** `src/ai/prompt.ts` (edit)

**Change 1:**
Identifier: the line `interface Includes {`
Instruction: insert this line directly BEFORE it (leave a blank line between).
```ts
export const EXAMPLE_TOPIC_WORDS = ['notes', 'note', 'groceries', 'grocery', 'milk', 'eggs', 'bread', 'meeting'];
```

**Change 2:**
Identifier: the line `    '- Continue naturally from the previous narration; do not repeat it and do not greet again unless this is the first scene.',`
Instruction: add this line directly after it.
```ts
    '- The examples below are about a different product. Never reuse their topic, product name or wording.',
```

**Change 3:**
Identifier: the line ``  if (b.description) lines.push(`About: ${b.description}`);``
Instruction: add this line directly after it.
```ts
  if (!b.title && !b.description) lines.push('Product: not specified; write only about what the scene information shows.');
```

**Change 4:**
Identifier: the line `      { role: 'user', content: userText(example.brief, exampleLevel) },`
Instruction: replace it with:
```ts
      {
        role: 'user',
        content: `Example (a different product, only to show the format and the length):\n\n${userText(example.brief, exampleLevel)}`,
      },
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-prompt.test.ts` → `9 passed`.

---

## Prompt 2: src/ai/brief.ts

**Context:** `productWarning(config)` returns a warning text when neither `ai.title` nor `ai.description` is set, otherwise `null`.
**Target File:** `src/ai/brief.ts` (edit)

**Change 1:**
Identifier: the line `export function assembleBrief(`
Instruction: insert this block directly BEFORE it (leave a blank line between).
```ts
export function productWarning(config: Config): string | null {
  if (config.ai.title || config.ai.description) return null;
  return 'ai.title and ai.description are not set: the model does not know what the product is. Set them in pdg.config.ts or demos/<name>/demo.config.ts (ai: { title, description }).';
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: src/ai/checks.ts

**Context:** The same checks as before plus one new soft check: words from `EXAMPLE_TOPIC_WORDS` in the narration that appear nowhere in this scene's information (steps, hint, notes, instructions, title, description, background, page text, changes, facts, previous narrations) are reported as `mentions "<word>", which comes from the prompt examples and not from this scene`. `sceneTexts` is now shared by the number check and the new check.
**Target File:** `src/ai/checks.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import type { Brief } from './brief';
import { EXAMPLE_TOPIC_WORDS } from './prompt';

const STOP = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'you', 'your', 'have', 'was', 'will', 'what', 'when',
  'then', 'into', 'our', 'not', 'can', 'all', 'but', 'they', 'their', 'them', 'its', 'also', 'each', 'more', 'some',
  'which', 'about', 'here', 'there', 'were', 'been', 'just', 'like', 'one', 'two', 'now', 'how', 'who', 'why',
]);

export function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function contentWords(text: string): string[] {
  return words(text).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared / (a.size + b.size - shared);
}

export function hardProblems(text: string, rules: { minChars: number; maxChars: number }): string[] {
  const problems: string[] = [];
  const t = text.trim();
  if (t.length < rules.minChars) problems.push(`too short (${t.length} characters, at least ${rules.minChars})`);
  if (t.length > rules.maxChars) problems.push(`too long (${t.length} characters, at most ${rules.maxChars})`);
  if (/\n/.test(t)) problems.push('must be one paragraph without line breaks');
  if (/[*_`#]|^\s*[-\u2022]\s|^\s*\d+\.\s/.test(t)) problems.push('must be plain text without markdown');
  if (/\p{Extended_Pictographic}/u.test(t)) problems.push('must not contain emoji');
  if (/^["\u201C'\u2018].*["\u201D'\u2019]$/.test(t)) problems.push('must not be wrapped in quotation marks');
  if (/todo|lorem ipsum|\.\.\./i.test(t)) problems.push('must not contain placeholders');
  if (/[{}<>]|=>|::|nth-child|locator|selector|\bdiv\b|\.[a-z]+-[a-z]+/i.test(t)) {
    problems.push('must not mention code, selectors or element names');
  }
  return problems;
}

export function groundingTokens(b: Brief): Set<string> {
  const parts: string[] = [];
  for (const step of b.steps) for (const m of step.matchAll(/"([^"]*)"/g)) parts.push(m[1]);
  if (b.ai) parts.push(b.ai.hint ?? '', b.ai.context ?? '');
  if (b.change) parts.push(...b.change.added, ...b.change.removed);
  if (b.facts) parts.push(...b.facts.facts, b.facts.change);
  return new Set(parts.flatMap(contentWords));
}

function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/,/g, ''));
}

function sceneTexts(b: Brief): string[] {
  const texts: string[] = [...b.steps, b.title ?? '', b.description ?? '', b.context ?? '', b.textAfter ?? ''];
  if (b.ai) texts.push(b.ai.hint ?? '', b.ai.context ?? '', b.ai.instructions ?? '');
  if (b.change) texts.push(...b.change.added, ...b.change.removed);
  if (b.facts) texts.push(...b.facts.facts, b.facts.change);
  for (const p of b.previous) texts.push(p.narration);
  return texts;
}

export function softProblems(text: string, b: Brief): string[] {
  const problems: string[] = [];

  const tokens = groundingTokens(b);
  const narrationWords = new Set(contentWords(text));
  if (tokens.size > 0 && ![...narrationWords].some((w) => tokens.has(w))) {
    problems.push('does not refer to anything from this scene');
  }

  const texts = sceneTexts(b);
  const allowed = new Set<string>(texts.flatMap(numbersIn));
  for (const n of new Set(numbersIn(text))) {
    if (!allowed.has(n)) problems.push(`mentions the number ${n}, which is not in the scene information`);
  }

  const vocabulary = new Set(texts.flatMap(contentWords));
  for (const word of EXAMPLE_TOPIC_WORDS) {
    if (narrationWords.has(word) && !vocabulary.has(word)) {
      problems.push(`mentions "${word}", which comes from the prompt examples and not from this scene`);
    }
  }

  const previous = b.previous[b.previous.length - 1];
  if (previous !== undefined) {
    const mine = words(text);
    const theirs = words(previous.narration);
    if (mine.length >= 3 && theirs.length >= 3 && mine.slice(0, 3).join(' ') === theirs.slice(0, 3).join(' ')) {
      problems.push('starts like the previous narration');
    }
    if (jaccard(new Set(contentWords(text)), new Set(contentWords(previous.narration))) > 0.5) {
      problems.push('is very similar to the previous narration');
    }
  }
  return problems;
}

export function narrationProblems(text: string, b: Brief): { hard: string[]; soft: string[] } {
  return { hard: hardProblems(text, b), soft: softProblems(text, b) };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-checks.test.ts tests/ai-narration.test.ts tests/ai-eval.test.ts` → `23 passed`.

---

## Prompt 4: tests/ai-prompt-isolation.test.ts

**Context:** Tests for the example isolation, the missing-product line and the warning.
**Target File:** `tests/ai-prompt-isolation.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { productWarning, type Brief } from '../src/ai/brief';
import { buildNarrationMessages, systemPrompt, userText } from '../src/ai/prompt';
import { resolveConfig } from '../src/schemas/index';

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: undefined,
  description: undefined,
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Apply"'],
  ai: null,
  textAfter: null,
  change: null,
  facts: null,
  images: null,
  previous: [],
};

describe('example isolation', () => {
  it('the system prompt says that the examples are about a different product', () => {
    expect(systemPrompt(brief)).toContain('The examples below are about a different product.');
  });

  it('every example turn is labelled', () => {
    const messages = buildNarrationMessages(brief, 'steps');
    for (const index of [1, 3]) {
      expect(String(messages[index].content)).toMatch(/^Example \(a different product, only to show the format and the length\):\n\n/);
    }
    expect(String(messages[5].content)).not.toContain('Example (');
  });

  it('says so when the product is not specified', () => {
    expect(userText(brief, 'steps')).toContain('Product: not specified; write only about what the scene information shows.');
    expect(userText({ ...brief, title: 'GSC Insight' }, 'steps')).not.toContain('not specified');
  });
});

describe('productWarning', () => {
  it('warns only when neither title nor description is set', () => {
    expect(productWarning(resolveConfig({}))).toContain('ai.title and ai.description are not set');
    expect(productWarning(resolveConfig({ ai: { title: 'GSC' } }))).toBeNull();
    expect(productWarning(resolveConfig({ ai: { description: 'A tool' } }))).toBeNull();
  });
});
```

**Verify:** `npx vitest run tests/ai-prompt-isolation.test.ts` → `4 passed`.

---

## Prompt 5: tests/ai-checks-leakage.test.ts

**Context:** Tests for the new soft check.
**Target File:** `tests/ai-checks-leakage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { softProblems } from '../src/ai/checks';

const brief: Brief = {
  sceneId: 'grouping',
  position: 'middle',
  title: undefined,
  description: undefined,
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Day"', 'click button "Week"'],
  ai: { hint: 'Switch the grouping between days and weeks' },
  textAfter: null,
  change: null,
  facts: null,
  images: null,
  previous: [],
};

const TEXT = 'We organize your notes by time and switch between days and weeks.';

describe('words that come from the examples', () => {
  it('are flagged when the scene information does not contain them', () => {
    expect(softProblems(TEXT, brief)).toContain(
      'mentions "notes", which comes from the prompt examples and not from this scene',
    );
  });

  it('are fine when the product itself is about them', () => {
    expect(softProblems(TEXT, { ...brief, title: 'Notes' })).not.toContain(
      'mentions "notes", which comes from the prompt examples and not from this scene',
    );
  });
});
```

**Verify:** `npx vitest run tests/ai-checks-leakage.test.ts` → `2 passed`.

---

## Prompt 6: src/stages/brief.ts

**Context:** `pdg brief` prints the product warning first. Two edits.
**Target File:** `src/stages/brief.ts` (edit)

**Change 1:**
Identifier: the line `import { assembleBrief, type Level } from '../ai/brief';`
Instruction: replace it with:
```ts
import { assembleBrief, productWarning, type Level } from '../ai/brief';
```

**Change 2:**
Identifier: the line `  return sections.join('\n\n');`
Instruction: replace it with these two lines.
```ts
  const warning = productWarning(config);
  return (warning === null ? '' : `warning: ${warning}\n\n`) + sections.join('\n\n');
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/brief-stage.test.ts` → `2 passed`.

---

## Prompt 7: src/stages/eval-narration.ts

**Context:** `pdg eval narration` logs the product warning before it starts (after a fixture's own title and description were applied). Two edits.
**Target File:** `src/stages/eval-narration.ts` (edit)

**Change 1:**
Identifier: the line `import { LEVELS, type FactsResult, type Level } from '../ai/brief';`
Instruction: replace it with:
```ts
import { LEVELS, productWarning, type FactsResult, type Level } from '../ai/brief';
```

**Change 2:**
Identifier: the line `  const settings = config.ai[role];`
Instruction: add these two lines directly after it.
```ts
  const warning = productWarning(config);
  if (warning !== null) opts.log?.(`warning: ${warning}`);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/eval-narration-stage.test.ts` → `4 passed`.

---

## Prompt 8: src/schemas/observe.ts

**Context:** A state also records the path of the full page text (`fullText`, optional so that older `observe.json` files stay valid).
**Target File:** `src/schemas/observe.ts` (edit)

**Change 1:**
Identifier: inside `ObserveStateSchema`, the line `  text: z.string().nullable(),`
Instruction: add this line directly after it.
```ts
  fullText: z.string().nullable().optional(),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: src/runtime/observe-text.ts

**Context:** What the AI steps read as "page text".
- `VISIBLE_TEXT_SCRIPT` is a plain string that runs inside the browser (it is passed to `frame.evaluate`, not compiled). It returns boxes `{ text, top, left, height }` for every text node that is visible (`checkVisibility`) and inside the viewport (`select` options are skipped), and for visible form fields: text inputs and textareas as `[name: value]` (or `[value]` when a label element explains the field; empty fields without a value are skipped), selects as `[name: selected option]`, checkboxes and radio buttons as `[x]` or `[ ]` (plus the field's name when no label element exists). Passwords, hidden fields, buttons and file inputs are skipped.
- `rowsFromBoxes` sorts the boxes top to bottom and groups boxes whose vertical centres are close into one row, sorted left to right and joined with ` | `.
- `FULL_TEXT_SCRIPT` returns `document.body.innerText`.
**Target File:** `src/runtime/observe-text.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface TextBox {
  text: string;
  top: number;
  left: number;
  height: number;
}

export const FULL_TEXT_SCRIPT = 'document.body ? document.body.innerText : ""';

export const VISIBLE_TEXT_SCRIPT = String.raw`(() => {
  const out = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => !el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const inView = (r) => r.width >= 1 && r.height >= 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  const root = document.body || document.documentElement;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    const el = node.parentElement;
    if (!text || !el || !visible(el) || el.closest('select')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (inView(r)) out.push({ text: text, top: r.top, left: r.left, height: r.height });
  }
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'password' || type === 'hidden' || type === 'button' || type === 'submit' || type === 'reset' || type === 'file') continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (!inView(r)) continue;
    const name = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
    const labelled = !!(el.labels && el.labels.length > 0);
    let text = '';
    if (type === 'checkbox' || type === 'radio') {
      text = (el.checked ? '[x]' : '[ ]') + (!labelled && name ? ' ' + name : '');
    } else {
      let value = el.value || '';
      if (el.tagName === 'SELECT') {
        value = el.selectedOptions && el.selectedOptions[0] ? el.selectedOptions[0].text.trim() : '';
      }
      const label = labelled ? '' : name;
      if (label) text = '[' + label + (value ? ': ' + value : '') + ']';
      else if (value) text = '[' + value + ']';
    }
    if (text) out.push({ text: text, top: r.top, left: r.left, height: r.height });
  }
  return out;
})()`;

export function rowsFromBoxes(boxes: TextBox[]): string {
  const sorted = [...boxes].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: { center: number; height: number; items: TextBox[] }[] = [];
  for (const box of sorted) {
    const center = box.top + box.height / 2;
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(center - row.center) <= Math.max(4, Math.min(box.height, row.height) * 0.6)) {
      row.items.push(box);
      row.center = (row.center * (row.items.length - 1) + center) / row.items.length;
    } else {
      rows.push({ center, height: box.height, items: [box] });
    }
  }
  return rows
    .map((row) =>
      [...row.items]
        .sort((a, b) => a.left - b.left)
        .map((item) => item.text)
        .join(' | '),
    )
    .join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: tests/observe-text.test.ts

**Context:** Tests for `rowsFromBoxes`.
**Target File:** `tests/observe-text.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { rowsFromBoxes } from '../src/runtime/observe-text';

const box = (text: string, top: number, left: number, height: number = 20) => ({ text, top, left, height });

describe('rowsFromBoxes', () => {
  it('joins boxes of one row from left to right', () => {
    expect(rowsFromBoxes([box('308,503', 101, 200), box('Blog', 100, 10), box('0', 102, 300)])).toBe('Blog | 308,503 | 0');
  });

  it('puts boxes of different rows on different lines, top to bottom', () => {
    expect(rowsFromBoxes([box('Tools', 130, 10), box('Blog', 100, 10), box('Total Clicks', 60, 10)])).toBe(
      'Total Clicks\nBlog\nTools',
    );
  });

  it('returns an empty string for no boxes', () => {
    expect(rowsFromBoxes([])).toBe('');
  });
});
```

**Verify:** `npx vitest run tests/observe-text.test.ts` → `3 passed`.

---

## Prompt 11: tests/observe-text-browser.test.ts

**Context:** Runs the browser script in a real Chromium on a small page with a table, hidden and off-screen text, a text input, a checked checkbox with a label, and a select, and checks the rows that come out.
**Target File:** `tests/observe-text-browser.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { chromium } from 'playwright-core';
import { VISIBLE_TEXT_SCRIPT, rowsFromBoxes, type TextBox } from '../src/runtime/observe-text';

const HTML = `<body style="margin:0;font:16px sans-serif">
<h1>Report</h1>
<table><tr><th>Page Group</th><th>Impressions</th></tr><tr><td>Blog</td><td>308,503</td></tr><tr><td>Tools</td><td>49,388</td></tr></table>
<div style="display:none">hidden text</div>
<span style="visibility:hidden">invisible text</span>
<div style="position:absolute;top:5000px">far below</div>
<div><input aria-label="Search Pages" placeholder="Search Pages..." value="tool"></div>
<div><label><input type="checkbox" checked> Compare previous</label></div>
<div><select aria-label="Group by"><option>Day</option><option selected>Week</option></select></div>
</body>`;

describe('visible page text', () => {
  it('lists what is visible in the viewport as rows and the state of the form fields', async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.setContent(HTML);
      const boxes = (await page.evaluate(VISIBLE_TEXT_SCRIPT)) as TextBox[];
      const lines = rowsFromBoxes(boxes).split('\n');
      expect(lines).toContain('Report');
      expect(lines).toContain('Page Group | Impressions');
      expect(lines).toContain('Blog | 308,503');
      expect(lines).toContain('Tools | 49,388');
      expect(lines).toContain('[Search Pages: tool]');
      expect(lines).toContain('[Group by: Week]');
      expect(lines.some((line) => /\[x\].*Compare previous/.test(line))).toBe(true);
      const all = lines.join('\n');
      for (const absent of ['hidden text', 'invisible text', 'far below']) expect(all).not.toContain(absent);
      expect(all).not.toContain('Day');
    } finally {
      await browser.close();
    }
  }, 60_000);
});
```

**Verify:** `npx vitest run tests/observe-text-browser.test.ts` → `1 passed`. If it fails, paste the actual `lines` (the failing assertion shows them): this test is the only check of the browser script.

---

## Prompt 12: src/runtime/observe-demo.ts

**Context:** The observe demo with the new text capture. Everything else is as before. For every frame two scripts run: the visible-text script (rows, written to `observe/<NN>-<label>.txt`, this is what the AI steps read) and the full-text script (`innerText`, written to `observe/<NN>-<label>.full.txt`). Frames after the first one are introduced by `--- frame <url> ---`. `textChars` is the length of the visible rows text. The state gets `fullText`.
**Target File:** `src/runtime/observe-demo.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { writeJson } from '../io';
import {
  NarrationFileSchema,
  ObserveFileSchema,
  type ObserveScene,
  type ObserveState,
  type Run,
} from '../schemas/index';
import { SceneCollector, normalizeAi } from './collector';
import { FULL_TEXT_SCRIPT, VISIBLE_TEXT_SCRIPT, rowsFromBoxes, type TextBox } from './observe-text';
import type { DemoHandle } from './types';

export function tidyText(raw: string): string {
  return raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function resizeJpeg(input: string, output: string, width: number, quality: number): void {
  const qscale = Math.round(31 - (quality / 100) * 29);
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-i', input, '-vf', `scale='min(${width},iw)':-2`, '-q:v', String(qscale), output],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

async function captureState(page: Page, run: Run, index: number, label: string): Promise<ObserveState> {
  const dir = path.join(run.outDir, 'observe');
  fs.mkdirSync(dir, { recursive: true });
  const stem = `${String(index).padStart(2, '0')}-${label}`;
  const errors: string[] = [];
  const state: ObserveState = {
    index,
    label,
    url: '',
    title: '',
    screenshot: null,
    text: null,
    fullText: null,
    aria: null,
    textChars: 0,
    error: null,
  };

  try {
    state.url = page.url();
    state.title = await page.title();
  } catch (e) {
    errors.push(`page: ${(e as Error).message}`);
  }

  try {
    const full = path.join(dir, `${stem}.full.jpg`);
    fs.writeFileSync(full, await page.screenshot({ type: 'jpeg', quality: run.config.ai.observe.imageQuality }));
    resizeJpeg(full, path.join(dir, `${stem}.jpg`), run.config.ai.observe.imageWidth, run.config.ai.observe.imageQuality);
    fs.rmSync(full, { force: true });
    state.screenshot = `observe/${stem}.jpg`;
  } catch (e) {
    errors.push(`screenshot: ${(e as Error).message}`);
  }

  try {
    const frames = page.frames();
    const rowParts: string[] = [];
    const fullParts: string[] = [];
    for (let i = 0; i < frames.length; i++) {
      let boxes: TextBox[];
      let full: string;
      try {
        boxes = (await frames[i].evaluate(VISIBLE_TEXT_SCRIPT)) as TextBox[];
        full = (await frames[i].evaluate(FULL_TEXT_SCRIPT)) as string;
      } catch {
        continue;
      }
      const header = i === 0 ? '' : `--- frame ${frames[i].url()} ---\n`;
      rowParts.push(header + rowsFromBoxes(boxes));
      fullParts.push(header + tidyText(full));
    }
    const rows = rowParts.join('\n\n');
    fs.writeFileSync(path.join(dir, `${stem}.txt`), rows);
    fs.writeFileSync(path.join(dir, `${stem}.full.txt`), fullParts.join('\n\n'));
    state.text = `observe/${stem}.txt`;
    state.fullText = `observe/${stem}.full.txt`;
    state.textChars = rows.length;
  } catch (e) {
    errors.push(`text: ${(e as Error).message}`);
  }

  try {
    const aria: string = await (page as any).ariaSnapshot({ mode: 'ai' });
    fs.writeFileSync(path.join(dir, `${stem}.aria.txt`), aria);
    state.aria = `observe/${stem}.aria.txt`;
  } catch (e) {
    errors.push(`aria: ${(e as Error).message}`);
  }

  state.error = errors.length > 0 ? errors.join('; ') : null;
  return state;
}

export function createObserveDemo(run: Run, page: Page): DemoHandle {
  const collector = new SceneCollector(run.demo);
  const states: ObserveState[] = [];
  const scenes: ObserveScene[] = [];
  let ended = false;
  let endCaptured = false;

  async function captureEnd(): Promise<void> {
    if (endCaptured) return;
    endCaptured = true;
    states.push(await captureState(page, run, states.length, 'end'));
    const last = scenes[scenes.length - 1];
    if (last !== undefined) last.after = states.length - 1;
  }

  return {
    async start() {
      fs.rmSync(path.join(run.outDir, 'observe'), { recursive: true, force: true });
    },

    async scene(id, narration, opts) {
      if (ended) throw new Error('demo.scene: called after demo.end()');
      collector.add(id, narration, opts);
      const ai = normalizeAi(id, opts?.ai);
      const state = await captureState(page, run, states.length, id);
      states.push(state);
      const previous = scenes[scenes.length - 1];
      if (previous !== undefined) previous.after = state.index;
      scenes.push({
        id,
        order: scenes.length,
        narration: narration ?? null,
        caption: opts?.caption ?? null,
        ai,
        before: state.index,
        after: null,
      });
    },

    async wait() {},

    async end() {
      await captureEnd();
      ended = true;
    },

    elapsedMs: () => 0,

    async finish(passed) {
      if (!passed) return;
      if (scenes.length > 0) await captureEnd();
      writeJson(path.join(run.outDir, 'observe.json'), ObserveFileSchema, {
        version: 1,
        demo: run.demo,
        viewport: { width: run.config.video.width, height: run.config.video.height },
        states,
        scenes,
      });
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (the old `tests/observe-demo.test.ts` still compiles; Prompt 13 replaces it and its text expectations).

---

## Prompt 13: tests/observe-demo.test.ts

**Context:** The previous tests adapted to the new capture: the fake frames return boxes for the visible-text script and a string for the full-text script (the fake tells them apart by the script text), the text expectations change, and one new test checks the separate full text file.
**Target File:** `tests/observe-demo.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { readJson } from '../src/io';
import { createObserveDemo, tidyText } from '../src/runtime/observe-demo';
import { NarrationFileSchema, ObserveFileSchema, resolveConfig, type Run } from '../src/schemas/index';

const JPEG = path.join(os.tmpdir(), 'pdg-observe-1280x800.jpg');

beforeAll(() => {
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=1280x800', '-frames:v', '1', JPEG],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
});

function makeRun(): Run {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-observe-'));
  return { version: 1, mode: 'observe', demo: 'demo-a', outDir, config: resolveConfig({}) };
}

function fakeFrame(url: string, boxes: unknown[], full: string) {
  return {
    url: () => url,
    evaluate: async (script: string) => (script.includes('createTreeWalker') ? boxes : full),
  };
}

function fakePage(failScreenshot: boolean = false): Page {
  const frames = [
    fakeFrame(
      'http://x/',
      [
        { text: 'Add', top: 50, left: 10, height: 20 },
        { text: 'Shop', top: 10, left: 10, height: 20 },
      ],
      'Shop\n\n\n\nAdd',
    ),
    fakeFrame('http://x/frame', [{ text: 'Inside the frame', top: 10, left: 10, height: 20 }], 'Inside the frame'),
  ];
  return {
    url: () => 'http://x/',
    title: async () => 'Shop',
    screenshot: async () => {
      if (failScreenshot) throw new Error('boom');
      return fs.readFileSync(JPEG);
    },
    frames: () => frames,
    ariaSnapshot: async () => '- heading "Shop"',
  } as unknown as Page;
}

const observed = (run: Run) => readJson(path.join(run.outDir, 'observe.json'), ObserveFileSchema);

describe('tidyText', () => {
  it('trims trailing spaces and collapses blank lines', () => {
    expect(tidyText('a  \n\n\n\nb \n')).toBe('a\n\nb');
  });
});

describe('observe demo', () => {
  it('captures a state at every scene call and at the end and links before and after', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one', 'Hello.');
    await demo.scene('two', null, { ai: { hint: ' Add an item ' } });
    await demo.end();
    await demo.finish(true);
    const file = observed(run);
    expect(file.states.map((s) => s.label)).toEqual(['one', 'two', 'end']);
    expect(file.scenes).toEqual([
      { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: null, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'Add an item' }, before: 1, after: 2 },
    ]);
    for (const name of ['00-one.jpg', '00-one.txt', '00-one.full.txt', '00-one.aria.txt', '02-end.jpg']) {
      expect(fs.existsSync(path.join(run.outDir, 'observe', name))).toBe(true);
    }
    expect(file.states[0]).toMatchObject({ url: 'http://x/', title: 'Shop', error: null });
  });

  it('stores the visible rows of every frame in reading order', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const text = fs.readFileSync(path.join(run.outDir, 'observe', '00-one.txt'), 'utf8');
    expect(text).toBe('Shop\nAdd\n\n--- frame http://x/frame ---\nInside the frame');
    expect(observed(run).states[0].textChars).toBe(text.length);
    expect(observed(run).states[0].text).toBe('observe/00-one.txt');
  });

  it('stores the full page text separately', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const full = fs.readFileSync(path.join(run.outDir, 'observe', '00-one.full.txt'), 'utf8');
    expect(full).toBe('Shop\n\nAdd\n\n--- frame http://x/frame ---\nInside the frame');
    expect(observed(run).states[0].fullText).toBe('observe/00-one.full.txt');
  });

  it('downscales screenshots to the configured width and never enlarges them', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const size = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', path.join(run.outDir, 'observe', '00-one.jpg')],
      { encoding: 'utf8' },
    ).trim();
    expect(size).toBe('768x480');
  });

  it('captures the end state once, also when end() was not called', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    expect(observed(run).states.map((s) => s.label)).toEqual(['one', 'end']);
    expect(observed(run).scenes[0].after).toBe(1);
  });

  it('writes nothing when the test failed', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one');
    await demo.finish(false);
    expect(fs.existsSync(path.join(run.outDir, 'observe.json'))).toBe(false);
  });

  it('keeps going when a capture fails and records the problem', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage(true));
    await demo.start();
    await demo.scene('one');
    await demo.finish(true);
    const state = observed(run).states[0];
    expect(state.screenshot).toBeNull();
    expect(state.error).toContain('screenshot: boom');
    expect(state.text).not.toBeNull();
  });

  it('rejects an invalid ai option', async () => {
    const demo = createObserveDemo(makeRun(), fakePage());
    await demo.start();
    await expect(demo.scene('one', null, { ai: {} })).rejects.toThrow(/ai needs at least one/);
  });

  it('also writes narration.json like collect', async () => {
    const run = makeRun();
    const demo = createObserveDemo(run, fakePage());
    await demo.start();
    await demo.scene('one', 'Hello.');
    await demo.scene('two');
    await demo.finish(true);
    const narration = readJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema);
    expect(narration.scenes.map((s) => s.id)).toEqual(['one', 'two']);
  });
});
```

**Verify:** `npx vitest run tests/observe-demo.test.ts tests/e2e-observe.test.ts` → `11 passed` (10 + 1).

---

## Prompt 14: docs/ai.md

**Context:** Describe the new page text. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the line ``- `observe/NN-<scene>.txt`: the text of the page and of every iframe (`innerText`);``
Instruction: replace that line with these two lines.
```
- `observe/NN-<scene>.txt`: what is visible in the viewport as text, in reading order, one row per line with table cells joined by ` | `, plus the state of form fields (`[Search Pages: tool]`, `[x] Compare previous`, `[Group by: Week]`); iframes follow after a `--- frame <url> ---` line. This is what the AI steps read;
- `observe/NN-<scene>.full.txt`: the full text of the page and of every iframe (`innerText`), including closed menus and everything below the viewport;
```

**Verify:** `grep -n "full.txt" docs/ai.md` shows the new line.

---

## Review gate (human)

1. `npm run check`: all tests pass. If AI-3 is applied, the totals are 70 test files and 395 tests (384 + 4 + 2 + 3 + 1 + 1 new, the replaced observe-demo tests count one more than before).
2. **Describe your product** in `demos/gsc-demo/demo.config.ts` (or `pdg.config.ts`):
```ts
ai: {
  title: 'GSC Insight',
  description: 'A browser tool that analyses Google Search Console exports: dates, grouping, page and query filters, and countries.',
},
```
   `pdg brief` and `pdg eval narration` now print a warning when both are missing.
3. Capture again: `node bin/pdg.js observe gsc-demo`, then look at `.build/gsc-demo/observe/01-grouping-intro.txt` (the visible rows) next to the screenshot. Paste one file.
4. `node bin/pdg.js brief gsc-demo --scene dates-intro --level text`: the scene information must now be short and readable, the examples labelled `Example (a different product, ...)`, and the product line present. Paste the last 40 lines.
5. Re-run the evaluation: `node bin/pdg.js eval narration --demo gsc-demo --levels hint,text --runs 2` and paste the table plus 3 or 4 narrations of the new report.

**A question I need answered for the next step (style):** your own narrations are very short ("search pages", "gsc analysis by dates", "group data by weeks/months to remove seasonal variations"), while the generated ones are two full sentences. Which do you want from the AI: (a) short, caption-like lines in your style, one short sentence of at most about 12 words; (b) one fuller sentence of up to about 25 words; or (c) two sentences as now? Setting it is just configuration, for example for (a): `ai: { style: 'One short sentence of at most 12 words, in the present tense.', minChars: 10, maxChars: 90 }`.
