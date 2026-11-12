# prd-demo-gen — AI-5 (scene proposals: `pdg propose` + `ai` hints in `pdg apply`)

**Scope:** `pdg propose <demo>` lets the model split the statements of a recorded test into scenes. It writes an edits file (`.build/<demo>/proposal.json`) that `pdg apply` already understands (extended with an `ai` hint), or applies it at once with `--apply`. The inserted markers are `await demo.scene('id', null, { ai: 'hint' })`, so `pdg narrate` then writes the narrations. The full path is: record → `propose --apply` → `narrate` → `run`.

**Design decisions (as agreed)**
- Everything tunable is a setting, as with narration: `ai.prompt.proposeSystem`, `ai.prompt.propose` (one line per element, `{{placeholders}}`, an unknown one is an error), `ai.propose.role` (`narration` by default, or `implementer`), `ai.propose.maxScenes` (12), `ai.propose.minStatements` (2). No evaluation structure: you read the table.
- The model sees only the statement outline (the same summaries as `pdg outline`), the product description and the scenes that already exist. It answers `{"scenes": [{"start": <step number>, "id": "...", "hint": "..."}]}`.
- **Small models cannot be trusted with numeric rules, so the tool repairs instead of rejecting** and prints a `note:` for every repair: starts that do not exist are dropped, the first scene is moved to the first step after the page opening, a start that is an existing marker or the same as another is dropped, scenes with fewer than `minStatements` steps are dropped, more than `maxScenes` are cut, ids are turned into kebab-case and made unique (also against existing markers), an empty hint falls back to the summary of the first step. The model is asked again only when nothing usable is left.
- `proposal.json` has `basedOn` (the file hash), so `pdg apply` refuses it when the spec changed meanwhile.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order. Between Prompt 2 and Prompt 4 the settings-documentation tests are expected to fail (new settings without documentation); they pass again after Prompt 4.

---

## Prompt 1: src/schemas/prompt-defaults.ts

**Context:** The default texts of the two new prompts.
**Target File:** `src/schemas/prompt-defaults.ts` (edit)

**Change 1:**
Identifier: end of file
Instruction: add this block at the very end of the file (leave a blank line before it).
```ts
export const DEFAULT_PROPOSE_SYSTEM: string[] = [
  'You split a recorded product demo into scenes for a narrated video.',
  'Rules:',
  '- A scene is a short run of consecutive steps that shows one idea to the viewer, for example opening a menu and picking a value, or typing a search and reading the result.',
  '- At most {{maxScenes}} scenes, and every scene has at least {{minStatements}} steps.',
  '- "start" is the number in square brackets of the first step of the scene. Starts grow from one scene to the next.',
  '- "id" is a short kebab-case name such as "filter-pages", different for every scene.',
  '- "hint" is one plain sentence about what the scene shows the viewer and why it matters. Do not list button labels and do not mention code.',
  '- Use only the steps shown. Do not invent features.',
  'Answer with a JSON object: {"scenes": [{"start": <number>, "id": "<kebab-case>", "hint": "<sentence>"}]}',
];

export const DEFAULT_PROPOSE_PROMPT: string[] = [
  '{{product}}',
  '',
  '{{existing}}',
  '',
  'Steps of the recording (the number in square brackets is the step number):',
  '{{outline}}',
  '',
  'Split the steps into scenes. {{startNote}}',
];
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/schemas/config.ts

**Context:** The new settings. Three edits: import the two defaults, add the two prompts to `PromptSchema`, add `ai.propose`.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: inside the import from `'./prompt-defaults'`, the line `  DEFAULT_FACTS_SYSTEM,`
Instruction: add these two lines directly after it.
```ts
  DEFAULT_PROPOSE_PROMPT,
  DEFAULT_PROPOSE_SYSTEM,
```

**Change 2:**
Identifier: inside `PromptSchema`, the line `  facts: z.array(z.string()).default(DEFAULT_FACTS_PROMPT),`
Instruction: add these two lines directly after it.
```ts
  proposeSystem: z.array(z.string()).default(DEFAULT_PROPOSE_SYSTEM),
  propose: z.array(z.string()).default(DEFAULT_PROPOSE_PROMPT),
```

**Change 3:**
Identifier: inside `AiSchema`, the line `  prompt: PromptSchema.prefault({}),`
Instruction: add these lines directly after it.
```ts
  propose: z
    .object({
      role: z.enum(['narration', 'implementer']).default('narration'),
      maxScenes: z.number().int().min(1).default(12),
      minStatements: z.number().int().min(1).default(2),
    })
    .prefault({}),
```

**Verify:**
```
npx tsc --noEmit
node -e "require('tsx/cjs'); const {resolveConfig}=require('./src/schemas/index'); const a=resolveConfig({}).ai; console.log(JSON.stringify(a.propose), a.prompt.proposeSystem.length, a.prompt.propose.length)"
```
Expected: `tsc` no output; `{"role":"narration","maxScenes":12,"minStatements":2} 9 8`

---

## Prompt 3: src/config-docs.ts

**Context:** Documentation of the five new settings (the documentation test requires one entry per setting). One edit.
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: the line that starts `  'ai.prompt.facts':`
Instruction: add these five lines directly after it.
```ts
  'ai.prompt.proposeSystem': 'system prompt of pdg propose, one line per element; placeholders: {{maxScenes}} {{minStatements}} {{product}} {{existing}} {{outline}} {{startNote}}',
  'ai.prompt.propose': 'message of pdg propose, one line per element; placeholders: {{product}} {{existing}} {{outline}} {{startNote}} {{maxScenes}} {{minStatements}} (empty ones disappear)',
  'ai.propose.role': 'which model settings pdg propose uses: narration (default) or implementer',
  'ai.propose.maxScenes': 'most scenes pdg propose adds in one run; further proposals are dropped',
  'ai.propose.minStatements': 'fewest steps in a proposed scene; a proposal closer than this to another scene is dropped',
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

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → all pass; `grep -c "ai.propose" docs/config-reference.md` prints `3`.

---

## Prompt 5: src/ast/edits.ts

**Context:** The edits format gets an `ai` hint (string). Three edits: the schema, the empty-value check in `validateEdits`, and `markerStatement` (the hint is written last in the options: `{ caption: '...', ai: '...' }`).
**Target File:** `src/ast/edits.ts` (edit)

**Change 1:**
Identifier: inside `EditSchema`, the line `    offsetMs: z.number().int().min(0).optional(),`
Instruction: add this line directly after it.
```ts
    ai: z.string().optional(),
```

**Change 2:**
Identifier: the line `    for (const key of ['caption', 'tts'] as const) {`
Instruction: replace it with:
```ts
    for (const key of ['caption', 'tts', 'ai'] as const) {
```

**Change 3:**
Identifier: the line ``  if (edit.offsetMs !== undefined) options.push(`offsetMs: ${edit.offsetMs}`);``
Instruction: add this line directly after it.
```ts
  if (edit.ai !== undefined) options.push(`ai: ${tsString(oneLine(edit.ai))}`);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ast-edits.test.ts tests/ast-apply.test.ts` → all pass.

---

## Prompt 6: tests/ast-edits-ai.test.ts

**Context:** Tests for the `ai` field of the edits.
**Target File:** `tests/ast-edits-ai.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { applyEdits } from '../src/ast/apply';
import { EditSchema, markerStatement, validateEdits } from '../src/ast/edits';

describe('ai hint in edits', () => {
  it('writes a marker with only an ai hint, and with a narration', () => {
    expect(markerStatement({ insertBefore: 1, id: 'filter-pages', ai: 'Search the pages.' })).toBe(
      "await demo.scene('filter-pages', null, { ai: 'Search the pages.' });",
    );
    expect(markerStatement({ insertBefore: 1, id: 'x', narration: 'Hello there.', ai: 'hint' })).toBe(
      "await demo.scene('x', 'Hello there.', { ai: 'hint' });",
    );
  });

  it('writes the hint after the other options and escapes quotes', () => {
    expect(markerStatement({ insertBefore: 1, id: 'x', caption: 'Cap', ai: "It's a hint" })).toBe(
      "await demo.scene('x', null, { caption: 'Cap', ai: 'It\\'s a hint' });",
    );
  });

  it('accepts the field and rejects an empty hint', () => {
    expect(EditSchema.safeParse({ insertBefore: 0, id: 'a', ai: 'hint' }).success).toBe(true);
    expect(validateEdits([{ insertBefore: 0, id: 'a', ai: '  ' }], 3, [])).toEqual(['edit 1 ("a"): ai is empty']);
  });

  it('pdg apply inserts the marker before the statement', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-edits-ai-'));
    const file = path.join(dir, 'a.spec.ts');
    fs.writeFileSync(
      file,
      [
        "import { test } from '../../src/demo-fixture';",
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.goto('http://x/');",
        "  await page.getByRole('button', { name: 'Go' }).click();",
        '  await demo.end();',
        '});',
        '',
      ].join('\n'),
    );
    const result = applyEdits(file, [{ insertBefore: 1, id: 'pick', ai: 'Pick the dates.' }], { dryRun: true });
    const lines = result.text.split('\n');
    const marker = lines.indexOf("  await demo.scene('pick', null, { ai: 'Pick the dates.' });");
    expect(marker).toBeGreaterThan(-1);
    expect(lines[marker + 1]).toBe("  await page.getByRole('button', { name: 'Go' }).click();");
  });
});
```

**Verify:** `npx vitest run tests/ast-edits-ai.test.ts` → `4 passed`.

---

## Prompt 7: src/ai/propose.ts

**Context:** The proposal logic. `normalizeScenes` repairs the model's answer (see the design notes) and returns the scenes and the notes; `proposeVars` builds the placeholders (`product`, `existing`, `outline`, `startNote`, `maxScenes`, `minStatements`); `generateProposal` renders the two prompts from the settings, asks the model with a JSON schema (at most `2 * maxScenes` scenes, no length limit on text, so nothing is cut) and normalizes; an answer without any usable scene is sent back with a reason. The step list the model sees leaves out the closing `await demo.end()` and shows existing markers as `(scene "id" starts here)`.
**Target File:** `src/ai/propose.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import type { OutlineItem } from '../ast/outline';
import { SCENE_ID_PATTERN, type Config } from '../schemas/index';
import { chatJson, toJsonSchema, type LlmClient } from './llm';
import { renderTemplate } from './template';

export interface ProposedScene {
  insertBefore: number;
  id: string;
  hint: string;
}

export interface Proposal {
  scenes: ProposedScene[];
  notes: string[];
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

export interface Limits {
  maxScenes: number;
  minStatements: number;
}

interface RawScene {
  start: number;
  id: string;
  hint: string;
}

const isOpen = (item: OutlineItem): boolean => item.kind === 'statement' && item.summary.startsWith('open ');
const isEnd = (item: OutlineItem): boolean => item.kind === 'statement' && /^await demo\.end\(/.test(item.text);

function usableCount(items: OutlineItem[]): number {
  let usable = items.length;
  while (usable > 0 && isEnd(items[usable - 1])) usable--;
  return usable;
}

function firstStep(items: OutlineItem[], usable: number): number {
  let index = 0;
  while (index < usable && isOpen(items[index])) index++;
  return index;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

export function normalizeScenes(
  raw: RawScene[],
  items: OutlineItem[],
  limits: Limits,
): { scenes: ProposedScene[]; notes: string[] } {
  const notes: string[] = [];
  const usable = usableCount(items);
  const startIndex = firstStep(items, usable);
  const markers = items
    .filter((item) => item.kind === 'marker')
    .map((item) => item.index)
    .sort((a, b) => a - b);
  const markerAt = new Set(markers);
  const used = new Set(items.map((item) => item.markerId).filter((id): id is string => id !== null));

  const valid = raw.filter((r) => Number.isInteger(r.start) && r.start >= 0 && r.start < usable);
  if (valid.length < raw.length) {
    notes.push(`${raw.length - valid.length} proposed scene(s) dropped: the step number does not exist`);
  }
  const sorted = valid.map((r) => ({ ...r })).sort((a, b) => a.start - b.start);

  for (const r of sorted) {
    if (r.start < startIndex) {
      notes.push(`scene "${r.id}" moved from step ${r.start} to step ${startIndex} (opening the page is not a scene)`);
      r.start = startIndex;
    }
  }
  const firstMarker = markers.length > 0 ? markers[0] : Infinity;
  if (sorted.length > 0 && sorted[0].start > startIndex && firstMarker > sorted[0].start) {
    notes.push(`scene "${sorted[0].id}" moved from step ${sorted[0].start} to step ${startIndex} so that the first steps belong to a scene`);
    sorted[0].start = startIndex;
  }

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
    const previousKept = kept.length > 0 ? kept[kept.length - 1].start : undefined;
    const previous = Math.max(previousMarker ?? -1, previousKept ?? -1);
    if (previous >= 0) {
      const steps = r.start - previous - (markerAt.has(previous) ? 1 : 0);
      if (steps < limits.minStatements) {
        notes.push(`scene "${r.id}" dropped: fewer than ${limits.minStatements} steps since the previous scene`);
        continue;
      }
    }
    const nextMarker = markers.find((m) => m > r.start);
    if (nextMarker !== undefined && nextMarker - r.start < limits.minStatements) {
      notes.push(`scene "${r.id}" dropped: fewer than ${limits.minStatements} steps before the next scene`);
      continue;
    }
    kept.push(r);
  }

  if (kept.length > limits.maxScenes) {
    notes.push(`${kept.length - limits.maxScenes} scene(s) dropped: more than ${limits.maxScenes} scenes`);
    kept.length = limits.maxScenes;
  }

  const scenes = kept.map((r, n): ProposedScene => {
    let base = slug(r.id);
    if (base === '' || !SCENE_ID_PATTERN.test(base)) base = `scene-${n + 1}`;
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
    used.add(id);
    if (id !== r.id) notes.push(`scene id "${r.id}" written as "${id}"`);
    let hint = r.hint.replace(/\s+/g, ' ').trim();
    if (hint === '') {
      hint = items[r.start].summary;
      notes.push(`scene "${id}" had no hint; the summary of its first step was used`);
    }
    return { insertBefore: r.start, id, hint };
  });
  return { scenes, notes };
}

export function proposeVars(config: Config, items: OutlineItem[]): Record<string, string> {
  const usable = usableCount(items);
  const startIndex = firstStep(items, usable);
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);
  const markers = items.filter((item) => item.kind === 'marker');
  const existing =
    markers.length > 0
      ? `Scenes that already exist (do not repeat them): ${markers.map((m) => `"${m.markerId}" (step ${m.index})`).join(', ')}`
      : '';
  const outline = items
    .slice(0, usable)
    .map((item) => (item.kind === 'marker' ? `[${item.index}] (scene "${item.markerId}" starts here)` : `[${item.index}] ${item.summary}`))
    .join('\n');
  return {
    product: product.join('\n'),
    existing,
    outline,
    startNote: markers.length === 0 ? `The first scene starts at step ${startIndex}.` : '',
    maxScenes: String(config.ai.propose.maxScenes),
    minStatements: String(config.ai.propose.minStatements),
  };
}

export interface GenerateProposalOptions {
  retries?: number;
  settingsPath?: string;
}

export async function generateProposal(
  client: LlmClient,
  config: Config,
  items: OutlineItem[],
  opts: GenerateProposalOptions = {},
): Promise<Proposal> {
  const limits: Limits = { maxScenes: config.ai.propose.maxScenes, minStatements: config.ai.propose.minStatements };
  const vars = proposeVars(config, items);
  const system = renderTemplate(config.ai.prompt.proposeSystem, vars, 'ai.prompt.proposeSystem');
  const user = renderTemplate(config.ai.prompt.propose, vars, 'ai.prompt.propose');

  const forServer = z.object({
    scenes: z.array(z.object({ start: z.number().int(), id: z.string(), hint: z.string() })).min(1).max(limits.maxScenes * 2),
  });
  const validating = z
    .object({ scenes: z.array(z.object({ start: z.number(), id: z.string(), hint: z.string() })) })
    .transform((raw) => normalizeScenes(raw.scenes, items, limits))
    .superRefine((value, ctx) => {
      if (value.scenes.length === 0) {
        ctx.addIssue({
          code: 'custom',
          message:
            'no usable scene: every start was out of range or too close to another scene; use the numbers in square brackets from the list',
          path: ['scenes'],
        });
      }
    });

  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'scenes',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  return {
    scenes: result.value.scenes,
    notes: result.value.notes,
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0. If `tsc` reports that `config.ai.title` or `config.ai.description` does not exist, STOP and paste the error.

---

## Prompt 8: tests/ai-propose.test.ts

**Context:** Tests for the repairs, the placeholders and the retry.
**Target File:** `tests/ai-propose.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { OutlineItem } from '../src/ast/outline';
import { generateProposal, normalizeScenes, proposeVars } from '../src/ai/propose';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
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

const PLAIN: OutlineItem[] = [
  item(0, 'open "http://x/"'),
  item(1, 'click button "A"'),
  item(2, 'click button "B"'),
  item(3, 'fill field "C" with "tool"'),
  item(4, 'press Enter in field "C"'),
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

const limits = { maxScenes: 12, minStatements: 2 };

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

describe('normalizeScenes', () => {
  it('keeps good proposals, writes ids in kebab-case and tidies the hint', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'Pick Dates!', hint: ' Choose  the range. ' },
        { start: 4, id: 'search', hint: 'Search.' },
      ],
      PLAIN,
      limits,
    );
    expect(result.scenes).toEqual([
      { insertBefore: 1, id: 'pick-dates', hint: 'Choose the range.' },
      { insertBefore: 4, id: 'search', hint: 'Search.' },
    ]);
    expect(result.notes).toContain('scene id "Pick Dates!" written as "pick-dates"');
  });

  it('moves the first scene to the first step and drops steps that do not exist (also the closing end)', () => {
    const result = normalizeScenes(
      [
        { start: 0, id: 'a', hint: 'A.' },
        { start: 7, id: 'b', hint: 'B.' },
        { start: 99, id: 'c', hint: 'C.' },
        { start: 4, id: 'd', hint: 'D.' },
      ],
      PLAIN,
      limits,
    );
    expect(result.scenes.map((s) => [s.insertBefore, s.id])).toEqual([
      [1, 'a'],
      [4, 'd'],
    ]);
    expect(result.notes.join(' ')).toContain('2 proposed scene(s) dropped');
    expect(result.notes.join(' ')).toContain('moved from step 0 to step 1');
  });

  it('drops scenes that are too close or start at the same step', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: 'A.' },
        { start: 2, id: 'b', hint: 'B.' },
        { start: 2, id: 'c', hint: 'C.' },
        { start: 5, id: 'd', hint: 'D.' },
      ],
      PLAIN,
      limits,
    );
    expect(result.scenes.map((s) => s.id)).toEqual(['a', 'd']);
    expect(result.notes).toHaveLength(2);
  });

  it('respects existing markers: no scene at a marker, ids stay unique', () => {
    const result = normalizeScenes(
      [
        { start: 3, id: 'x', hint: 'X.' },
        { start: 1, id: 'dates', hint: 'Dates.' },
      ],
      WITH_MARKER,
      limits,
    );
    expect(result.scenes).toEqual([{ insertBefore: 1, id: 'dates-2', hint: 'Dates.' }]);
    expect(result.notes).toContain('scene "x" dropped: a scene already starts at step 3');
  });

  it('cuts at maxScenes and fills an empty hint from the first step', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: '' },
        { start: 4, id: 'b', hint: 'B.' },
      ],
      PLAIN,
      { maxScenes: 1, minStatements: 2 },
    );
    expect(result.scenes).toEqual([{ insertBefore: 1, id: 'a', hint: 'click button "A"' }]);
    expect(result.notes.join(' ')).toContain('1 scene(s) dropped: more than 1 scenes');
  });
});

describe('generateProposal', () => {
  it('builds the prompts from the settings and asks again when nothing usable is left', async () => {
    const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data' } });
    const client = new ScriptedClient([
      { scenes: [{ start: 99, id: 'nope', hint: 'Nothing.' }] },
      { scenes: [{ start: 1, id: 'pick-dates', hint: 'Choose the range.' }] },
    ]);
    const proposal = await generateProposal(client, config, PLAIN);
    expect(proposal.attempts).toBe(2);
    expect(proposal.scenes).toEqual([{ insertBefore: 1, id: 'pick-dates', hint: 'Choose the range.' }]);

    const first = client.requests[0].messages;
    expect(String(first[0].content)).toContain('You split a recorded product demo into scenes');
    expect(String(first[1].content)).toContain('Product: GSC');
    expect(String(first[1].content)).toContain('[1] click button "A"');
    expect(String(first[1].content)).not.toContain('demo.end');
    expect(String(first[1].content)).toContain('The first scene starts at step 1.');
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('no usable scene');
  });

  it('shows existing markers and puts the limits into the placeholders', () => {
    const vars = proposeVars(resolveConfig({ ai: { propose: { maxScenes: 5, minStatements: 3 } } }), WITH_MARKER);
    expect(vars.existing).toBe('Scenes that already exist (do not repeat them): "dates" (step 3)');
    expect(vars.outline).toContain('[3] (scene "dates" starts here)');
    expect(vars.startNote).toBe('');
    expect([vars.maxScenes, vars.minStatements]).toEqual(['5', '3']);
  });
});
```

**Verify:** `npx vitest run tests/ai-propose.test.ts` → `7 passed`.

---

## Prompt 9: src/stages/propose.ts

**Context:** The stage behind the command. `proposeDemo` reads the outline of the spec, uses the model settings of `ai.propose.role`, writes `.build/<demo>/proposal.json` (`{ basedOn, edits: [{ insertBefore, id, ai }] }`, readable by `pdg apply`) unless `dryRun`, appends one line to `.build/<demo>/ai-history.jsonl`, and with `apply` inserts the markers through the existing apply code. `--apply` together with `--dry-run` is an error. `formatPropose` prints one block per scene (step number, id, hint, the step it starts with), the notes, and what to do next.
**Target File:** `src/stages/propose.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { productWarning } from '../ai/brief';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { generateProposal, type ProposedScene } from '../ai/propose';
import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import type { Config } from '../schemas/index';
import { applyDemoEdits, outlineDemo } from './spec-tools';

export interface ProposeOptions {
  root?: string;
  config?: Config;
  client?: LlmClient;
  apply?: boolean;
  dryRun?: boolean;
}

export interface ProposeResult {
  demo: string;
  scenes: (ProposedScene & { startsWith: string })[];
  notes: string[];
  warnings: string[];
  file: string | null;
  applied: number;
  attempts: number;
}

export async function proposeDemo(demo: string, opts: ProposeOptions = {}): Promise<ProposeResult> {
  if (opts.apply === true && opts.dryRun === true) {
    throw new Error('--apply needs the proposal file; do not combine it with --dry-run');
  }
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const outline = outlineDemo(demo, { root });
  const role = config.ai.propose.role;
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);

  const proposal = await generateProposal(client, config, outline.items, {
    retries: settings.retries,
    settingsPath: `ai.${role}`,
  });

  let file: string | null = null;
  if (opts.dryRun !== true) {
    const dir = buildDir(demo, root);
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'proposal.json');
    const edits = proposal.scenes.map((s) => ({ insertBefore: s.insertBefore, id: s.id, ai: s.hint }));
    fs.writeFileSync(file, JSON.stringify({ basedOn: outline.fileHash, edits }, null, 2) + '\n');
    fs.appendFileSync(
      path.join(dir, 'ai-history.jsonl'),
      JSON.stringify({
        time: new Date().toISOString(),
        demo,
        kind: 'propose',
        baseURL: settings.baseURL,
        model: settings.model,
        attempts: proposal.attempts,
        scenes: proposal.scenes,
        notes: proposal.notes,
      }) + '\n',
    );
  }

  let applied = 0;
  if (opts.apply === true && file !== null) applied = applyDemoEdits(demo, file, { root }).inserted;

  const warning = productWarning(config);
  return {
    demo,
    scenes: proposal.scenes.map((s) => ({ ...s, startsWith: outline.items[s.insertBefore].summary })),
    notes: proposal.notes,
    warnings: warning === null ? [] : [warning],
    file,
    applied,
    attempts: proposal.attempts,
  };
}

export function formatPropose(result: ProposeResult): string {
  const lines: string[] = result.warnings.map((w) => `warning: ${w}`);
  for (const s of result.scenes) {
    lines.push(`[${s.insertBefore}] ${s.id}  ${s.hint}`, `      starts with: ${s.startsWith}`);
  }
  for (const note of result.notes) lines.push(`note: ${note}`);
  lines.push('');
  if (result.applied > 0) {
    lines.push(`${result.applied} markers inserted into the spec; next: pdg narrate ${result.demo}`);
  } else if (result.file !== null) {
    const rel = path.relative(process.cwd(), result.file);
    lines.push(`written to ${rel}; to insert the markers: pdg apply ${result.demo} ${rel}`);
  } else {
    lines.push('(dry run: nothing was written)');
  }
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 10: tests/propose.test.ts

**Context:** Tests for the stage with a temporary demo and a fake model.
**Target File:** `tests/propose.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir } from '../src/io';
import { resolveConfig } from '../src/schemas/index';
import { formatPropose, proposeDemo } from '../src/stages/propose';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/app');",
  "  await page.getByRole('button', { name: 'Last 30 Days' }).click();",
  "  await page.getByRole('button', { name: 'Apply' }).click();",
  "  await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
  "  await page.getByRole('textbox', { name: 'Search Pages...' }).press('Enter');",
  "  await page.getByRole('button', { name: 'Queries Filters' }).click();",
  "  await page.getByRole('button', { name: 'Clear' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const ANSWER = {
  scenes: [
    { start: 1, id: 'Pick dates', hint: 'Choose the date range.' },
    { start: 3, id: 'filter-pages', hint: 'Search the pages.' },
    { start: 5, id: 'queries', hint: 'Open the query filters.' },
  ],
};

class FixedClient implements LlmClient {
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    return { content: JSON.stringify(ANSWER), completionTokens: 20 };
  }
}

function makeRoot(): { root: string; spec: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-propose-'));
  const dir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  return { root, spec };
}

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data' } });
const proposalFile = (root: string): string => path.join(buildDir('demo-a', root), 'proposal.json');

describe('pdg propose', () => {
  it('writes a proposal file that pdg apply can read and leaves the spec alone', async () => {
    const { root, spec } = makeRoot();
    const result = await proposeDemo('demo-a', { root, config, client: new FixedClient() });
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
    const file = JSON.parse(fs.readFileSync(proposalFile(root), 'utf8'));
    expect(file.basedOn).toMatch(/^[0-9a-f]{12}$/);
    expect(file.edits).toEqual([
      { insertBefore: 1, id: 'pick-dates', ai: 'Choose the date range.' },
      { insertBefore: 3, id: 'filter-pages', ai: 'Search the pages.' },
      { insertBefore: 5, id: 'queries', ai: 'Open the query filters.' },
    ]);
    expect(result.notes).toContain('scene id "Pick dates" written as "pick-dates"');
    expect(formatPropose(result)).toContain('[3] filter-pages  Search the pages.');
    expect(formatPropose(result)).toContain('pdg apply demo-a');
    const history = fs.readFileSync(path.join(buildDir('demo-a', root), 'ai-history.jsonl'), 'utf8');
    expect(JSON.parse(history.trim().split('\n')[0]).kind).toBe('propose');
  });

  it('--apply inserts the markers and changes nothing else', async () => {
    const { root, spec } = makeRoot();
    const result = await proposeDemo('demo-a', { root, config, client: new FixedClient(), apply: true });
    expect(result.applied).toBe(3);
    const text = fs.readFileSync(spec, 'utf8');
    expect(text).toContain("  await demo.scene('pick-dates', null, { ai: 'Choose the date range.' });");
    expect(
      text
        .split('\n')
        .filter((line) => !line.includes('demo.scene('))
        .join('\n'),
    ).toBe(SPEC);
    expect(formatPropose(result)).toContain('3 markers inserted into the spec; next: pdg narrate demo-a');
  });

  it('--dry-run writes nothing, and --apply together with --dry-run is an error', async () => {
    const { root, spec } = makeRoot();
    const result = await proposeDemo('demo-a', { root, config, client: new FixedClient(), dryRun: true });
    expect(result.file).toBeNull();
    expect(fs.existsSync(proposalFile(root))).toBe(false);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
    expect(formatPropose(result)).toContain('(dry run: nothing was written)');
    await expect(
      proposeDemo('demo-a', { root, config, client: new FixedClient(), apply: true, dryRun: true }),
    ).rejects.toThrow(/--apply/);
  });
});
```

**Verify:** `npx vitest run tests/propose.test.ts` → `3 passed`.

---

## Prompt 11: src/cli.ts

**Context:** The `propose` command. Two edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatNarrate, narrateDemo } from './stages/narrate';`
Instruction: add this line directly after it.
```ts
import { formatPropose, proposeDemo } from './stages/propose';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('propose <demo>')
  .description('let the model propose scene markers (ids and hints) for the statements of the demo test')
  .option('--apply', 'insert the proposed markers into the spec right away')
  .option('--dry-run', 'print the proposal and write nothing')
  .action(async (demo: string, options: { apply?: boolean; dryRun?: boolean }) => {
    console.log(formatPropose(await proposeDemo(demo, { apply: options.apply, dryRun: options.dryRun })));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js propose --help
```
Expected: `tsc` no output; the help lists `--apply` and `--dry-run`.

---

## Prompt 12: docs/ai.md

**Context:** Document the command. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the line `## Troubleshooting`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
````markdown
## pdg propose

```
node bin/pdg.js propose <demo> --dry-run   # show the proposal, write nothing
node bin/pdg.js propose <demo>             # write .build/<demo>/proposal.json
node bin/pdg.js propose <demo> --apply     # also insert the markers into the spec
node bin/pdg.js apply <demo> .build/<demo>/proposal.json   # insert them later (refused if the spec changed)
```

The model reads the statement outline (like `pdg outline`), the product description (`ai.title`, `ai.description`) and the scenes that already exist, and proposes where scenes start, an id and a one-sentence hint for each. The markers are inserted as `await demo.scene('id', null, { ai: 'hint' })`; `pdg narrate <demo>` then writes the narrations from the hints. Settings: `ai.prompt.proposeSystem`, `ai.prompt.propose` (one line per element, `{{placeholders}}`), `ai.propose.role` (`narration` or `implementer`), `ai.propose.maxScenes`, `ai.propose.minStatements`.

A small model cannot be trusted with numbers, so the tool repairs the answer and prints a `note:` for every repair: steps that do not exist are dropped, the first scene starts at the first step after the page opening, a scene at an existing marker or at the same step as another is dropped, scenes with fewer than `minStatements` steps are dropped, ids are made kebab-case and unique, and an empty hint is replaced by the summary of the first step. The model is asked again only when nothing usable is left. Review the result with `git diff` after `--apply`.
````

**Verify:** `grep -n "## pdg propose" docs/ai.md` shows the heading.

---

## Review gate (human)

1. `npm run check`: all tests pass. With the earlier fixes applied, the totals are 87 test files and 464 tests (450 + 4 + 7 + 3; the config tests keep their count). If your count differs, send me the totals.
2. Try it on a copy of your GSC demo without its markers (the model settings and `ai.title`/`ai.description` come from the demo config):
```
mkdir -p demos/gsc-propose
cp demos/gsc-demo/demo.config.ts demos/gsc-propose/
grep -v "demo.scene" demos/gsc-demo/gsc-demo.spec.ts > demos/gsc-propose/gsc-propose.spec.ts
node bin/pdg.js outline gsc-propose
node bin/pdg.js propose gsc-propose --dry-run
```
3. Paste the output of the last command. I want to see the scenes it proposes next to your manual markers (`grouping-intro`, `pages-intro`, `queries-intro`, `top-queries`, `countries-intro`), the `note:` lines, and how long it took.
4. If the proposal is reasonable: `node bin/pdg.js propose gsc-propose --apply`, then `node bin/pdg.js narrate gsc-propose --samples 3` and compare with your manual version.
