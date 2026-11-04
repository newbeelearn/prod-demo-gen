# prd-demo-gen — AI-3 Implementation Plan (A2/A3 core: scene brief, narration generator, quality checks, evaluation harness)

**Apply AI-1-fixes-1 and AI-2 first.** This plan uses `pdg observe`, the `ai` scene option, the `vision` role and `ai.context`.
**Scope:** everything between "evidence" and "a narration text", plus the tool that measures how good it is. Nothing writes into your spec yet (that is AI-4, `pdg narrate`).
1. **Scene brief:** what the model is told about a scene: product title/description/background (global), the scene's steps (from the spec), the scene's `ai` hint/context/instructions, the page text after the scene and what changed during it (from `observe`), optional vision facts or images, and the previous one or two narrations.
2. **Levels of evidence**, so the evaluation can show what each kind of input is worth:
   - `steps`: title, description, previous narrations and the steps only;
   - `hint`: plus background and the scene's `ai` hint, notes and instructions;
   - `text`: plus the page text at the end of the scene and the lines that were added or removed during it;
   - `facts`: plus facts from a vision model that looked at the before and after screenshots (two-stage: the vision model sees, the writer writes);
   - `images`: plus the two screenshots attached directly to the writer's message (the writer must be a vision-capable model, for example `--role vision`).
3. **Generator:** one model call per scene, fixed prompt template with two generic examples as chat turns, JSON answer `{ "narration": "..." }` constrained by a schema. **Hard rules** (retry with the problem list): length limits, one paragraph, plain text, no emoji, no wrapping quotes, no placeholders, no selectors or code talk. **Soft checks** (reported, never retried): does not refer to anything from the scene, mentions a number that is not in the scene information, starts like or is very similar to the previous narration.
4. **`pdg brief <demo>`:** prints the exact messages that would be sent (no model call), so prompts can be inspected and tuned.
5. **`pdg eval narration`:** runs the generator on every scene, several runs, several levels; prints pass rates, first-try rates, soft-warning rates, latency, tokens, a word-overlap number against your own narration (when the demo has one), a verdict per level (GOOD, USABLE, INADEQUATE) and the most common problems; writes a markdown report with every generated narration next to the reference. The mechanical numbers only say whether the output is usable; **you read the report to judge the quality**.
   - Sources: a real demo (`--demo gsc-demo`, needs `pdg observe`; the narrations in your spec are the references) or a committed fixture in `evals/narration/` (two are included: one from your real GSC outline, one small generic notes-app demo with page text and references).
6. New settings `ai.brief.maxTextChars` (1500), `ai.brief.maxChangeLines` (20), `ai.brief.previousScenes` (2).

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order. Between Prompt 1 and Prompt 3 the tests `tests/config-docs.test.ts` and `tests/docs-drift.test.ts` are expected to fail (new settings without documentation); do not run the whole suite before Prompt 3.

---

## Prompt 1: src/schemas/config.ts

**Context:** Add the brief settings. Two edits.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: the line `const AiSchema = z.object({`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
const BriefSchema = z.object({
  maxTextChars: z.number().int().positive().default(1500),
  maxChangeLines: z.number().int().positive().default(20),
  previousScenes: z.number().int().min(0).default(2),
});
```

**Change 2:**
Identifier: inside `AiSchema`, the line `  observe: ObserveSchema.prefault({}),`
Instruction: add this line directly after it.
```ts
  brief: BriefSchema.prefault({}),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/config-docs.ts

**Context:** Document the new settings. One edit.
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: inside the `Object.assign(CONFIG_DOCS, { ... })` call, the line `  'ai.observe.imageQuality': 'JPEG quality of those screenshots, 1 to 100',`
Instruction: add these lines directly after it.
```ts
  'ai.brief.maxTextChars': 'most characters of page text given to the model per scene',
  'ai.brief.maxChangeLines': 'most added page-text lines listed per scene (removed lines: a third of it)',
  'ai.brief.previousScenes': 'how many earlier narrations the model sees for continuity',
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: docs/config-reference.md

**Context:** Generated file. Do not type it by hand.
**Target File:** `docs/config-reference.md` (generated)

**Change 1:**
Identifier: command
Instruction: run this command in the repo root.
```
node bin/pdg.js config-docs > docs/config-reference.md
```

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → `6 passed`.

---

## Prompt 4: src/ai/evidence.ts

**Context:** Pure text helpers that keep the page text small. `diffText(before, after, maxLines)`: lines are trimmed, blank lines dropped; `added` = lines of `after` that are not in `before` (unique, in order, at most `maxLines`), `removed` = lines of `before` that are not in `after` (unique, at most a third of `maxLines`, minimum 1); every line is clipped to 120 characters; `truncated` is true when something was left out. `trimText(text, maxChars)` cuts at the last line break before the limit (if that keeps at least half of the allowed length) and appends `[...]`.
**Target File:** `src/ai/evidence.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export interface TextChange {
  added: string[];
  removed: string[];
  truncated: boolean;
}

export function clipLine(line: string, max: number = 120): string {
  return line.length > max ? line.slice(0, max - 3) + '...' : line;
}

function linesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function diffText(before: string, after: string, maxLines: number): TextChange {
  const beforeLines = linesOf(before);
  const afterLines = linesOf(after);
  const beforeSet = new Set(beforeLines);
  const afterSet = new Set(afterLines);
  const added = unique(afterLines.filter((line) => !beforeSet.has(line)));
  const removed = unique(beforeLines.filter((line) => !afterSet.has(line)));
  const removedLimit = Math.max(1, Math.floor(maxLines / 3));
  return {
    added: added.slice(0, maxLines).map((line) => clipLine(line)),
    removed: removed.slice(0, removedLimit).map((line) => clipLine(line)),
    truncated: added.length > maxLines || removed.length > removedLimit,
  };
}

export function trimText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const newline = cut.lastIndexOf('\n');
  const base = newline > maxChars * 0.5 ? cut.slice(0, newline) : cut;
  return base.trimEnd() + '\n[...]';
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 5: tests/ai-evidence.test.ts

**Context:** Tests for the evidence helpers.
**Target File:** `tests/ai-evidence.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { clipLine, diffText, trimText } from '../src/ai/evidence';

describe('diffText', () => {
  it('lists added and removed lines once each', () => {
    expect(diffText('A\nB\nC', 'A\nC\nD\nD', 20)).toEqual({ added: ['D'], removed: ['B'], truncated: false });
  });

  it('ignores whitespace and blank lines', () => {
    expect(diffText(' A \n\n B', 'A\nB', 20)).toEqual({ added: [], removed: [], truncated: false });
  });

  it('limits the lists and says when something was left out', () => {
    const after = Array.from({ length: 30 }, (_, i) => `new ${i}`).join('\n');
    const change = diffText('old 1\nold 2\nold 3', after, 5);
    expect(change.added).toHaveLength(5);
    expect(change.removed).toHaveLength(1);
    expect(change.truncated).toBe(true);
  });
});

describe('clipLine', () => {
  it('shortens long lines', () => {
    expect(clipLine('x'.repeat(130))).toBe('x'.repeat(117) + '...');
    expect(clipLine('short')).toBe('short');
  });
});

describe('trimText', () => {
  it('returns short text unchanged', () => {
    expect(trimText('abc', 10)).toBe('abc');
  });

  it('cuts at a line break when possible and marks the cut', () => {
    expect(trimText('line1\nline2\nline3', 14)).toBe('line1\nline2\n[...]');
    expect(trimText('x'.repeat(30), 10)).toBe('xxxxxxxxxx\n[...]');
  });
});
```

**Verify:** `npx vitest run tests/ai-evidence.test.ts` → `6 passed`.

---

## Prompt 6: src/ai/brief.ts

**Context:** The brief data structure and its assembly. `Level` and `LEVELS` name the evidence levels. `SceneEvidence` is what is known about a scene from the spec and from `observe` (steps, `ai` option, page text before and after, screenshot paths). `assembleBrief(config, scene, index, total, previous)` copies the global settings (`ai.title`, `ai.description`, `ai.context`, `ai.style`, `ai.minChars`, `ai.maxChars`), trims the page text to `ai.brief.maxTextChars`, computes the page-text change only when both texts exist, and keeps only the last `ai.brief.previousScenes` previous narrations (none when that setting is 0). `facts` starts as `null` (filled by the vision stage).
**Target File:** `src/ai/brief.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { AiScene, Config } from '../schemas/index';
import { diffText, trimText, type TextChange } from './evidence';

export type Level = 'steps' | 'hint' | 'text' | 'facts' | 'images';
export const LEVELS: Level[] = ['steps', 'hint', 'text', 'facts', 'images'];

export type Position = 'only' | 'first' | 'middle' | 'last';

export interface FactsResult {
  facts: string[];
  change: string;
}

export interface Brief {
  sceneId: string;
  position: Position;
  title: string | undefined;
  description: string | undefined;
  context: string | undefined;
  style: string;
  minChars: number;
  maxChars: number;
  steps: string[];
  ai: AiScene | null;
  textAfter: string | null;
  change: TextChange | null;
  facts: FactsResult | null;
  images: { before: string; after: string } | null;
  previous: { id: string; narration: string }[];
}

export interface SceneEvidence {
  id: string;
  steps: string[];
  ai: AiScene | null;
  textBefore: string | null;
  textAfter: string | null;
  images: { before: string; after: string } | null;
}

export function positionOf(index: number, total: number): Position {
  if (total <= 1) return 'only';
  if (index === 0) return 'first';
  if (index === total - 1) return 'last';
  return 'middle';
}

export function assembleBrief(
  config: Config,
  scene: SceneEvidence,
  index: number,
  total: number,
  previous: { id: string; narration: string }[],
): Brief {
  const settings = config.ai.brief;
  return {
    sceneId: scene.id,
    position: positionOf(index, total),
    title: config.ai.title,
    description: config.ai.description,
    context: config.ai.context,
    style: config.ai.style,
    minChars: config.ai.minChars,
    maxChars: config.ai.maxChars,
    steps: scene.steps,
    ai: scene.ai,
    textAfter: scene.textAfter === null ? null : trimText(scene.textAfter, settings.maxTextChars),
    change:
      scene.textBefore !== null && scene.textAfter !== null
        ? diffText(scene.textBefore, scene.textAfter, settings.maxChangeLines)
        : null,
    facts: null,
    images: scene.images,
    previous: settings.previousScenes === 0 ? [] : previous.slice(-settings.previousScenes),
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 7: tests/ai-brief.test.ts

**Context:** Tests for `positionOf` and `assembleBrief`.
**Target File:** `tests/ai-brief.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { assembleBrief, positionOf, type SceneEvidence } from '../src/ai/brief';
import { resolveConfig } from '../src/schemas/index';

const scene: SceneEvidence = {
  id: 'dates',
  steps: ['click button "Apply"'],
  ai: { hint: 'Apply the date range' },
  textBefore: 'Report\nLast 30 days',
  textAfter: 'Report\nSeptember',
  images: null,
};

const previous = [
  { id: 'a', narration: 'First.' },
  { id: 'b', narration: 'Second.' },
  { id: 'c', narration: 'Third.' },
];

describe('positionOf', () => {
  it('names the position of a scene', () => {
    expect(positionOf(0, 1)).toBe('only');
    expect(positionOf(0, 3)).toBe('first');
    expect(positionOf(1, 3)).toBe('middle');
    expect(positionOf(2, 3)).toBe('last');
  });
});

describe('assembleBrief', () => {
  it('copies the global settings, the steps and the ai option', () => {
    const config = resolveConfig({ ai: { title: 'GSC', description: 'A tool', context: 'Facts', minChars: 20, maxChars: 100 } });
    const brief = assembleBrief(config, scene, 1, 3, []);
    expect(brief).toMatchObject({
      sceneId: 'dates',
      position: 'middle',
      title: 'GSC',
      description: 'A tool',
      context: 'Facts',
      minChars: 20,
      maxChars: 100,
      steps: ['click button "Apply"'],
      ai: { hint: 'Apply the date range' },
      facts: null,
    });
    expect(brief.change).toEqual({ added: ['September'], removed: ['Last 30 days'], truncated: false });
  });

  it('trims the page text and keeps only the last previous narrations', () => {
    const config = resolveConfig({ ai: { brief: { maxTextChars: 10, previousScenes: 2 } } });
    const brief = assembleBrief(config, { ...scene, textAfter: 'Report\nSeptember 2026' }, 0, 2, previous);
    expect(brief.textAfter).toBe('Report\n[...]');
    expect(brief.previous.map((p) => p.id)).toEqual(['b', 'c']);
  });

  it('keeps no previous narrations when previousScenes is 0 and no change without texts', () => {
    const config = resolveConfig({ ai: { brief: { previousScenes: 0 } } });
    const brief = assembleBrief(config, { ...scene, textBefore: null }, 0, 1, previous);
    expect(brief.previous).toEqual([]);
    expect(brief.change).toBeNull();
    expect(brief.position).toBe('only');
  });
});
```

**Verify:** `npx vitest run tests/ai-brief.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 8: src/ai/scenes.ts

**Context:** Where scene evidence comes from.
- `extractSceneSteps(source, label)`: uses the outline of the spec; every `await demo.scene(...)` marker starts a scene, the statements up to the next marker are its steps (their summaries), except `demo.scene/wait/end` calls and `expect(...)` assertions; statements before the first marker belong to no scene.
- `loadDemoEvidence(demo, root)`: reads `.build/<demo>/observe.json` (error: run `pdg observe`), the steps from the spec, the page text files and screenshot paths of the `before` and `after` states of every scene, and the scene's narration as `reference`.
**Target File:** `src/ai/scenes.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSource } from '../ast/outline';
import { buildDir, readJson } from '../io';
import { specFile } from '../project';
import { ObserveFileSchema, type ObserveState } from '../schemas/index';
import type { SceneEvidence } from './brief';

export interface SceneSteps {
  id: string;
  steps: string[];
}

export interface EvalScene extends SceneEvidence {
  reference: string | null;
}

export function extractSceneSteps(source: string, label: string): SceneSteps[] {
  const { items } = outlineSource(source, label);
  const scenes: SceneSteps[] = [];
  let current: SceneSteps | null = null;
  for (const item of items) {
    if (item.kind === 'marker') {
      current = { id: item.markerId as string, steps: [] };
      scenes.push(current);
      continue;
    }
    if (current === null) continue;
    if (/^(await\s+)?demo\.(scene|wait|end)\b/.test(item.text)) continue;
    if (/^await\s+expect\(/.test(item.text)) continue;
    current.steps.push(item.summary);
  }
  return scenes;
}

export function loadDemoEvidence(demo: string, root: string): EvalScene[] {
  const dir = buildDir(demo, root);
  const observePath = path.join(dir, 'observe.json');
  if (!fs.existsSync(observePath)) {
    throw new Error(`${observePath} not found; run "pdg observe ${demo}" first`);
  }
  const observe = readJson(observePath, ObserveFileSchema);
  const spec = specFile(demo, root);
  const steps = new Map(extractSceneSteps(fs.readFileSync(spec, 'utf8'), spec).map((s) => [s.id, s.steps]));

  const readText = (state: ObserveState | undefined): string | null => {
    if (state === undefined || state.text === null) return null;
    const file = path.join(dir, state.text);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  const imagePath = (state: ObserveState | undefined): string | null => {
    if (state === undefined || state.screenshot === null) return null;
    const file = path.join(dir, state.screenshot);
    return fs.existsSync(file) ? file : null;
  };

  return observe.scenes.map((scene) => {
    const before = observe.states[scene.before];
    const after = scene.after === null ? undefined : observe.states[scene.after];
    const imageBefore = imagePath(before);
    const imageAfter = imagePath(after);
    return {
      id: scene.id,
      steps: steps.get(scene.id) ?? [],
      ai: scene.ai,
      textBefore: readText(before),
      textAfter: readText(after),
      images: imageBefore !== null && imageAfter !== null ? { before: imageBefore, after: imageAfter } : null,
      reference: scene.narration,
    };
  });
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: tests/ai-scenes.test.ts

**Context:** Tests for `extractSceneSteps` and `loadDemoEvidence` (temporary project root with a spec, an `observe.json`, text files and fake screenshots).
**Target File:** `tests/ai-scenes.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractSceneSteps, loadDemoEvidence } from '../src/ai/scenes';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, type ObserveFile } from '../src/schemas/index';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/');",
  "  await demo.scene('one', 'Hello.');",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  "  await expect(page.locator('#r')).toHaveText('ok');",
  '  await demo.wait(500);',
  "  await demo.scene('two');",
  "  await page.getByLabel('Name').fill('Bob');",
  '  await demo.end();',
  '});',
  '',
].join('\n');

function makeRoot(withObserve: boolean): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-scenes-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(path.join(specDir, 'demo-a.spec.ts'), SPEC);
  if (!withObserve) return root;

  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  for (const [name, text] of [
    ['00-one', 'Shop\nAdd'],
    ['01-two', 'Shop\nAdd\nAdded to cart'],
    ['02-end', 'Shop\nAdded to cart\nBob'],
  ]) {
    fs.writeFileSync(path.join(dir, 'observe', `${name}.txt`), text);
    fs.writeFileSync(path.join(dir, 'observe', `${name}.jpg`), 'fake');
  }
  const state = (index: number, label: string, name: string) => ({
    index,
    label,
    url: 'http://x/',
    title: 'T',
    screenshot: `observe/${name}.jpg`,
    text: `observe/${name}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  const observe: ObserveFile = {
    version: 1,
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'two', '01-two'), state(2, 'end', '02-end')],
    scenes: [
      { id: 'one', order: 0, narration: 'Hello.', caption: null, ai: { hint: 'Add an item' }, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: null, before: 1, after: 2 },
    ],
  };
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, observe);
  return root;
}

describe('extractSceneSteps', () => {
  it('groups statements by scene and leaves out demo calls and assertions', () => {
    expect(extractSceneSteps(SPEC, 'spec.ts')).toEqual([
      { id: 'one', steps: ['click button "Add"'] },
      { id: 'two', steps: ['fill field "Name" with "Bob"'] },
    ]);
  });
});

describe('loadDemoEvidence', () => {
  it('combines the spec steps with the observed texts, screenshots, ai options and references', () => {
    const root = makeRoot(true);
    const scenes = loadDemoEvidence('demo-a', root);
    expect(scenes).toHaveLength(2);
    expect(scenes[0]).toMatchObject({
      id: 'one',
      steps: ['click button "Add"'],
      ai: { hint: 'Add an item' },
      textBefore: 'Shop\nAdd',
      textAfter: 'Shop\nAdd\nAdded to cart',
      reference: 'Hello.',
    });
    expect(scenes[0].images?.before).toBe(path.join(root, '.build', 'demo-a', 'observe', '00-one.jpg'));
    expect(scenes[1]).toMatchObject({ id: 'two', ai: null, reference: null, textAfter: 'Shop\nAdded to cart\nBob' });
  });

  it('asks for pdg observe when observe.json is missing', () => {
    expect(() => loadDemoEvidence('demo-a', makeRoot(false))).toThrow(/pdg observe demo-a/);
  });
});
```

**Verify:** `npx vitest run tests/ai-scenes.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 10: src/ai/prompt.ts

**Context:** The fixed prompt template. `systemPrompt(brief)` holds the rules (style, character limits, plain text, say what the viewer sees and why, no selectors or code, use only the scene information, continue from the previous narration) and the answer format `{"narration": "<text>"}`. `userText(brief, level)` builds the scene information for the level (see "Levels" at the top; the product title and description are always included; background, goal, notes and instructions from `hint` upwards; page text and changes from `text` upwards; vision facts at `facts`; a sentence about the two images at `images`). `buildNarrationMessages` returns the system message, two generic example exchanges (user text and the JSON answer, built with the same builder at the same level, text-only at `images`), and the real user message; at level `images` the real user message is a list of parts: before image, after image, text. `formatMessages` and `estimateTokens` are for `pdg brief`.
**Target File:** `src/ai/prompt.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { imageDataUrl } from '../stages/llm-check';
import type { Brief, Level, Position } from './brief';
import type { ChatMessage, ContentPart } from './llm';

interface Includes {
  context: boolean;
  hint: boolean;
  text: boolean;
  facts: boolean;
  images: boolean;
}

export function includesFor(level: Level): Includes {
  return {
    context: level !== 'steps',
    hint: level !== 'steps',
    text: level === 'text' || level === 'facts' || level === 'images',
    facts: level === 'facts',
    images: level === 'images',
  };
}

export function systemPrompt(b: Brief): string {
  return [
    'You write the spoken narration for a product demo video, one scene at a time.',
    'Rules:',
    `- Style: ${b.style}`,
    `- Between ${b.minChars} and ${b.maxChars} characters.`,
    '- Plain text in one paragraph: no markdown, no lists, no emoji, no quotation marks around the text.',
    '- Say what the viewer sees and why it matters. Do not read button labels out one by one and never mention selectors, code or element names.',
    '- Use only what the scene information shows. Do not invent features, numbers or results.',
    '- Continue naturally from the previous narration; do not repeat it and do not greet again unless this is the first scene.',
    'Answer with a JSON object: {"narration": "<text>"}',
  ].join('\n');
}

function positionSentence(position: Position): string {
  if (position === 'only') return 'This is the only scene of the demo.';
  if (position === 'first') return 'This is the first scene of the demo.';
  if (position === 'last') return 'This is the last scene of the demo.';
  return '';
}

export function userText(b: Brief, level: Level): string {
  const inc = includesFor(level);
  const lines: string[] = [];
  if (b.title) lines.push(`Product: ${b.title}`);
  if (b.description) lines.push(`About: ${b.description}`);
  if (inc.context && b.context) lines.push(`Background: ${b.context}`);
  if (b.previous.length > 0) {
    lines.push('', 'Previous narration:');
    for (const p of b.previous) lines.push(`- ${p.id}: ${p.narration}`);
  }
  const sentence = positionSentence(b.position);
  lines.push('', `Scene "${b.sceneId}".${sentence === '' ? '' : ' ' + sentence}`);
  if (inc.hint && b.ai?.hint) lines.push(`Goal: ${b.ai.hint}`);
  if (inc.hint && b.ai?.context) lines.push(`Notes: ${b.ai.context}`);
  if (inc.hint && b.ai?.instructions) lines.push(`Extra instructions: ${b.ai.instructions}`);

  lines.push('', 'What the person does in this scene:');
  if (b.steps.length === 0) lines.push('(no steps)');
  else b.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));

  if (inc.text && b.textAfter !== null) lines.push('', 'Page text at the end of the scene:', b.textAfter);
  if (inc.text && b.change !== null && (b.change.added.length > 0 || b.change.removed.length > 0)) {
    lines.push('', 'What changed on the page during the scene:');
    if (b.change.added.length > 0) lines.push('Added:', ...b.change.added.map((l) => `+ ${l}`));
    if (b.change.removed.length > 0) lines.push('Removed:', ...b.change.removed.map((l) => `- ${l}`));
    if (b.change.truncated) lines.push('(more changes not shown)');
  }
  if (inc.facts && b.facts !== null) {
    lines.push('', 'Seen on the screenshots:', ...b.facts.facts.map((f) => `- ${f}`), `Change: ${b.facts.change}`);
  }
  if (inc.images && b.images !== null) {
    lines.push('', 'The first image shows the page before the scene and the second image shows it after the scene.');
  }
  lines.push('', `Write the narration for scene "${b.sceneId}".`);
  return lines.join('\n');
}

function userMessage(b: Brief, level: Level, loadImage: (path: string) => string): ChatMessage {
  const text = userText(b, level);
  if (includesFor(level).images && b.images !== null) {
    const parts: ContentPart[] = [
      { type: 'image_url', image_url: { url: loadImage(b.images.before) } },
      { type: 'image_url', image_url: { url: loadImage(b.images.after) } },
      { type: 'text', text },
    ];
    return { role: 'user', content: parts };
  }
  return { role: 'user', content: text };
}

function exampleBriefs(b: Brief): { brief: Brief; narration: string }[] {
  const base = {
    title: 'Notes',
    description: 'A simple note-taking web app.',
    context: undefined,
    style: b.style,
    minChars: b.minChars,
    maxChars: b.maxChars,
    facts: null,
    images: null,
  };
  const first: Brief = {
    ...base,
    sceneId: 'create-note',
    position: 'first',
    steps: ['click button "New note"', 'fill textbox "Title" with "Groceries"', 'click button "Save"'],
    ai: { hint: 'Create a first note and save it' },
    textAfter: 'Notes\nGroceries\nMilk, eggs, bread\nJust now',
    change: { added: ['Groceries', 'Milk, eggs, bread', 'Just now'], removed: ['No notes yet'], truncated: false },
    previous: [],
  };
  const firstNarration =
    'Let us start by creating a note. We give it a title and some text, save it, and it appears in the list straight away.';
  const last: Brief = {
    ...base,
    sceneId: 'search',
    position: 'last',
    steps: ['click field "Search notes"', 'fill field "Search notes" with "Gro"'],
    ai: { hint: 'Use the search box to find a note' },
    textAfter: 'Notes\nGroceries',
    change: { added: [], removed: ['Meeting notes', 'Reading list'], truncated: false },
    previous: [{ id: 'create-note', narration: firstNarration }],
  };
  const lastNarration =
    'Once the list grows, search helps. Typing a few letters filters the list down to the matching notes.';
  return [
    { brief: first, narration: firstNarration },
    { brief: last, narration: lastNarration },
  ];
}

export function buildNarrationMessages(
  brief: Brief,
  level: Level,
  loadImage: (path: string) => string = imageDataUrl,
): ChatMessage[] {
  const exampleLevel: Level = level === 'images' ? 'text' : level;
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(brief) }];
  for (const example of exampleBriefs(brief)) {
    messages.push(
      { role: 'user', content: userText(example.brief, exampleLevel) },
      { role: 'assistant', content: JSON.stringify({ narration: example.narration }) },
    );
  }
  messages.push(userMessage(brief, level, loadImage));
  return messages;
}

export function formatMessages(messages: ChatMessage[]): string {
  return messages
    .map((m) => {
      const body =
        typeof m.content === 'string'
          ? m.content
          : m.content
              .map((p) => (p.type === 'text' ? p.text : p.type === 'image_url' ? '<image attached>' : '<audio attached>'))
              .join('\n');
      return `[${m.role}]\n${body}`;
    })
    .join('\n\n');
}

export function estimateTokens(messages: ChatMessage[]): { textTokens: number; images: number } {
  let chars = 0;
  let images = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') {
      chars += m.content.length;
      continue;
    }
    for (const part of m.content) {
      if (part.type === 'text') chars += part.text.length;
      else images += 1;
    }
  }
  return { textTokens: Math.ceil(chars / 4), images };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 11: tests/ai-prompt.test.ts

**Context:** Tests for the template at every level.
**Target File:** `tests/ai-prompt.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { buildNarrationMessages, estimateTokens, formatMessages, systemPrompt, userText } from '../src/ai/prompt';

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: 'GSC Insight',
  description: 'A tool that analyses Search Console exports.',
  context: 'Dates can be compared with the previous period.',
  style: 'Friendly and concise.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Custom Range..."', 'click button "Apply"'],
  ai: { hint: 'Pick September as the range', context: 'The range is shown on the button.', instructions: 'One sentence.' },
  textAfter: 'Report\nSeptember 2026',
  change: { added: ['September 2026'], removed: ['Last 30 days'], truncated: true },
  facts: { facts: ['A date picker is closed', 'The range button shows September'], change: 'The range changed.' },
  images: { before: '/x/before.jpg', after: '/x/after.jpg' },
  previous: [{ id: 'intro', narration: 'Welcome to the tool.' }],
};

describe('systemPrompt', () => {
  it('contains the style, the limits and the answer format', () => {
    const text = systemPrompt(brief);
    expect(text).toContain('Style: Friendly and concise.');
    expect(text).toContain('Between 30 and 220 characters.');
    expect(text).toContain('{"narration": "<text>"}');
  });
});

describe('userText by level', () => {
  it('steps: title, previous narration and steps only', () => {
    const text = userText(brief, 'steps');
    expect(text).toContain('Product: GSC Insight');
    expect(text).toContain('- intro: Welcome to the tool.');
    expect(text).toContain('1. click button "Custom Range..."');
    for (const missing of ['Background:', 'Goal:', 'Notes:', 'Extra instructions:', 'Page text', 'What changed', 'Seen on']) {
      expect(text).not.toContain(missing);
    }
  });

  it('hint: adds the background and the scene goal, notes and instructions', () => {
    const text = userText(brief, 'hint');
    expect(text).toContain('Background: Dates can be compared with the previous period.');
    expect(text).toContain('Goal: Pick September as the range');
    expect(text).toContain('Notes: The range is shown on the button.');
    expect(text).toContain('Extra instructions: One sentence.');
    expect(text).not.toContain('Page text');
  });

  it('text: adds the page text and the changes', () => {
    const text = userText(brief, 'text');
    expect(text).toContain('Page text at the end of the scene:\nReport\nSeptember 2026');
    expect(text).toContain('Added:\n+ September 2026');
    expect(text).toContain('Removed:\n- Last 30 days');
    expect(text).toContain('(more changes not shown)');
    expect(text).not.toContain('Seen on the screenshots');
  });

  it('facts: adds what the vision model saw', () => {
    const text = userText(brief, 'facts');
    expect(text).toContain('Seen on the screenshots:\n- A date picker is closed\n- The range button shows September\nChange: The range changed.');
  });

  it('names the position of the scene', () => {
    expect(userText({ ...brief, position: 'first' }, 'steps')).toContain('Scene "dates". This is the first scene of the demo.');
    expect(userText({ ...brief, position: 'last' }, 'steps')).toContain('This is the last scene of the demo.');
    expect(userText({ ...brief, position: 'only' }, 'steps')).toContain('This is the only scene of the demo.');
    expect(userText(brief, 'steps')).toContain('Scene "dates".\n');
  });
});

describe('buildNarrationMessages', () => {
  it('has the system message, two example exchanges with JSON answers, and the real question', () => {
    const messages = buildNarrationMessages(brief, 'text');
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    for (const index of [2, 4]) {
      const answer = JSON.parse(messages[index].content as string);
      expect(typeof answer.narration).toBe('string');
    }
    expect(messages[5].content).toBe(userText(brief, 'text'));
  });

  it('attaches both screenshots at level images and keeps the examples text-only', () => {
    const messages = buildNarrationMessages(brief, 'images', (p) => `data:image/jpeg;base64,${p}`);
    const last = messages[5].content as { type: string; image_url?: { url: string }; text?: string }[];
    expect(last.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
    expect(last[0].image_url?.url).toBe('data:image/jpeg;base64,/x/before.jpg');
    expect(last[2].text).toContain('The first image shows the page before the scene');
    expect(typeof messages[1].content).toBe('string');
  });
});

describe('formatMessages and estimateTokens', () => {
  it('prints roles and image markers and counts images', () => {
    const messages = buildNarrationMessages(brief, 'images', () => 'data:x');
    const text = formatMessages(messages);
    expect(text).toContain('[system]');
    expect(text).toContain('<image attached>');
    const estimate = estimateTokens(messages);
    expect(estimate.images).toBe(2);
    expect(estimate.textTokens).toBeGreaterThan(100);
  });
});
```

**Verify:** `npx vitest run tests/ai-prompt.test.ts` → `9 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 12: src/ai/checks.ts

**Context:** The quality checks.
- `hardProblems(text, { minChars, maxChars })`: too short, too long, line breaks, markdown (`*`, `_`, backtick, `#`, list bullets or numbers at the start), emoji, wrapped in quotation marks, placeholders (`TODO`, `lorem ipsum`, `...`), code or selector talk (braces, angle brackets, `=>`, `::`, `nth-child`, `locator`, `selector`, the word `div`, class-like `.btn-ghost`).
- `softProblems(text, brief)`: no content word shared with the scene's grounding words (quoted labels in the steps, the scene's hint and notes, added and removed page-text lines, vision facts); numbers in the narration that appear nowhere in the scene information (steps, hint, notes, title, description, background, page text, changes, facts, previous narrations); starts with the same three words as the previous narration; word overlap with the previous narration above 0.5.
- `jaccard`, `contentWords` (lowercase words of 3+ letters without stop words and numbers) are shared with the evaluation.
**Target File:** `src/ai/checks.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { Brief } from './brief';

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

function allowedNumbers(b: Brief): Set<string> {
  const texts: string[] = [...b.steps, b.title ?? '', b.description ?? '', b.context ?? '', b.textAfter ?? ''];
  if (b.ai) texts.push(b.ai.hint ?? '', b.ai.context ?? '', b.ai.instructions ?? '');
  if (b.change) texts.push(...b.change.added, ...b.change.removed);
  if (b.facts) texts.push(...b.facts.facts, b.facts.change);
  for (const p of b.previous) texts.push(p.narration);
  return new Set(texts.flatMap(numbersIn));
}

export function softProblems(text: string, b: Brief): string[] {
  const problems: string[] = [];

  const tokens = groundingTokens(b);
  const narrationWords = new Set(contentWords(text));
  if (tokens.size > 0 && ![...narrationWords].some((w) => tokens.has(w))) {
    problems.push('does not refer to anything from this scene');
  }

  const allowed = allowedNumbers(b);
  for (const n of new Set(numbersIn(text))) {
    if (!allowed.has(n)) problems.push(`mentions the number ${n}, which is not in the scene information`);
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

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 13: tests/ai-checks.test.ts

**Context:** Tests for the hard and soft checks.
**Target File:** `tests/ai-checks.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { contentWords, hardProblems, jaccard, narrationProblems, softProblems } from '../src/ai/checks';

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: 'GSC Insight',
  description: 'A tool for Search Console exports.',
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Custom Range..."', 'click button "Apply"'],
  ai: { hint: 'Pick the date range' },
  textAfter: 'Report\nSeptember 2026',
  change: { added: ['September 2026'], removed: ['Last 30 days'], truncated: false },
  facts: null,
  images: null,
  previous: [{ id: 'intro', narration: 'Welcome to the tool, where we explore Search Console data.' }],
};

const GOOD = 'We choose a custom date range and apply it, so the report covers September 2026.';

describe('hardProblems', () => {
  it('accepts a clean narration', () => {
    expect(hardProblems(GOOD, brief)).toEqual([]);
  });

  it('reports each violated rule', () => {
    const cases: [string, string][] = [
      ['Too short.', 'too short'],
      ['x'.repeat(230), 'too long'],
      ['First line of the narration here.\nSecond line of the narration.', 'one paragraph'],
      ['We pick the **date range** and apply it to the whole report.', 'markdown'],
      ['We pick the date range and apply it to the whole report \u{1F389}', 'emoji'],
      ['"We pick the date range and apply it to the whole report."', 'quotation marks'],
      ['We pick the date range, TODO: finish this sentence later on.', 'placeholders'],
      ['We click the locator for the date range button and apply it.', 'selectors'],
      ['We open .btn-ghost and then apply the date range to the report.', 'selectors'],
    ];
    for (const [text, expected] of cases) {
      expect(hardProblems(text, brief).join(' | '), text).toContain(expected);
    }
  });
});

describe('softProblems', () => {
  it('accepts a grounded narration', () => {
    expect(softProblems(GOOD, brief)).toEqual([]);
  });

  it('flags a narration that is not about the scene and numbers that are not in the scene information', () => {
    const off = softProblems('Everything here is calm and tidy, with 12 reports ready to read.', brief);
    expect(off).toContain('does not refer to anything from this scene');
    expect(off).toContain('mentions the number 12, which is not in the scene information');
  });

  it('flags a narration that repeats the previous one', () => {
    const same = softProblems('Welcome to the tool, where we explore Search Console range data.', brief);
    expect(same).toContain('starts like the previous narration');
    expect(same).toContain('is very similar to the previous narration');
  });
});

describe('helpers', () => {
  it('contentWords drops stop words, short words and numbers; jaccard compares sets', () => {
    expect(contentWords('The 12 date ranges and an ox')).toEqual(['date', 'ranges']);
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3);
    expect(jaccard(new Set(), new Set())).toBe(0);
    expect(narrationProblems(GOOD, brief)).toEqual({ hard: [], soft: [] });
  });
});
```

**Verify:** `npx vitest run tests/ai-checks.test.ts` → `6 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 14: src/ai/narration.ts

**Context:** The generator and the vision facts stage.
- `generateNarration(client, brief, level, opts)`: messages from `buildNarrationMessages`; the JSON schema sent to the server is `{ narration: string with minLength/maxLength }`; the answer is validated with the hard rules (every problem becomes an issue, so the model is asked again with the problem list); returns the trimmed narration, attempts, soft problems, token counts and latency.
- `observeFacts(client, brief, opts)`: the vision stage for level `facts`: system prompt "Answer questions about the provided images. Base every answer only on what can be seen. Answer with JSON only.", user parts: before image, after image, text asking for `{ "facts": [...up to 6...], "change": "..." }`. Results are cached by a hash of both images, the hint and a model key through an optional cache (the evaluation uses a file cache).
**Target File:** `src/ai/narration.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { imageDataUrl } from '../stages/llm-check';
import type { Brief, FactsResult, Level } from './brief';
import { hardProblems, softProblems } from './checks';
import { chatJson, toJsonSchema, type LlmClient } from './llm';
import { buildNarrationMessages } from './prompt';

export interface GenerateOptions {
  retries?: number;
  loadImage?: (path: string) => string;
}

export interface GeneratedNarration {
  narration: string;
  attempts: number;
  soft: string[];
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export async function generateNarration(
  client: LlmClient,
  brief: Brief,
  level: Level,
  opts: GenerateOptions = {},
): Promise<GeneratedNarration> {
  const forServer = z.object({ narration: z.string().min(brief.minChars).max(brief.maxChars) });
  const validating = z.object({ narration: z.string() }).superRefine((value, ctx) => {
    for (const problem of hardProblems(value.narration, brief)) {
      ctx.addIssue({ code: 'custom', message: problem, path: ['narration'] });
    }
  });

  const started = Date.now();
  const result = await chatJson(client, {
    messages: buildNarrationMessages(brief, level, opts.loadImage),
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'narration',
    retries: opts.retries,
  });
  const narration = result.value.narration.trim();
  return {
    narration,
    attempts: result.attempts,
    soft: softProblems(narration, brief),
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    latencyMs: Date.now() - started,
  };
}

export interface FactsCache {
  get(key: string): FactsResult | undefined;
  set(key: string, value: FactsResult): void;
}

export interface FactsOptions {
  retries?: number;
  loadImage?: (path: string) => string;
  cache?: FactsCache;
  modelKey?: string;
}

const FactsSchema = z.object({
  facts: z.array(z.string().min(1).max(160)).min(1).max(6),
  change: z.string().min(1).max(240),
});

const FACTS_SYSTEM =
  'Answer questions about the provided images. Base every answer only on what can be seen. Answer with JSON only.';

export async function observeFacts(client: LlmClient, brief: Brief, opts: FactsOptions = {}): Promise<FactsResult> {
  if (brief.images === null) throw new Error(`scene "${brief.sceneId}" has no screenshots`);
  const load = opts.loadImage ?? imageDataUrl;
  const before = load(brief.images.before);
  const after = load(brief.images.after);
  const key = createHash('sha256')
    .update([before, after, brief.ai?.hint ?? '', opts.modelKey ?? ''].join('\n'))
    .digest('hex');
  const cached = opts.cache?.get(key);
  if (cached !== undefined) return cached;

  const goal = brief.ai?.hint ? ` The goal of the scene is: ${brief.ai.hint}.` : '';
  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: FACTS_SYSTEM },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: before } },
          { type: 'image_url', image_url: { url: after } },
          {
            type: 'text',
            text:
              `The first image shows an application before a scene and the second image shows it after the scene.${goal} ` +
              'Reply with a JSON object with "facts": up to 6 short statements about visible labels, values and controls that matter for this scene, ' +
              'and "change": one sentence describing what changed between the two images.',
          },
        ],
      },
    ],
    schema: FactsSchema,
    name: 'facts',
    retries: opts.retries,
  });
  opts.cache?.set(key, result.value);
  return result.value;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 15: tests/ai-narration.test.ts

**Context:** Tests with a scripted client.
**Target File:** `tests/ai-narration.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { generateNarration, observeFacts } from '../src/ai/narration';
import type { FactsResult } from '../src/ai/brief';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: string[];
  constructor(answers: string[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: this.answers.shift() as string, promptTokens: 10, completionTokens: 5 };
  }
}

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: 'GSC Insight',
  description: undefined,
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Apply"'],
  ai: { hint: 'Apply the date range' },
  textAfter: null,
  change: null,
  facts: null,
  images: { before: '/x/before.jpg', after: '/x/after.jpg' },
  previous: [],
};

const GOOD = 'We apply the date range and the report updates with the new period.';
const answer = (narration: string): string => JSON.stringify({ narration });

describe('generateNarration', () => {
  it('returns the narration, the attempts and no soft problems for a good answer', async () => {
    const client = new ScriptedClient([answer(GOOD)]);
    const result = await generateNarration(client, brief, 'hint');
    expect(result).toMatchObject({ narration: GOOD, attempts: 1, soft: [], promptTokens: 10, completionTokens: 5 });
  });

  it('sends a JSON schema with the length limits', async () => {
    const client = new ScriptedClient([answer(GOOD)]);
    await generateNarration(client, brief, 'hint');
    const request = client.requests[0];
    expect(request.jsonSchema?.name).toBe('narration');
    expect((request.jsonSchema?.schema as any).properties.narration).toMatchObject({
      type: 'string',
      minLength: 30,
      maxLength: 220,
    });
  });

  it('asks again with the list of problems when a hard rule is violated', async () => {
    const client = new ScriptedClient([answer('Too short.'), answer(GOOD)]);
    const result = await generateNarration(client, brief, 'hint');
    expect(result.attempts).toBe(2);
    const repair = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(repair.content)).toContain('too short');
  });

  it('reports soft problems without asking again', async () => {
    const client = new ScriptedClient([answer('Everything here is calm and tidy, with plenty to read.')]);
    const result = await generateNarration(client, brief, 'hint');
    expect(result.attempts).toBe(1);
    expect(result.soft).toContain('does not refer to anything from this scene');
  });

  it('attaches the screenshots at level images', async () => {
    const client = new ScriptedClient([answer(GOOD)]);
    await generateNarration(client, brief, 'images', { loadImage: (p) => `data:${p}` });
    const messages = client.requests[0].messages;
    const last = messages[messages.length - 1].content as { type: string }[];
    expect(last.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
  });
});

describe('observeFacts', () => {
  const facts = '{"facts":["A range button","A closed picker"],"change":"The range changed."}';

  it('sends both images and the goal and returns the facts', async () => {
    const client = new ScriptedClient([facts]);
    const result = await observeFacts(client, brief, { loadImage: (p) => `data:${p}` });
    expect(result).toEqual({ facts: ['A range button', 'A closed picker'], change: 'The range changed.' });
    const user = client.requests[0].messages[1].content as { type: string; text?: string }[];
    expect(user.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
    expect(user[2].text).toContain('The goal of the scene is: Apply the date range.');
  });

  it('uses the cache for the same images and goal', async () => {
    const store = new Map<string, FactsResult>();
    const cache = { get: (k: string) => store.get(k), set: (k: string, v: FactsResult) => void store.set(k, v) };
    const client = new ScriptedClient([facts]);
    const first = await observeFacts(client, brief, { loadImage: (p) => `data:${p}`, cache });
    const second = await observeFacts(client, brief, { loadImage: (p) => `data:${p}`, cache });
    expect(second).toEqual(first);
    expect(client.requests).toHaveLength(1);
  });
});
```

**Verify:** `npx vitest run tests/ai-narration.test.ts` → `7 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 16: src/ai/eval.ts

**Context:** The evaluation harness core.
- `EvalFixtureSchema`: `{ name, title?, description?, context?, scenes: [{ id, steps, ai?, textBefore?, textAfter?, reference? }] }`.
- `runEval`: for every level and run, the scenes are generated in order, each run with its own chain of previous narrations (a failed scene continues with its reference if it has one); the `facts` level calls the vision client first (cached) and needs screenshots; `images` needs screenshots. Every scene gives one `EvalRecord`.
- `summarizeEval`: per level: scenes, `okRate` (generation succeeded within the retries), `firstTryRate`, `softRate`, averages (attempts, latency, completion tokens), average word overlap with the reference, the verdict and the three most common problems (numbers in messages are replaced by `N`).
- `verdictFor`: GOOD when ok rate is at least 95% and first-try rate at least 60%; USABLE when ok rate is at least 80%; otherwise INADEQUATE.
- `formatEvalSummary` prints the table; `renderEvalReport` makes the markdown report with every narration next to its reference.
**Target File:** `src/ai/eval.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { AiSceneSchema, type Config } from '../schemas/index';
import { assembleBrief, type Level } from './brief';
import { contentWords, jaccard } from './checks';
import type { LlmClient } from './llm';
import { generateNarration, observeFacts, type FactsCache } from './narration';
import type { EvalScene } from './scenes';

export const EvalFixtureSchema = z.object({
  name: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  context: z.string().optional(),
  scenes: z
    .array(
      z.object({
        id: z.string().min(1),
        steps: z.array(z.string()),
        ai: AiSceneSchema.nullable().optional(),
        textBefore: z.string().nullable().optional(),
        textAfter: z.string().nullable().optional(),
        reference: z.string().nullable().optional(),
      }),
    )
    .min(1),
});

export type EvalFixture = z.output<typeof EvalFixtureSchema>;

export interface EvalRecord {
  level: Level;
  run: number;
  sceneId: string;
  ok: boolean;
  attempts: number;
  latencyMs: number;
  completionTokens: number;
  narration: string | null;
  soft: string[];
  error: string | null;
  reference: string | null;
  overlap: number | null;
}

export interface RunEvalOptions {
  client: LlmClient;
  visionClient?: LlmClient;
  config: Config;
  scenes: EvalScene[];
  levels: Level[];
  runs: number;
  retries?: number;
  loadImage?: (path: string) => string;
  factsCache?: FactsCache;
  modelKey?: string;
  onProgress?: (line: string) => void;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function wordOverlap(a: string, b: string): number {
  return round2(jaccard(new Set(contentWords(a)), new Set(contentWords(b))));
}

export async function runEval(o: RunEvalOptions): Promise<EvalRecord[]> {
  const records: EvalRecord[] = [];
  for (const level of o.levels) {
    for (let run = 1; run <= o.runs; run++) {
      const previous: { id: string; narration: string }[] = [];
      for (let i = 0; i < o.scenes.length; i++) {
        const scene = o.scenes[i];
        const brief = assembleBrief(o.config, scene, i, o.scenes.length, previous);
        const started = Date.now();
        const base = { level, run, sceneId: scene.id, reference: scene.reference };
        try {
          if ((level === 'facts' || level === 'images') && scene.images === null) {
            throw new Error('no screenshots for this scene (run "pdg observe")');
          }
          if (level === 'facts') {
            if (o.visionClient === undefined) throw new Error('no vision client configured');
            brief.facts = await observeFacts(o.visionClient, brief, {
              retries: o.retries,
              loadImage: o.loadImage,
              cache: o.factsCache,
              modelKey: o.modelKey,
            });
          }
          const result = await generateNarration(o.client, brief, level, {
            retries: o.retries,
            loadImage: o.loadImage,
          });
          previous.push({ id: scene.id, narration: result.narration });
          records.push({
            ...base,
            ok: true,
            attempts: result.attempts,
            latencyMs: Date.now() - started,
            completionTokens: result.completionTokens,
            narration: result.narration,
            soft: result.soft,
            error: null,
            overlap: scene.reference !== null ? wordOverlap(result.narration, scene.reference) : null,
          });
          o.onProgress?.(`${level} run ${run} ${scene.id}: ok`);
        } catch (e) {
          records.push({
            ...base,
            ok: false,
            attempts: 0,
            latencyMs: Date.now() - started,
            completionTokens: 0,
            narration: null,
            soft: [],
            error: (e as Error).message,
            overlap: null,
          });
          if (scene.reference !== null) previous.push({ id: scene.id, narration: scene.reference });
          o.onProgress?.(`${level} run ${run} ${scene.id}: failed`);
        }
      }
    }
  }
  return records;
}

export type Verdict = 'GOOD' | 'USABLE' | 'INADEQUATE';

export function verdictFor(okRate: number, firstTryRate: number): Verdict {
  if (okRate >= 0.95 && firstTryRate >= 0.6) return 'GOOD';
  if (okRate >= 0.8) return 'USABLE';
  return 'INADEQUATE';
}

export interface LevelSummary {
  level: Level;
  scenes: number;
  okRate: number;
  firstTryRate: number;
  softRate: number;
  avgAttempts: number;
  avgLatencyMs: number;
  avgCompletionTokens: number;
  avgOverlap: number | null;
  verdict: Verdict;
  topProblems: [string, number][];
}

function normalizeProblem(message: string): string {
  return message.replace(/\([^)]*\)/g, '').replace(/\d+/g, 'N').trim().slice(0, 80);
}

export function summarizeEval(records: EvalRecord[]): LevelSummary[] {
  const levels = [...new Set(records.map((r) => r.level))];
  return levels.map((level) => {
    const rs = records.filter((r) => r.level === level);
    const ok = rs.filter((r) => r.ok);
    const rate = (n: number): number => (rs.length === 0 ? 0 : n / rs.length);
    const avg = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
    const overlaps = ok.map((r) => r.overlap).filter((x): x is number => x !== null);
    const counts = new Map<string, number>();
    for (const r of rs) {
      for (const message of [...(r.error !== null ? [r.error] : []), ...r.soft]) {
        const key = normalizeProblem(message);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const okRate = rate(ok.length);
    const firstTryRate = rate(ok.filter((r) => r.attempts === 1).length);
    return {
      level,
      scenes: rs.length,
      okRate,
      firstTryRate,
      softRate: rate(ok.filter((r) => r.soft.length > 0).length),
      avgAttempts: round2(avg(ok.map((r) => r.attempts))),
      avgLatencyMs: Math.round(avg(rs.map((r) => r.latencyMs))),
      avgCompletionTokens: Math.round(avg(ok.map((r) => r.completionTokens))),
      avgOverlap: overlaps.length > 0 ? round2(avg(overlaps)) : null,
      verdict: verdictFor(okRate, firstTryRate),
      topProblems: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
    };
  });
}

export function formatEvalSummary(summaries: LevelSummary[]): string {
  const pct = (x: number): string => `${Math.round(x * 100)}%`;
  const row = (cells: string[]): string =>
    [8, 7, 6, 10, 6, 9, 10, 7, 8]
      .map((width, i) => cells[i].padEnd(width))
      .join('  ')
      .concat('  ', cells[9]);
  const lines = [row(['level', 'scenes', 'ok', 'first-try', 'soft', 'attempts', 'latency', 'tokens', 'overlap', 'verdict'])];
  for (const s of summaries) {
    lines.push(
      row([
        s.level,
        String(s.scenes),
        pct(s.okRate),
        pct(s.firstTryRate),
        pct(s.softRate),
        String(s.avgAttempts),
        `${s.avgLatencyMs} ms`,
        String(s.avgCompletionTokens),
        s.avgOverlap === null ? '-' : String(s.avgOverlap),
        s.verdict,
      ]),
    );
  }
  for (const s of summaries) {
    if (s.topProblems.length > 0) {
      lines.push(`  ${s.level}: ${s.topProblems.map(([message, n]) => `${n}x ${message}`).join('; ')}`);
    }
  }
  return lines.join('\n');
}

export interface ReportMeta {
  name: string;
  writer: string;
  vision: string | null;
  runs: number;
  date: string;
}

export function renderEvalReport(meta: ReportMeta, records: EvalRecord[]): string {
  const summaries = summarizeEval(records);
  const lines: string[] = [
    `# Narration evaluation: ${meta.name}`,
    '',
    `- date: ${meta.date}`,
    `- writer model: ${meta.writer}`,
    ...(meta.vision !== null ? [`- vision model: ${meta.vision}`] : []),
    `- runs per level: ${meta.runs}`,
    '',
    '```',
    formatEvalSummary(summaries),
    '```',
    '',
    'The numbers say whether the output is usable. Read the narrations below to judge the quality.',
  ];
  for (const s of summaries) {
    lines.push('', `## Level: ${s.level} (${s.verdict})`);
    const runs = [...new Set(records.filter((r) => r.level === s.level).map((r) => r.run))];
    for (const run of runs) {
      lines.push('', `### Run ${run}`);
      for (const r of records.filter((x) => x.level === s.level && x.run === run)) {
        if (r.ok) {
          lines.push(`- **${r.sceneId}** (attempts ${r.attempts}, ${r.latencyMs} ms): ${r.narration}`);
          for (const soft of r.soft) lines.push(`  - soft: ${soft}`);
        } else {
          lines.push(`- **${r.sceneId}**: FAILED: ${r.error}`);
        }
        if (r.reference !== null) lines.push(`  - reference: ${r.reference}`);
      }
    }
  }
  return lines.join('\n') + '\n';
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 17: tests/ai-eval.test.ts

**Context:** Tests for the harness with function-driven clients (no server).
**Target File:** `tests/ai-eval.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { FactsResult } from '../src/ai/brief';
import {
  formatEvalSummary,
  renderEvalReport,
  runEval,
  summarizeEval,
  verdictFor,
  wordOverlap,
  type EvalRecord,
} from '../src/ai/eval';
import type { EvalScene } from '../src/ai/scenes';
import { resolveConfig } from '../src/schemas/index';

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  private fn: (req: ChatRequest, n: number) => string;
  constructor(fn: (req: ChatRequest, n: number) => string) {
    this.fn = fn;
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: this.fn(req, this.requests.length), promptTokens: 10, completionTokens: 7 };
  }
}

const config = resolveConfig({});
const narrationAnswer = (n: number): string =>
  JSON.stringify({ narration: `In part ${n} we apply the filter and watch the table update.` });

const scene = (id: string, over: Partial<EvalScene> = {}): EvalScene => ({
  id,
  steps: [`click button "${id}"`],
  ai: { hint: `Use ${id}` },
  textBefore: 'Table\nOld',
  textAfter: 'Table\nNew',
  images: null,
  reference: null,
  ...over,
});

const record = (over: Partial<EvalRecord>): EvalRecord => ({
  level: 'steps',
  run: 1,
  sceneId: 'a',
  ok: true,
  attempts: 1,
  latencyMs: 1000,
  completionTokens: 30,
  narration: 'text',
  soft: [],
  error: null,
  reference: null,
  overlap: null,
  ...over,
});

describe('runEval', () => {
  it('produces one record per level, run and scene and carries the previous narration forward', async () => {
    const client = new FnClient((_req, n) => narrationAnswer(n));
    const records = await runEval({
      client,
      config,
      scenes: [scene('one'), scene('two')],
      levels: ['steps', 'hint'],
      runs: 2,
    });
    expect(records).toHaveLength(8);
    expect(records.every((r) => r.ok && r.attempts === 1)).toBe(true);
    const secondQuestion = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(secondQuestion.content)).toContain('Previous narration:');
    expect(String(secondQuestion.content)).toContain('In part 1 we apply the filter');
  });

  it('runs the vision stage first at level facts and passes the facts to the writer', async () => {
    const writer = new FnClient((_req, n) => narrationAnswer(n));
    const vision = new FnClient(() => '{"facts":["A table is shown"],"change":"The table changed."}');
    const records = await runEval({
      client: writer,
      visionClient: vision,
      config,
      scenes: [scene('one', { images: { before: '/x/a.jpg', after: '/x/b.jpg' } })],
      levels: ['facts'],
      runs: 1,
      loadImage: (p) => `data:${p}`,
    });
    expect(records[0].ok).toBe(true);
    expect(vision.requests).toHaveLength(1);
    const question = writer.requests[0].messages[writer.requests[0].messages.length - 1];
    expect(String(question.content)).toContain('Seen on the screenshots:');
  });

  it('records a failure, keeps going and uses the reference as the previous narration', async () => {
    const client = new FnClient((_req, n) => (n === 1 ? 'nope' : narrationAnswer(n)));
    const records = await runEval({
      client,
      config,
      scenes: [scene('one', { reference: 'Reference for one is here.' }), scene('two')],
      levels: ['steps'],
      runs: 1,
      retries: 0,
    });
    expect(records[0].ok).toBe(false);
    expect(records[0].error).toContain('did not give a valid answer');
    expect(records[1].ok).toBe(true);
    const secondQuestion = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(secondQuestion.content)).toContain('- one: Reference for one is here.');
  });

  it('fails a scene without screenshots at level images', async () => {
    const client = new FnClient(() => narrationAnswer(1));
    const records = await runEval({ client, config, scenes: [scene('one')], levels: ['images'], runs: 1 });
    expect(records[0].ok).toBe(false);
    expect(records[0].error).toContain('no screenshots');
    expect(client.requests).toHaveLength(0);
  });
});

describe('summaries', () => {
  it('summarizes rates, averages, overlap and the most common problems per level', () => {
    const records = [
      record({ attempts: 1, overlap: 0.4 }),
      record({ attempts: 1, soft: ['mentions the number 12, which is not in the scene information'] }),
      record({ attempts: 2, overlap: 0.2 }),
      record({ ok: false, attempts: 0, narration: null, error: 'the model did not give a valid answer after 3 attempts: x' }),
    ];
    const [s] = summarizeEval(records);
    expect(s).toMatchObject({
      level: 'steps',
      scenes: 4,
      okRate: 0.75,
      firstTryRate: 0.5,
      softRate: 0.25,
      avgAttempts: 1.33,
      avgOverlap: 0.3,
      verdict: 'INADEQUATE',
    });
    expect(s.topProblems.map(([message]) => message)).toEqual([
      'mentions the number N, which is not in the scene information',
      'the model did not give a valid answer after N attempts: x',
    ]);
  });

  it('gives the verdicts at their boundaries', () => {
    expect(verdictFor(0.96, 0.7)).toBe('GOOD');
    expect(verdictFor(0.96, 0.5)).toBe('USABLE');
    expect(verdictFor(0.8, 0.1)).toBe('USABLE');
    expect(verdictFor(0.79, 1)).toBe('INADEQUATE');
  });

  it('measures the word overlap with a reference', () => {
    expect(wordOverlap('We apply the filter to the table', 'We apply the filter to the table')).toBe(1);
    expect(wordOverlap('Completely different words here', 'Nothing shared whatsoever today')).toBe(0);
  });

  it('formats a table with one row per level', () => {
    const text = formatEvalSummary(
      summarizeEval([record({ level: 'steps' }), record({ level: 'hint', attempts: 2 })]),
    );
    const rows = text.split('\n');
    expect(rows[0].split(/\s+/)).toEqual(['level', 'scenes', 'ok', 'first-try', 'soft', 'attempts', 'latency', 'tokens', 'overlap', 'verdict']);
    expect(rows[1].split(/\s+/)).toEqual(['steps', '1', '100%', '100%', '0%', '1', '1000', 'ms', '30', '-', 'GOOD']);
    expect(rows[2].split(/\s+/)[0]).toBe('hint');
  });

  it('renders a report with every narration next to its reference', () => {
    const report = renderEvalReport(
      { name: 'demo-a', writer: 'http://x/v1 model local', vision: null, runs: 1, date: '2026-11-02' },
      [
        record({ sceneId: 'one', narration: 'Generated text.', reference: 'My own text.' }),
        record({ sceneId: 'two', ok: false, narration: null, error: 'boom' }),
      ],
    );
    expect(report).toContain('# Narration evaluation: demo-a');
    expect(report).toContain('## Level: steps (');
    expect(report).toContain('- **one** (attempts 1, 1000 ms): Generated text.');
    expect(report).toContain('  - reference: My own text.');
    expect(report).toContain('- **two**: FAILED: boom');
  });
});

describe('types', () => {
  it('keeps FactsResult usable by callers', () => {
    const facts: FactsResult = { facts: ['a'], change: 'b' };
    expect(facts.facts).toHaveLength(1);
  });
});
```

**Verify:** `npx vitest run tests/ai-eval.test.ts` → `10 passed`; `npx tsc --noEmit` → no output. If the "formats a table" expectations fail on spacing, paste the actual rows: the exact column layout is the most fragile part of this file.

---

## Prompt 18: evals/narration/gsc-insight.json

**Context:** Fixture built from the outline of your real GSC spec (steps exactly as `pdg outline` printed them). The `ai` hints are DRAFTS written by me from the scene ids and steps: edit them to your own words (the `hint` level depends on them). There are no page texts or references in this fixture; use `--demo gsc-demo` for those.
**Target File:** `evals/narration/gsc-insight.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folders) with exactly this content.
```json
{
  "name": "gsc-insight",
  "title": "GSC Insight",
  "description": "A browser tool that analyses Google Search Console exports: dates, grouping, page and query filters, and countries.",
  "scenes": [
    {
      "id": "dates-intro",
      "steps": [
        "click button \"Last 30 Days\"",
        "click button \"Custom Range...\"",
        "select \"8\" in combobox",
        "click button \"1\"",
        "click button \"30\"",
        "click button \"Apply\"",
        "click button \"-09-01 → 2026-09-30\"",
        "check checkbox \"Compare previous\""
      ],
      "ai": { "hint": "Pick the date range: choose a custom range for September and turn on the comparison with the previous period" }
    },
    {
      "id": "grouping-intro",
      "steps": ["click button \"Day\"", "click button \"Week\"", "click button \"Week\"", "click button \"Day\""],
      "ai": { "hint": "Switch how the data is grouped over time, between days and weeks" }
    },
    {
      "id": "pages-intro",
      "steps": [
        "click field \"Search Pages...\"",
        "fill field \"Search Pages...\" with \"tool\"",
        "press a key in field \"Search Pages...\"",
        "fill field \"Search Pages...\" with \"\"",
        "press a key in field \"Search Pages...\""
      ],
      "ai": { "hint": "Search the pages table for pages containing \"tool\", then clear the search" }
    },
    {
      "id": "queries-intro",
      "steps": [
        "click field \"Queries Search...\"",
        "fill field \"Queries Search...\" with \"csv\"",
        "press a key in field \"Queries Search...\"",
        "fill field \"Queries Search...\" with \"\"",
        "press a key in field \"Queries Search...\""
      ],
      "ai": { "hint": "Search the queries table for \"csv\", then clear the search" }
    },
    {
      "id": "top-queries",
      "steps": [
        "click button \"Queries Filters\"",
        "click button \"+ Add condition\"",
        "select \"LIKE\" in combobox",
        "click textbox \"Value\"",
        "fill textbox \"Value\" with \"csv\"",
        "click button \"Apply\"",
        "click button \"Queries Filters\"",
        "click button \"Clear\"",
        "click element \"div:nth-child(19) > .card > .flex.items-center > .btn.btn-ghost.btn-xs.btn-circle.pdf-hide.shrink-0\"",
        "click button \"✕\""
      ],
      "ai": { "hint": "Filter the queries table with a condition that the query contains \"csv\", then clear the filter" }
    },
    {
      "id": "countries-intro",
      "steps": [
        "click field \"Search Countries\"",
        "fill field \"Search Countries\" with \"united\"",
        "press a key in field \"Search Countries\"",
        "fill field \"Search Countries\" with \"\"",
        "click field \"Search Countries\"",
        "press a key in field \"Search Countries\""
      ],
      "ai": { "hint": "Search the countries table for \"united\", then clear the search" }
    }
  ]
}
```

**Verify:** `node -e "const f=require('./evals/narration/gsc-insight.json'); console.log(f.scenes.length)"` → `6`

---

## Prompt 19: evals/narration/notes-app.json

**Context:** A small generic fixture with page text and reference narrations (written by me), so that the `text` level and the overlap number can be tried without running `observe`.
**Target File:** `evals/narration/notes-app.json` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```json
{
  "name": "notes-app",
  "title": "Notes",
  "description": "A simple note-taking web app.",
  "scenes": [
    {
      "id": "create-note",
      "steps": [
        "click button \"New note\"",
        "fill textbox \"Title\" with \"Trip plan\"",
        "fill textbox \"Body\" with \"Book the train and the hotel\"",
        "click button \"Save\""
      ],
      "ai": { "hint": "Create a first note and save it" },
      "textBefore": "Notes\nNo notes yet",
      "textAfter": "Notes\nTrip plan\nBook the train and the hotel\nJust now",
      "reference": "We start by creating a note. We give it a title and a few words of text, save it, and it shows up in the list."
    },
    {
      "id": "pin-note",
      "steps": ["click button \"Pin\""],
      "ai": { "hint": "Pin the note so that it stays at the top", "context": "Pinned notes always stay above the others." },
      "textBefore": "Notes\nTrip plan\nBook the train and the hotel\nJust now",
      "textAfter": "Notes\nPinned\nTrip plan\nBook the train and the hotel\nJust now",
      "reference": "Next we pin the note. Pinned notes stay at the top of the list, so the important ones are always in reach."
    },
    {
      "id": "search-notes",
      "steps": ["click field \"Search notes\"", "fill field \"Search notes\" with \"trip\""],
      "ai": { "hint": "Use the search box to find a note" },
      "textBefore": "Notes\nPinned\nTrip plan\nShopping list\nIdeas",
      "textAfter": "Notes\nPinned\nTrip plan",
      "reference": "When the list grows, the search box helps. A few letters are enough to narrow it down to the notes that match."
    }
  ]
}
```

**Verify:** `node -e "const f=require('./evals/narration/notes-app.json'); console.log(f.scenes.length)"` → `3`

---

## Prompt 20: src/stages/eval-narration.ts

**Context:** The evaluation stage.
- `evalNarration(opts)`: one case per call. Source: `demo` (scenes from `loadDemoEvidence`; the demo's own narrations are the references; config from `loadConfig(root, demo)`) or `fixture` (a name in `evals/narration/` or a path; the fixture's title, description and context override the config's `ai` values). Levels default to `steps,hint,text`, runs to 2, writer role to `narration`. The writer client is `OpenAiChatClient(config.ai[role])`; the `facts` level also needs the vision client (`config.ai.vision`) and uses a file cache `.build/eval/facts-cache.json`. Progress lines go to `log`. The report is written to `.build/eval/narration-<name>-<timestamp>.md`.
- `listFixtures(root)`: names of the fixtures in `evals/narration/`.
**Target File:** `src/stages/eval-narration.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LEVELS, type FactsResult, type Level } from '../ai/brief';
import {
  EvalFixtureSchema,
  renderEvalReport,
  runEval,
  summarizeEval,
  type EvalRecord,
  type EvalFixture,
  type LevelSummary,
} from '../ai/eval';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { FactsCache } from '../ai/narration';
import { loadDemoEvidence, type EvalScene } from '../ai/scenes';
import { loadConfig } from '../config-loader';
import { readJson } from '../io';
import type { Config } from '../schemas/index';
import type { LlmRole } from './llm-check';

export interface EvalNarrationOptions {
  root?: string;
  config?: Config;
  demo?: string;
  fixture?: string;
  levels?: Level[];
  runs?: number;
  role?: LlmRole;
  client?: LlmClient;
  visionClient?: LlmClient;
  loadImage?: (path: string) => string;
  log?: (line: string) => void;
}

export interface EvalOutcome {
  name: string;
  records: EvalRecord[];
  summaries: LevelSummary[];
  reportFile: string;
}

export function listFixtures(root: string = process.cwd()): string[] {
  const dir = path.join(root, 'evals', 'narration');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort();
}

function fixturePath(nameOrPath: string, root: string): string {
  const file =
    nameOrPath.endsWith('.json') || nameOrPath.includes(path.sep)
      ? path.resolve(root, nameOrPath)
      : path.join(root, 'evals', 'narration', `${nameOrPath}.json`);
  if (!fs.existsSync(file)) throw new Error(`fixture not found: ${file}`);
  return file;
}

function fixtureScenes(fixture: EvalFixture): EvalScene[] {
  return fixture.scenes.map((s) => ({
    id: s.id,
    steps: s.steps,
    ai: s.ai ?? null,
    textBefore: s.textBefore ?? null,
    textAfter: s.textAfter ?? null,
    images: null,
    reference: s.reference ?? null,
  }));
}

function withFixtureContext(config: Config, fixture: EvalFixture): Config {
  return {
    ...config,
    ai: {
      ...config.ai,
      title: fixture.title ?? config.ai.title,
      description: fixture.description ?? config.ai.description,
      context: fixture.context ?? config.ai.context,
    },
  };
}

function fileFactsCache(file: string): FactsCache {
  const store: Record<string, FactsResult> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return {
    get: (key) => store[key],
    set: (key, value) => {
      store[key] = value;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(store, null, 2));
    },
  };
}

export async function evalNarration(opts: EvalNarrationOptions): Promise<EvalOutcome> {
  const root = opts.root ?? process.cwd();
  const levels = opts.levels ?? ['steps', 'hint', 'text'];
  const runs = opts.runs ?? 2;
  const role = opts.role ?? 'narration';
  for (const level of levels) {
    if (!LEVELS.includes(level)) throw new Error(`unknown level "${level}" (use ${LEVELS.join(', ')})`);
  }

  let name: string;
  let scenes: EvalScene[];
  let config = opts.config ?? loadConfig(root, opts.demo);
  if (opts.demo !== undefined) {
    name = opts.demo;
    scenes = loadDemoEvidence(opts.demo, root);
  } else {
    if (opts.fixture === undefined) throw new Error('give a fixture or a demo');
    const fixture = readJson(fixturePath(opts.fixture, root), EvalFixtureSchema);
    name = fixture.name;
    scenes = fixtureScenes(fixture);
    config = withFixtureContext(config, fixture);
  }

  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);
  const needsVision = levels.includes('facts');
  const visionClient = needsVision ? (opts.visionClient ?? new OpenAiChatClient(config.ai.vision)) : undefined;
  const evalDir = path.join(root, '.build', 'eval');

  const records = await runEval({
    client,
    visionClient,
    config,
    scenes,
    levels,
    runs,
    retries: settings.retries,
    loadImage: opts.loadImage,
    factsCache: needsVision ? fileFactsCache(path.join(evalDir, 'facts-cache.json')) : undefined,
    modelKey: `${config.ai.vision.baseURL}|${config.ai.vision.model}`,
    onProgress: opts.log,
  });

  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  fs.mkdirSync(evalDir, { recursive: true });
  const reportFile = path.join(evalDir, `narration-${name}-${stamp}.md`);
  fs.writeFileSync(
    reportFile,
    renderEvalReport(
      {
        name,
        writer: `${settings.baseURL} model ${settings.model}`,
        vision: needsVision ? `${config.ai.vision.baseURL} model ${config.ai.vision.model}` : null,
        runs,
        date: new Date().toISOString(),
      },
      records,
    ),
  );
  return { name, records, summaries: summarizeEval(records), reportFile };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 21: tests/eval-narration-stage.test.ts

**Context:** Tests for the stage with injected clients: the committed fixtures are valid; a fixture run writes a report; a demo run uses the scenes and references of a temporary demo; errors are clear.
**Target File:** `tests/eval-narration-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EvalFixtureSchema } from '../src/ai/eval';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, readJson, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { evalNarration, listFixtures } from '../src/stages/eval-narration';

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return {
      content: JSON.stringify({ narration: `In part ${this.requests.length} we use the table and watch it change.` }),
      completionTokens: 9,
    };
  }
}

const config = resolveConfig({});

function rootWithFixture(name: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-evalstage-'));
  const dir = path.join(root, 'evals', 'narration');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), 'evals', 'narration', `${name}.json`), path.join(dir, `${name}.json`));
  return root;
}

function rootWithDemo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-evalstage-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(
    path.join(specDir, 'demo-a.spec.ts'),
    [
      "import { test, expect } from '../../src/demo-fixture';",
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('one', 'My own narration.', { ai: 'Add an item' });",
      "  await page.getByRole('button', { name: 'Add' }).click();",
      '  await demo.end();',
      '});',
      '',
    ].join('\n'),
  );
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'observe', '00-one.txt'), 'Shop\nAdd');
  fs.writeFileSync(path.join(dir, 'observe', '01-end.txt'), 'Shop\nAdded to cart');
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
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'end', '01-end')],
    scenes: [{ id: 'one', order: 0, narration: 'My own narration.', caption: null, ai: { hint: 'Add an item' }, before: 0, after: 1 }],
  });
  return root;
}

describe('committed fixtures', () => {
  it('are valid and listed', () => {
    const names = listFixtures(process.cwd());
    expect(names).toEqual(expect.arrayContaining(['gsc-insight', 'notes-app']));
    for (const name of names) {
      const fixture = readJson(path.join(process.cwd(), 'evals', 'narration', `${name}.json`), EvalFixtureSchema);
      expect(fixture.scenes.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('evalNarration', () => {
  it('runs a fixture at several levels, writes a report and returns summaries', async () => {
    const root = rootWithFixture('notes-app');
    const client = new FnClient();
    const outcome = await evalNarration({
      root,
      config,
      fixture: 'notes-app',
      levels: ['steps', 'text'],
      runs: 2,
      client,
    });
    expect(outcome.name).toBe('notes-app');
    expect(outcome.records).toHaveLength(12);
    expect(outcome.summaries.map((s) => s.level)).toEqual(['steps', 'text']);
    expect(outcome.summaries[0].okRate).toBe(1);
    expect(fs.readFileSync(outcome.reportFile, 'utf8')).toContain('# Narration evaluation: notes-app');
    const textQuestion = client.requests[client.requests.length - 1].messages;
    expect(JSON.stringify(textQuestion)).toContain('Page text at the end of the scene');
    expect(JSON.stringify(client.requests[0].messages)).toContain('Product: Notes');
  });

  it('uses the scenes, steps, ai options and references of a real demo', async () => {
    const root = rootWithDemo();
    const outcome = await evalNarration({ root, config, demo: 'demo-a', levels: ['hint'], runs: 1, client: new FnClient() });
    expect(outcome.records).toHaveLength(1);
    expect(outcome.records[0].reference).toBe('My own narration.');
    expect(outcome.records[0].overlap).not.toBeNull();
    expect(fs.readFileSync(outcome.reportFile, 'utf8')).toContain('reference: My own narration.');
  });

  it('gives clear errors for an unknown level, a missing fixture and a missing observe run', async () => {
    const root = rootWithFixture('notes-app');
    await expect(
      evalNarration({ root, config, fixture: 'notes-app', levels: ['nope' as any], client: new FnClient() }),
    ).rejects.toThrow(/unknown level "nope"/);
    await expect(evalNarration({ root, config, fixture: 'missing', client: new FnClient() })).rejects.toThrow(
      /fixture not found/,
    );
    await expect(evalNarration({ root, config, demo: 'demo-a', client: new FnClient() })).rejects.toThrow(
      /pdg observe demo-a/,
    );
  });
});
```

**Verify:** `npx vitest run tests/eval-narration-stage.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 22: src/stages/brief.ts

**Context:** `briefDemo` prints, for the scenes of a demo (all, or one with `scene`), the exact messages that would be sent at a level (default `text`), with an estimate of text tokens and the number of images. Previous narrations are the existing narrations of the earlier scenes. For the level `facts` a placeholder stands in for the vision model's answer; images are shown as `<image attached>`. It never calls a model.
**Target File:** `src/stages/brief.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { assembleBrief, type Level } from '../ai/brief';
import { buildNarrationMessages, estimateTokens, formatMessages } from '../ai/prompt';
import { loadDemoEvidence } from '../ai/scenes';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export interface BriefOptions {
  root?: string;
  config?: Config;
  scene?: string;
  level?: Level;
}

export function briefDemo(demo: string, opts: BriefOptions = {}): string {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const level = opts.level ?? 'text';
  const scenes = loadDemoEvidence(demo, root);
  if (opts.scene !== undefined && !scenes.some((s) => s.id === opts.scene)) {
    throw new Error(`scene "${opts.scene}" not found (scenes: ${scenes.map((s) => s.id).join(', ')})`);
  }

  const sections: string[] = [];
  const previous: { id: string; narration: string }[] = [];
  scenes.forEach((scene, index) => {
    const selected = opts.scene === undefined || opts.scene === scene.id;
    if (selected) {
      const brief = assembleBrief(config, scene, index, scenes.length, previous);
      if (level === 'facts') {
        brief.facts = { facts: ['(the vision model would list what it sees here)'], change: '(and what changed)' };
      }
      const messages = buildNarrationMessages(brief, level, () => 'data:image/jpeg;base64,');
      const estimate = estimateTokens(messages);
      sections.push(
        [
          `===== scene ${scene.id} (level ${level}) =====`,
          formatMessages(messages),
          `----- about ${estimate.textTokens} text tokens, ${estimate.images} images -----`,
        ].join('\n'),
      );
    }
    if (scene.reference !== null) previous.push({ id: scene.id, narration: scene.reference });
  });
  return sections.join('\n\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 23: tests/brief-stage.test.ts

**Context:** Tests for `briefDemo` using the same temporary demo layout as the evaluation tests (two scenes; the first has a reference narration).
**Target File:** `tests/brief-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { briefDemo } from '../src/stages/brief';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-brief-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(
    path.join(specDir, 'demo-a.spec.ts'),
    [
      "import { test, expect } from '../../src/demo-fixture';",
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('one', 'We open the shop.', { ai: 'Show the shop' });",
      "  await page.getByRole('button', { name: 'Add' }).click();",
      "  await demo.scene('two', null, { ai: 'Add an item to the cart' });",
      "  await page.getByRole('button', { name: 'Pay' }).click();",
      '  await demo.end();',
      '});',
      '',
    ].join('\n'),
  );
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  const names = ['00-one', '01-two', '02-end'];
  names.forEach((name, i) => fs.writeFileSync(path.join(dir, 'observe', `${name}.txt`), `Shop\nstate ${i}`));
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
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', names[0]), state(1, 'two', names[1]), state(2, 'end', names[2])],
    scenes: [
      { id: 'one', order: 0, narration: 'We open the shop.', caption: null, ai: { hint: 'Show the shop' }, before: 0, after: 1 },
      { id: 'two', order: 1, narration: null, caption: null, ai: { hint: 'Add an item to the cart' }, before: 1, after: 2 },
    ],
  });
  return root;
}

describe('briefDemo', () => {
  it('prints the messages of every scene with the existing narration as previous narration', () => {
    const text = briefDemo('demo-a', { root: makeRoot(), config: resolveConfig({}), level: 'text' });
    expect(text).toContain('===== scene one (level text) =====');
    expect(text).toContain('===== scene two (level text) =====');
    expect(text).toContain('- one: We open the shop.');
    expect(text).toContain('Goal: Add an item to the cart');
    expect(text).toContain('1. click button "Pay"');
    expect(text).toMatch(/about \d+ text tokens, 0 images/);
  });

  it('prints only the requested scene and rejects an unknown one', () => {
    const root = makeRoot();
    const text = briefDemo('demo-a', { root, config: resolveConfig({}), scene: 'two', level: 'steps' });
    expect(text).not.toContain('scene one');
    expect(text).not.toContain('Goal:');
    expect(() => briefDemo('demo-a', { root, config: resolveConfig({}), scene: 'nope' })).toThrow(
      /scene "nope" not found \(scenes: one, two\)/,
    );
  });
});
```

**Verify:** `npx vitest run tests/brief-stage.test.ts` → `2 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 24: src/cli.ts

**Context:** Add `pdg eval narration` and `pdg brief`. Two edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatObserveSummary, observeStage } from './stages/observe';`
Instruction: add these four lines directly after it.
```ts
import { LEVELS, type Level } from './ai/brief';
import { formatEvalSummary } from './ai/eval';
import { briefDemo } from './stages/brief';
import { evalNarration, listFixtures } from './stages/eval-narration';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
const evalCommand = program.command('eval').description('measure how well the AI steps work');

evalCommand
  .command('narration')
  .description('generate narration for demo or fixture scenes at several evidence levels and report pass rates')
  .option('--demo <name>', 'use a real demo (needs pdg observe; its own narrations are the references)')
  .option('--fixture <name>', 'a fixture in evals/narration (default: all fixtures)')
  .option('--levels <list>', 'comma separated: steps, hint, text, facts, images', 'steps,hint,text')
  .option('--runs <n>', 'runs per level', '2')
  .option('--role <role>', 'model role that writes: narration, implementer or vision', 'narration')
  .action(
    async (options: { demo?: string; fixture?: string; levels: string; runs: string; role: string }) => {
      const levels = options.levels.split(',').map((l) => l.trim()) as Level[];
      for (const level of levels) {
        if (!LEVELS.includes(level)) throw new Error(`--levels: unknown level "${level}" (use ${LEVELS.join(', ')})`);
      }
      const runs = Number.parseInt(options.runs, 10);
      if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
      if (options.role !== 'narration' && options.role !== 'implementer' && options.role !== 'vision') {
        throw new Error('--role must be narration, implementer or vision');
      }
      const root = process.cwd();
      const sources = options.demo !== undefined ? [undefined] : options.fixture !== undefined ? [options.fixture] : listFixtures(root);
      if (sources.length === 0) throw new Error('no fixtures found in evals/narration');
      for (const fixture of sources) {
        const outcome = await evalNarration({
          root,
          demo: options.demo,
          fixture,
          levels,
          runs,
          role: options.role,
          log: (line) => console.error(`  ${line}`),
        });
        console.log(`\n${outcome.name}`);
        console.log(formatEvalSummary(outcome.summaries));
        console.log(`report: ${outcome.reportFile}`);
      }
    },
  );

program
  .command('brief <demo>')
  .description('print the exact messages the narration model would get for each scene (no model call; needs pdg observe)')
  .option('--scene <id>', 'only this scene')
  .option('--level <level>', 'steps, hint, text, facts or images', 'text')
  .action((demo: string, options: { scene?: string; level: string }) => {
    if (!LEVELS.includes(options.level as Level)) {
      throw new Error(`--level: unknown level "${options.level}" (use ${LEVELS.join(', ')})`);
    }
    console.log(briefDemo(demo, { scene: options.scene, level: options.level as Level }));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js --help
node bin/pdg.js eval narration --help
```
Expected: `tsc` no output; the help lists `eval` and `brief`; the `eval narration` help lists its five options.

---

## Prompt 25: docs/ai.md

**Context:** Add the new commands to the AI documentation. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the last paragraph of the file (the one that starts `A model that thinks before answering needs`)
Instruction: add this block directly after it (leave a blank line between).
````markdown
## Seeing what the model is told

```
node bin/pdg.js brief <demo> [--scene <id>] [--level steps|hint|text|facts|images]
```

Prints the exact messages for each scene (system rules, two generic examples, the scene information) and an estimate of the tokens. No model is called. Needs `pdg observe <demo>` first.

Levels of evidence: `steps` (title, description, previous narration, the steps), `hint` (plus background and the scene's `ai` hint, notes, instructions), `text` (plus the page text at the end of the scene and the lines that were added or removed), `facts` (plus facts from the vision model's look at the before and after screenshots), `images` (plus both screenshots attached to the writer's message).

## Measuring quality

```
node bin/pdg.js eval narration --demo gsc-demo --levels steps,hint,text --runs 3
node bin/pdg.js eval narration --fixture notes-app
node bin/pdg.js eval narration --demo gsc-demo --levels facts,images --role vision   # needs a vision-capable model
```

For every scene, run and level the model writes a narration; the tool checks it mechanically and prints one row per level:

| Column | Meaning |
|---|---|
| ok | a valid narration was produced within the retries |
| first-try | valid on the first attempt |
| soft | valid, but with a soft warning (not about the scene, invented number, repeats the previous narration) |
| overlap | word overlap with your own narration of the scene (0 to 1; a rough indicator only) |
| verdict | GOOD (ok 95% and first-try 60%), USABLE (ok 80%), INADEQUATE |

The report `.build/eval/narration-<name>-<time>.md` lists every generated narration next to yours. The numbers say whether the output is usable; your reading decides whether it is good.

Hard rules (the model is asked again): length limits, one paragraph, plain text, no emoji, no quotation marks around it, no placeholders, no selectors or code talk. Settings: `ai.style`, `ai.minChars`, `ai.maxChars`, `ai.brief.*`.
````

**Verify:** none.

---

## Review gate AI-3 (human)

1. `npm run check`: all tests pass. If AI-1-fixes-1 and AI-2 are applied, the totals are 66 test files and 384 tests (333 + 6 + 4 + 3 + 9 + 6 + 7 + 10 + 4 + 2 = 51 new).
2. Look at the prompts: `node bin/pdg.js brief gsc-demo --scene dates-intro --level text` (needs `pdg observe gsc-demo`; if you have not run observe yet, run it first). Read the messages as if you were the model: is anything misleading or missing? Paste the output of one scene.
3. Run the evaluation on the generic fixture first (fast, no observe needed):
```
node bin/pdg.js eval narration --fixture notes-app --levels steps,hint,text --runs 3
```
   and then on your demo:
```
node bin/pdg.js eval narration --demo gsc-demo --levels steps,hint,text --runs 3
```
   Paste both summary tables and open the report of the GSC run: put 3 or 4 of the generated narrations next to your own and tell me what is wrong with them (too generic, reads selectors, invents things, too long, wrong tone, ...). That is the most useful input I can get.
4. When the vision model is ready: `node bin/pdg.js eval narration --demo gsc-demo --levels hint,text,facts --runs 2` (facts use `ai.vision`), and `--levels images --role vision` if the omni model should also write. The facts are cached in `.build/eval/facts-cache.json`, so repeated runs are cheap.
5. Send me the AI-2 gate results with it (observe summary, a screenshot and a page-text sample, the vision `llm-check`).

If anything fails, send me the failing prompt number and the full output. After this gate I will tune the prompt from your findings and then write AI-4 (`pdg narrate`, which writes the narrations into the spec), and decide with you whether the scene-proposal step (A4) is worth building.
