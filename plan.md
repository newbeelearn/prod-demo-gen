# prd-demo-gen — AI-4 Implementation Plan (prompts and styles in the config, page text polish, `pdg narrate`)

**Apply AI-3 and AI-3-fixes-1 first.**

**Design (from your answers):** nothing about prompts lives only in the tool's code any more, and there are no extra files or evaluation structures. Everything you tune is a setting, in `pdg.config.ts` or `demos/<name>/demo.config.ts`, and every default is visible with `pdg config-docs --template`.

## Part A — prompts and styles are settings (no code change to experiment)

- `ai.prompt.system`: the system prompt, one line per array element. Placeholders: `{{style}}`, `{{minChars}}`, `{{maxChars}}`, `{{examplesNote}}`.
- `ai.prompt.user`: the scene message, one line per element. Placeholders: `{{product}}`, `{{background}}`, `{{previous}}`, `{{scene}}`, `{{goal}}`, `{{notes}}`, `{{instructions}}`, `{{steps}}`, `{{pageText}}`, `{{changes}}`, `{{facts}}`, `{{imagesNote}}`, `{{sceneId}}`, `{{position}}`. Which blocks are filled depends on the evidence level (`steps`, `hint`, `text`, `facts`, `images`); an empty block disappears. You can reorder, rewrite or remove blocks.
- `ai.prompt.examples`: **empty by default** (small models get confused by examples). If you add some, each is `{ user: 'the message', narration: 'the answer' }`, written by you, and they are sent as chat turns. An unknown placeholder is an error that lists the valid ones.
- `ai.prompt.factsSystem` and `ai.prompt.facts`: the same for the vision model's question.
- **Styles:** `ai.styles` is a name-to-text map. It ships with `concise`, `caption`, `explainer` and `tutorial`; your own names are added to those. `ai.style` selects one by name (or is the style text itself). A style may also be `{ text, minChars, maxChars }` to carry its own length limits. A style name that does not exist is reported as a warning.
- `ai.level`: the evidence level `pdg narrate` uses (default `text`).
- The tuning loop is: edit the config, look at `pdg brief <demo>` (the exact messages), try `pdg narrate <demo> --samples 3` (several alternatives per scene, writes nothing), then run `pdg narrate <demo>`.
- Soft check change: the old fixed word list is gone. If you configure examples, the words of their `Product:` lines are used to flag a narration that mentions another product's topic.

## Part B — page text polish (from your `01-grouping-intro.txt`)

- Text fragments that touch each other (`3` and `%`, `-19.1` and `% vs previous`, `+` `38.5`) were split with ` | `. They are now joined (`3%`, `-19.1% vs previous`).
- Text that is covered by something else (the cards behind the open date menu) is dropped, using the element at the text's position.
- The menu entries (`All Time`, `Last 7 Days`, ...) in your file are correct: the date menu really was open at that boundary (the "Compare previous" checkbox sits inside it).

## Part C — `pdg narrate <demo>`

- A scene is filled in when it has an `ai` option and its narration is missing, `null` or starts with `TODO`. `--regenerate a,b` also (re)writes the named scenes. Scenes without `ai` are never touched.
- If `observe.json` is missing or the spec changed since it was made (it now stores a hash of the spec), `narrate` runs the observation itself first.
- Scenes are processed in order; each one sees the previous narrations (existing or just generated).
- Only the narration argument of the marker is replaced (or inserted after the id); caption, `tts`, `padMs`, the `ai` option and every other statement stay byte-identical. `--dry-run` prints and writes nothing. `--samples n` prints n alternatives per scene and never writes. Review with `git diff`.
- A scene that still fails the hard rules after the retries is left unchanged and reported.
- Every generation is appended to `.build/<demo>/ai-history.jsonl` (scene, level, model, a short hash of the exact messages, text, attempts, soft warnings, whether it was written), so that two runs can be compared.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the browser script in `src/runtime/observe-text.ts` a plain string.
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4, Chromium installed for Playwright.

Prompts must be run in order. Between Prompt 2 and Prompt 4 the tests `tests/config-docs.test.ts` and `tests/docs-drift.test.ts` are expected to fail (new settings without documentation), and between Prompt 9 and Prompt 14 some AI tests are expected to fail while the replaced files are updated one by one. Run the whole suite only at the end of Part A (after Prompt 14).

---

## Prompt 1: src/schemas/prompt-defaults.ts

**Context:** The default texts of the prompts and the default styles. They are the values of the settings, so they can be copied into a config and edited.
**Target File:** `src/schemas/prompt-defaults.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export const DEFAULT_SYSTEM_PROMPT: string[] = [
  'You write the spoken narration for a product demo video, one scene at a time.',
  'Rules:',
  '- Style: {{style}}',
  '- Between {{minChars}} and {{maxChars}} characters.',
  '- Plain text in one paragraph: no markdown, no lists, no emoji, no quotation marks around the text.',
  '- Say what the viewer sees and why it matters. Do not read button labels out one by one and never mention selectors, code or element names.',
  '- Use only what the scene information shows. Do not invent features, numbers or results.',
  '- Continue naturally from the previous narration; do not repeat it and do not greet again unless this is the first scene.',
  '{{examplesNote}}',
  'Answer with a JSON object: {"narration": "<text>"}',
];

export const DEFAULT_USER_PROMPT: string[] = [
  '{{product}}',
  '{{background}}',
  '',
  '{{previous}}',
  '',
  '{{scene}}',
  '{{goal}}',
  '{{notes}}',
  '{{instructions}}',
  '',
  '{{steps}}',
  '',
  '{{pageText}}',
  '',
  '{{changes}}',
  '',
  '{{facts}}',
  '',
  '{{imagesNote}}',
  '',
  'Write the narration for scene "{{sceneId}}".',
];

export const DEFAULT_FACTS_SYSTEM: string[] = [
  'Answer questions about the provided images. Base every answer only on what can be seen. Answer with JSON only.',
];

export const DEFAULT_FACTS_PROMPT: string[] = [
  'The first image shows an application before a scene and the second image shows it after the scene.{{goal}}',
  'Reply with a JSON object with "facts": up to 6 short statements about visible labels, values and controls that matter for this scene, and "change": one sentence describing what changed between the two images.',
];

export const DEFAULT_STYLES: Record<string, string> = {
  concise: 'Friendly and concise, in the present tense, one or two short sentences.',
  caption: 'One short sentence of at most 12 words, in the present tense. Name what the viewer sees, not the clicks.',
  explainer: 'Friendly and clear, in the present tense. Explain in two sentences what the viewer sees and why it is useful.',
  tutorial: 'Calm and instructive, speaking to the viewer as "you". Say what to do in this scene and what to expect as a result, in two short sentences.',
};
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/schemas/config.ts

**Context:** The new settings. Three edits. `styles` merges the shipped styles with yours (`prefault({})` runs the merge also for the default). `style` now defaults to the name `concise`.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: the line `import { z } from 'zod';`
Instruction: add this line directly after it.
```ts
import {
  DEFAULT_FACTS_PROMPT,
  DEFAULT_FACTS_SYSTEM,
  DEFAULT_STYLES,
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_USER_PROMPT,
} from './prompt-defaults';
```

**Change 2:**
Identifier: the line `const AiSchema = z.object({`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
const StyleSchema = z.union([
  z.string().min(1),
  z.object({
    text: z.string().min(1),
    minChars: z.number().int().positive().optional(),
    maxChars: z.number().int().positive().optional(),
  }),
]);

const PromptSchema = z.object({
  system: z.array(z.string()).default(DEFAULT_SYSTEM_PROMPT),
  user: z.array(z.string()).default(DEFAULT_USER_PROMPT),
  examples: z.array(z.object({ user: z.string().min(1), narration: z.string().min(1) })).default([]),
  factsSystem: z.array(z.string()).default(DEFAULT_FACTS_SYSTEM),
  facts: z.array(z.string()).default(DEFAULT_FACTS_PROMPT),
});
```

**Change 3:**
Identifier: inside `AiSchema`, the line `  style: z.string().min(1).default('Friendly and concise, in the present tense, one or two short sentences.'),`
Instruction: replace that line with these lines.
```ts
  style: z.string().min(1).default('concise'),
  styles: z
    .record(z.string(), StyleSchema)
    .transform((user) => ({ ...DEFAULT_STYLES, ...user }))
    .prefault({}),
  level: z.enum(['steps', 'hint', 'text', 'facts', 'images']).default('text'),
  prompt: PromptSchema.prefault({}),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0. `node -e "require('tsx/cjs'); const {resolveConfig}=require('./src/schemas/index'); const a=resolveConfig({}).ai; console.log(a.style, Object.keys(a.styles).join(','), a.prompt.system.length, a.prompt.examples.length)"` → `concise concise,caption,explainer,tutorial 10 0`

---

## Prompt 3: src/config-docs.ts

**Context:** The settings documentation now also handles arrays (written one element per line in the template) and the new settings. The reference table shows arrays as `[]` or `(N lines; see config-docs --template)`. This replaces the whole file; everything that was there is kept.
**Target File:** `src/config-docs.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { resolveConfig } from './schemas/index';

export const CONFIG_DOCS: Record<string, string> = {
  'tts.baseURL': 'OpenAI-compatible TTS server; requests go to {baseURL}/audio/speech',
  'tts.model': 'model name sent to the TTS server',
  'tts.voice': 'voice name',
  'tts.format': 'audio format requested from the server (only wav is supported)',
  'tts.speed': 'speaking speed multiplier',
  'tts.extra': 'extra fields merged into every TTS request body',
  'tts.apiKey': 'sent as a Bearer token if your TTS server needs one',
  padMs: 'pause after the narration of a scene ends, in ms (per scene: { padMs })',
  slowMo: 'delay before each browser action while recording, in ms (collecting always runs at full speed)',
  trace: 'Playwright trace in record mode; keep false, a trace makes the video show gray margins',
  'video.width': 'video width and browser viewport width, in px',
  'video.height': 'video height and browser viewport height, in px',
  'video.fps': 'frames per second of the recording and of the final video',
  syncOffsetMs: 'how far the video lags the timeline, in ms; measure it with "pdg calibrate"',
  'captions.fontName': 'font of the burned-in captions',
  'captions.fontSize': 'caption font size in px at the video size',
  'captions.primaryColour': 'caption text colour, ASS format &HAABBGGRR',
  'captions.outlineColour': 'caption outline colour, ASS format &HAABBGGRR',
  'captions.borderStyle': '1 = outline with shadow, 3 = opaque box behind the text',
  'captions.marginV': 'distance of the captions from the bottom edge, in px',
  'captions.maxCharsPerLine': 'caption line width in characters',
  'captions.maxLines': 'maximum caption lines per cue',
  'captions.minCueMs': 'caption cues shorter than this are merged with a neighbour, in ms',
  'audio.loudnessLUFS': 'target loudness of every narration clip',
  'audio.trimSilence': 'trim silence at the start and end of every narration clip',
  'lint.msPerChar': 'estimated speaking time per character, used by lint',
  'lint.maxNarrationMs': 'lint warns when the estimated narration of a scene is longer than this, in ms',
  'lint.maxTailMs': 'lint warns when actions continue this long after the narration ended, in ms',
  'lint.maxSilentSceneMs': 'lint warns about silent scenes longer than this, in ms',
  pronunciations: "words to respell before speaking, for example { GSC: 'G S C' }",
};

const LLM_DOCS: Record<string, string> = {
  baseURL: 'OpenAI-compatible chat server; requests go to {baseURL}/chat/completions',
  model: 'model name sent to the server',
  apiKey: 'sent as a Bearer token if the server needs one',
  temperature: 'sampling temperature; lower is more predictable',
  maxTokens: 'maximum tokens in one answer (raise it for models that think before answering)',
  timeoutMs: 'time limit for one request, in ms',
  retries: 'how often the model is asked again when its answer is invalid',
  jsonMode: 'how JSON answers are requested: json_schema, json_object or none (falls back automatically)',
  extra: 'extra fields merged into every request body, for example { chat_template_kwargs: { enable_thinking: false } }',
};

const ROLE_NOTES: Record<string, string> = {
  narration: 'narration model',
  implementer: 'implementer model (reserved for the scene-proposal step)',
  vision: 'vision model (reads screenshots of the application)',
};

for (const role of ['narration', 'implementer', 'vision']) {
  for (const [key, doc] of Object.entries(LLM_DOCS)) {
    CONFIG_DOCS[`ai.${role}.${key}`] = `${ROLE_NOTES[role]}: ${doc}`;
  }
}

Object.assign(CONFIG_DOCS, {
  'ai.title': 'product or demo title, given to the model as context',
  'ai.description': 'one or two sentences about the product, given to the model as context',
  'ai.context': 'facts about the product that the narration may use (longer than the description)',
  'ai.style': 'name of a style in ai.styles, or the style text itself',
  'ai.styles.concise': 'style: friendly, one or two short sentences (add your own names under ai.styles, select one with ai.style)',
  'ai.styles.caption': 'style: one short caption-like sentence',
  'ai.styles.explainer': 'style: two sentences that also say why the scene is useful',
  'ai.styles.tutorial': 'style: instructive, speaking to the viewer as "you"',
  'ai.level': 'evidence level used by pdg narrate: steps, hint, text, facts or images',
  'ai.minChars': 'shortest accepted narration, in characters (a style can carry its own)',
  'ai.maxChars': 'longest accepted narration, in characters (a style can carry its own)',
  'ai.observe.imageWidth': 'width of the screenshots stored by "pdg observe", in px (smaller images cost fewer tokens)',
  'ai.observe.imageQuality': 'JPEG quality of those screenshots, 1 to 100',
  'ai.brief.maxTextChars': 'most characters of page text given to the model per scene',
  'ai.brief.maxChangeLines': 'most added page-text lines listed per scene (removed lines: a third of it)',
  'ai.brief.previousScenes': 'how many earlier narrations the model sees for continuity',
  'ai.prompt.system': 'system prompt, one line per element; placeholders: {{style}} {{minChars}} {{maxChars}} {{examplesNote}}',
  'ai.prompt.user': 'scene message, one line per element; placeholders: {{product}} {{background}} {{previous}} {{scene}} {{goal}} {{notes}} {{instructions}} {{steps}} {{pageText}} {{changes}} {{facts}} {{imagesNote}} {{sceneId}} {{position}} (empty ones disappear)',
  'ai.prompt.examples': 'optional example exchanges, each { user: "the scene message", narration: "the answer" }; none by default because small models are easily confused by examples',
  'ai.prompt.factsSystem': 'system prompt of the vision model that looks at the screenshots (level facts)',
  'ai.prompt.facts': 'question to the vision model, one line per element; placeholder: {{goal}}',
});

class Raw {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

export const EXTRA_SETTINGS: { path: string; example: string; value: string }[] = [
  { path: 'tts.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.narration.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.implementer.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.vision.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  {
    path: 'ai.context',
    example: "'Facts about the product that the narration may use.'",
    value: 'Facts about the product that the narration may use.',
  },
  { path: 'ai.title', example: "'My product'", value: 'My product' },
  {
    path: 'ai.description',
    example: "'One or two sentences about the product.'",
    value: 'One or two sentences about the product.',
  },
];

type Tree = { [key: string]: unknown };

function isPlainObject(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Raw);
}

function docTree(): Tree {
  const tree = JSON.parse(JSON.stringify(resolveConfig({}))) as Tree;
  for (const extra of EXTRA_SETTINGS) {
    const parts = extra.path.split('.');
    let node = tree;
    for (const part of parts.slice(0, -1)) node = node[part] as Tree;
    node[parts[parts.length - 1]] = new Raw(extra.example);
  }
  return tree;
}

function literal(value: unknown): string {
  if (value instanceof Raw) return value.text;
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (isPlainObject(value)) return '{}';
  return String(value);
}

function docFor(path: string): string {
  const doc = CONFIG_DOCS[path];
  if (doc === undefined) throw new Error(`config-docs: no description for setting "${path}"`);
  return doc;
}

function leaves(tree: Tree, prefix: string = ''): { path: string; value: unknown }[] {
  const out: { path: string; value: unknown }[] = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) out.push(...leaves(value, path));
    else out.push({ path, value });
  }
  return out;
}

export function configLeafPaths(): string[] {
  return leaves(docTree()).map((l) => l.path);
}

function renderBlock(tree: Tree, prefix: string, depth: number, lines: string[]): void {
  const indent = '  '.repeat(depth);
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) {
      lines.push(`${indent}${key}: {`);
      renderBlock(value, path, depth + 1, lines);
      lines.push(`${indent}},`);
    } else if (Array.isArray(value) && value.length > 0) {
      lines.push(`${indent}${key}: [  // ${docFor(path)}`);
      for (const element of value) lines.push(`${indent}  ${literal(element)},`);
      lines.push(`${indent}],`);
    } else if (Array.isArray(value)) {
      lines.push(`${indent}${key}: [],  // ${docFor(path)}`);
    } else {
      lines.push(`${indent}${key}: ${literal(value)},  // ${docFor(path)}`);
    }
    if (depth === 0) lines.push('');
  }
}

export type TemplateKind = 'demo' | 'global';

export function renderConfigTemplate(kind: TemplateKind = 'demo'): string {
  const lines: string[] = [];
  renderBlock(docTree(), '', 0, lines);
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const importPath = kind === 'demo' ? '../../src/schemas/index' : './src/schemas/index';
  const scope =
    kind === 'demo'
      ? 'Settings for this demo only; anything omitted comes from pdg.config.ts.'
      : 'Settings for all demos; a demo can override them in demos/<name>/demo.config.ts.';
  return [
    `import { defineConfig } from '${importPath}';`,
    '',
    `// ${scope}`,
    '// Uncomment what you need. The values shown are the defaults.',
    '// Full reference: docs/config-reference.md',
    'export default defineConfig({',
    ...lines.map((l) => (l === '' ? '' : `  // ${l}`)),
    '});',
    '',
  ].join('\n');
}

function defaultCell(value: unknown): string {
  if (value instanceof Raw) return '(none)';
  if (Array.isArray(value)) return value.length === 0 ? '`[]`' : `(${value.length} lines; see config-docs --template)`;
  return `\`${literal(value)}\``;
}

export function renderConfigReference(): string {
  const rows = leaves(docTree()).map((l) => `| \`${l.path}\` | ${defaultCell(l.value)} | ${docFor(l.path)} |`);
  return [
    '# Configuration reference',
    '',
    'Generated by `node bin/pdg.js config-docs`; do not edit by hand.',
    'Set values in `pdg.config.ts` (all demos) or `demos/<name>/demo.config.ts` (one demo; objects are merged, other values replace).',
    'A commented template with every setting: `node bin/pdg.js config-docs --template`.',
    '',
    '| Setting | Default | Description |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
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

**Verify:** `npx vitest run tests/config-docs.test.ts tests/docs-drift.test.ts` → `6 passed`; `grep -c "ai.prompt" docs/config-reference.md` prints `5`.

---

## Prompt 5: src/ai/template.ts

**Context:** The placeholder engine. `renderTemplate(lines, vars, label)` joins the lines, replaces `{{name}}` (an unknown name is an error that lists the valid ones), drops a line that consists only of a placeholder that rendered empty, removes trailing spaces, collapses three or more line breaks into two, and trims.
**Target File:** `src/ai/template.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
export function renderTemplate(lines: string[], vars: Record<string, string>, label: string): string {
  const replace = (line: string): string =>
    line.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
      if (!(name in vars)) {
        const valid = Object.keys(vars)
          .map((key) => `{{${key}}}`)
          .join(' ');
        throw new Error(`${label}: unknown placeholder {{${name}}} (use: ${valid})`);
      }
      return vars[name];
    });

  const out: string[] = [];
  for (const line of lines) {
    const onlyPlaceholder = /^\s*\{\{\w+\}\}\s*$/.test(line);
    const rendered = replace(line);
    if (onlyPlaceholder && rendered.trim() === '') continue;
    out.push(rendered);
  }
  return out
    .join('\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/ai-template.test.ts

**Context:** Tests for the placeholder engine.
**Target File:** `tests/ai-template.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { renderTemplate } from '../src/ai/template';

describe('renderTemplate', () => {
  it('replaces placeholders in every line', () => {
    expect(renderTemplate(['Style: {{style}}', 'From {{min}} to {{max}}.'], { style: 'calm', min: '30', max: '220' }, 'x')).toBe(
      'Style: calm\nFrom 30 to 220.',
    );
  });

  it('rejects an unknown placeholder and lists the valid ones', () => {
    expect(() => renderTemplate(['{{nope}}'], { a: '1', b: '2' }, 'ai.prompt.user')).toThrow(
      /ai\.prompt\.user: unknown placeholder \{\{nope\}\} \(use: \{\{a\}\} \{\{b\}\}\)/,
    );
  });

  it('drops lines that only hold an empty placeholder and collapses blank lines', () => {
    expect(renderTemplate(['{{a}}', '{{b}}', '', '{{c}}', '', '', '', 'end'], { a: '', b: 'B', c: 'C' }, 'x')).toBe(
      'B\n\nC\n\nend',
    );
  });

  it('removes trailing spaces, keeps text inside a line and does not scan inserted values', () => {
    expect(renderTemplate(['x   ', 'a {{v}} b'], { v: '{{v}}' }, 'x')).toBe('x\na {{v}} b');
  });
});
```

**Verify:** `npx vitest run tests/ai-template.test.ts` → `4 passed`.

---

## Prompt 7: src/ai/brief.ts

**Context:** The brief now carries the prompt settings (`prompt`, optional so that hand-made briefs keep working) and uses `resolveStyle`: the style named by `ai.style` is looked up in `ai.styles` (a string, or `{ text, minChars, maxChars }`); an unknown name is used as the style text itself; limits default to `ai.minChars` and `ai.maxChars`. `styleWarning` warns when `ai.style` is a single word that is not a known style (probably a typo). `configWarnings` collects the product and style warnings.
**Target File:** `src/ai/brief.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import type { AiScene, Config } from '../schemas/index';
import { diffText, trimText, type TextChange } from './evidence';

export type Level = 'steps' | 'hint' | 'text' | 'facts' | 'images';
export const LEVELS: Level[] = ['steps', 'hint', 'text', 'facts', 'images'];

export type Position = 'only' | 'first' | 'middle' | 'last';

export type PromptSettings = Config['ai']['prompt'];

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
  prompt?: PromptSettings;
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

export function resolveStyle(config: Config): { text: string; minChars: number; maxChars: number } {
  const entry: string | { text: string; minChars?: number; maxChars?: number } | undefined =
    config.ai.styles[config.ai.style];
  if (entry === undefined) {
    return { text: config.ai.style, minChars: config.ai.minChars, maxChars: config.ai.maxChars };
  }
  if (typeof entry === 'string') {
    return { text: entry, minChars: config.ai.minChars, maxChars: config.ai.maxChars };
  }
  return {
    text: entry.text,
    minChars: entry.minChars ?? config.ai.minChars,
    maxChars: entry.maxChars ?? config.ai.maxChars,
  };
}

export function styleWarning(config: Config): string | null {
  if (config.ai.styles[config.ai.style] !== undefined || /\s/.test(config.ai.style)) return null;
  return `ai.style "${config.ai.style}" is not a known style (known: ${Object.keys(config.ai.styles).join(', ')}); it is used as the style text itself`;
}

export function productWarning(config: Config): string | null {
  if (config.ai.title || config.ai.description) return null;
  return 'ai.title and ai.description are not set: the model does not know what the product is. Set them in pdg.config.ts or demos/<name>/demo.config.ts (ai: { title, description }).';
}

export function configWarnings(config: Config): string[] {
  return [productWarning(config), styleWarning(config)].filter((w): w is string => w !== null);
}

export function assembleBrief(
  config: Config,
  scene: SceneEvidence,
  index: number,
  total: number,
  previous: { id: string; narration: string }[],
): Brief {
  const settings = config.ai.brief;
  const style = resolveStyle(config);
  return {
    sceneId: scene.id,
    position: positionOf(index, total),
    title: config.ai.title,
    description: config.ai.description,
    context: config.ai.context,
    style: style.text,
    minChars: style.minChars,
    maxChars: style.maxChars,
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
    prompt: config.ai.prompt,
  };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0 (it may report errors in `src/ai/prompt.ts` and `src/ai/checks.ts` that the next prompts replace; errors elsewhere are not expected).

---

## Prompt 8: tests/ai-style.test.ts

**Context:** Tests for `resolveStyle`, the merging of styles and `styleWarning`.
**Target File:** `tests/ai-style.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { resolveStyle, styleWarning } from '../src/ai/brief';
import { DEFAULT_STYLES } from '../src/schemas/prompt-defaults';
import { resolveConfig } from '../src/schemas/index';

describe('resolveStyle', () => {
  it('uses the shipped concise style and the global limits by default', () => {
    expect(resolveStyle(resolveConfig({}))).toEqual({ text: DEFAULT_STYLES.concise, minChars: 30, maxChars: 220 });
  });

  it('lets a style carry its own limits', () => {
    const config = resolveConfig({
      ai: { style: 'quick', styles: { quick: { text: 'Short.', maxChars: 90 } } },
    });
    expect(resolveStyle(config)).toEqual({ text: 'Short.', minChars: 30, maxChars: 90 });
  });

  it('uses the setting as the style text when it is not a name', () => {
    const config = resolveConfig({ ai: { style: 'Calm and clear, two sentences.' } });
    expect(resolveStyle(config).text).toBe('Calm and clear, two sentences.');
  });

  it('adds your styles to the shipped ones instead of replacing them', () => {
    const config = resolveConfig({ ai: { styles: { mine: 'My own style.' } } });
    expect(Object.keys(config.ai.styles)).toEqual(['concise', 'caption', 'explainer', 'tutorial', 'mine']);
    expect(resolveConfig({ ai: { style: 'caption' } }).ai.styles.caption).toBe(DEFAULT_STYLES.caption);
  });
});

describe('styleWarning', () => {
  it('warns about an unknown single-word style only', () => {
    expect(styleWarning(resolveConfig({ ai: { style: 'captoin' } }))).toContain('"captoin" is not a known style');
    expect(styleWarning(resolveConfig({ ai: { style: 'caption' } }))).toBeNull();
    expect(styleWarning(resolveConfig({ ai: { style: 'Calm and clear.' } }))).toBeNull();
  });
});
```

**Verify:** `npx vitest run tests/ai-style.test.ts` → `5 passed`.

---

## Prompt 9: src/ai/prompt.ts

**Context:** The messages are built from the settings. `systemPrompt` and `userText` render the templates `ai.prompt.system` and `ai.prompt.user` with the variables of the brief; the `examplesNote` placeholder is a sentence only when examples are configured. `buildNarrationMessages` returns the system message, one user and one assistant turn per configured example (none by default), and the real message (a list of parts with both screenshots at level `images`). The prompt settings come from `brief.prompt` (the defaults when absent). `DEFAULT_PROMPT` is exported. `formatMessages` and `estimateTokens` are unchanged.
**Target File:** `src/ai/prompt.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { resolveConfig } from '../schemas/index';
import { imageDataUrl } from '../stages/llm-check';
import type { Brief, Level, Position, PromptSettings } from './brief';
import type { ChatMessage, ContentPart } from './llm';
import { renderTemplate } from './template';

export const DEFAULT_PROMPT: PromptSettings = resolveConfig({}).ai.prompt;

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

function positionSentence(position: Position): string {
  if (position === 'only') return 'This is the only scene of the demo.';
  if (position === 'first') return 'This is the first scene of the demo.';
  if (position === 'last') return 'This is the last scene of the demo.';
  return '';
}

export function systemPrompt(b: Brief, prompt: PromptSettings = b.prompt ?? DEFAULT_PROMPT): string {
  return renderTemplate(
    prompt.system,
    {
      style: b.style,
      minChars: String(b.minChars),
      maxChars: String(b.maxChars),
      examplesNote:
        prompt.examples.length > 0
          ? 'The examples below are about a different product. Never reuse their topic, product name or wording.'
          : '',
    },
    'ai.prompt.system',
  );
}

export function userVars(b: Brief, level: Level): Record<string, string> {
  const inc = includesFor(level);
  const product = [
    ...(b.title ? [`Product: ${b.title}`] : []),
    ...(b.description ? [`About: ${b.description}`] : []),
  ];
  if (product.length === 0) product.push('Product: not specified; write only about what the scene information shows.');

  const change = b.change;
  const changes =
    inc.text && change !== null && (change.added.length > 0 || change.removed.length > 0)
      ? [
          'What changed on the page during the scene:',
          ...(change.added.length > 0 ? ['Added:', ...change.added.map((l) => `+ ${l}`)] : []),
          ...(change.removed.length > 0 ? ['Removed:', ...change.removed.map((l) => `- ${l}`)] : []),
          ...(change.truncated ? ['(more changes not shown)'] : []),
        ].join('\n')
      : '';
  const sentence = positionSentence(b.position);

  return {
    product: product.join('\n'),
    background: inc.context && b.context ? `Background: ${b.context}` : '',
    previous:
      b.previous.length > 0
        ? ['Previous narration:', ...b.previous.map((p) => `- ${p.id}: ${p.narration}`)].join('\n')
        : '',
    scene: `Scene "${b.sceneId}".${sentence === '' ? '' : ' ' + sentence}`,
    goal: inc.hint && b.ai?.hint ? `Goal: ${b.ai.hint}` : '',
    notes: inc.hint && b.ai?.context ? `Notes: ${b.ai.context}` : '',
    instructions: inc.hint && b.ai?.instructions ? `Extra instructions: ${b.ai.instructions}` : '',
    steps: [
      'What the person does in this scene:',
      ...(b.steps.length === 0 ? ['(no steps)'] : b.steps.map((step, i) => `${i + 1}. ${step}`)),
    ].join('\n'),
    pageText: inc.text && b.textAfter !== null ? `Page text at the end of the scene:\n${b.textAfter}` : '',
    changes,
    facts:
      inc.facts && b.facts !== null
        ? ['Seen on the screenshots:', ...b.facts.facts.map((f) => `- ${f}`), `Change: ${b.facts.change}`].join('\n')
        : '',
    imagesNote:
      inc.images && b.images !== null
        ? 'The first image shows the page before the scene and the second image shows it after the scene.'
        : '',
    sceneId: b.sceneId,
    position: sentence,
  };
}

export function userText(b: Brief, level: Level, prompt: PromptSettings = b.prompt ?? DEFAULT_PROMPT): string {
  return renderTemplate(prompt.user, userVars(b, level), 'ai.prompt.user');
}

function userMessage(
  b: Brief,
  level: Level,
  prompt: PromptSettings,
  loadImage: (path: string) => string,
): ChatMessage {
  const text = userText(b, level, prompt);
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

export function buildNarrationMessages(
  brief: Brief,
  level: Level,
  loadImage: (path: string) => string = imageDataUrl,
): ChatMessage[] {
  const prompt = brief.prompt ?? DEFAULT_PROMPT;
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(brief, prompt) }];
  for (const example of prompt.examples) {
    messages.push(
      { role: 'user', content: example.user },
      { role: 'assistant', content: JSON.stringify({ narration: example.narration }) },
    );
  }
  messages.push(userMessage(brief, level, prompt, loadImage));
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

**Verify:** `npx tsc --noEmit` → no output, exit 0 (errors in `src/ai/checks.ts` and in tests are expected until Prompts 10 to 13).

---

## Prompt 10: tests/ai-prompt.test.ts

**Context:** The prompt tests for the template-based builder (replaces the old file): levels, positions, the default structure without examples, configured examples, a custom template and the error for an unknown placeholder.
**Target File:** `tests/ai-prompt.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { buildNarrationMessages, estimateTokens, formatMessages, systemPrompt, userText } from '../src/ai/prompt';
import { resolveConfig } from '../src/schemas/index';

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
  it('contains the style, the limits and the answer format, and no note about examples by default', () => {
    const text = systemPrompt(brief);
    expect(text).toContain('Style: Friendly and concise.');
    expect(text).toContain('Between 30 and 220 characters.');
    expect(text).toContain('{"narration": "<text>"}');
    expect(text).not.toContain('The examples below');
    expect(text).not.toContain('\n\n');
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
    expect(userText(brief, 'facts')).toContain(
      'Seen on the screenshots:\n- A date picker is closed\n- The range button shows September\nChange: The range changed.',
    );
  });

  it('names the position of the scene and says when the product is not specified', () => {
    expect(userText({ ...brief, position: 'first' }, 'steps')).toContain('Scene "dates". This is the first scene of the demo.');
    expect(userText({ ...brief, position: 'last' }, 'steps')).toContain('This is the last scene of the demo.');
    expect(userText({ ...brief, position: 'only' }, 'steps')).toContain('This is the only scene of the demo.');
    expect(userText(brief, 'steps')).toContain('Scene "dates".\n');
    expect(userText({ ...brief, title: undefined, description: undefined }, 'steps')).toContain(
      'Product: not specified; write only about what the scene information shows.',
    );
  });
});

describe('buildNarrationMessages', () => {
  it('has only the system message and the real question by default', () => {
    const messages = buildNarrationMessages(brief, 'text');
    expect(messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(messages[1].content).toBe(userText(brief, 'text'));
  });

  it('turns configured examples into chat turns and adds the note about them', () => {
    const prompt = resolveConfig({
      ai: { prompt: { examples: [{ user: 'Product: Notes\nScene "a".', narration: 'We create a note and save it right away.' }] } },
    }).ai.prompt;
    const messages = buildNarrationMessages({ ...brief, prompt }, 'steps');
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(messages[1].content).toBe('Product: Notes\nScene "a".');
    expect(JSON.parse(messages[2].content as string)).toEqual({ narration: 'We create a note and save it right away.' });
    expect(String(messages[0].content)).toContain('The examples below are about a different product.');
  });

  it('follows a template from the config and rejects an unknown placeholder', () => {
    const custom = resolveConfig({ ai: { prompt: { user: ['Scene {{sceneId}}', '{{steps}}'] } } }).ai.prompt;
    expect(userText(brief, 'steps', custom)).toBe(
      'Scene dates\nWhat the person does in this scene:\n1. click button "Custom Range..."\n2. click button "Apply"',
    );
    const broken = resolveConfig({ ai: { prompt: { user: ['{{nope}}'] } } }).ai.prompt;
    expect(() => userText(brief, 'steps', broken)).toThrow(/unknown placeholder \{\{nope\}\}/);
  });

  it('attaches both screenshots at level images', () => {
    const messages = buildNarrationMessages(brief, 'images', (p) => `data:image/jpeg;base64,${p}`);
    const last = messages[messages.length - 1].content as { type: string; image_url?: { url: string }; text?: string }[];
    expect(last.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
    expect(last[0].image_url?.url).toBe('data:image/jpeg;base64,/x/before.jpg');
    expect(last[2].text).toContain('The first image shows the page before the scene');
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

**Verify:** none yet (it needs Prompt 11 and 14; run at the end of Part A).

---

## Prompt 11: src/ai/checks.ts

**Context:** The same checks as before; the fixed example word list is replaced by the words of the configured examples. `exampleVocabulary(examples)` returns the content words of the `Product:` lines of the examples' `user` texts. `softProblems(text, brief, foreignWords)` flags a narration word that is in `foreignWords` and appears nowhere in this scene's information.
**Target File:** `src/ai/checks.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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

function sceneTexts(b: Brief): string[] {
  const texts: string[] = [...b.steps, b.title ?? '', b.description ?? '', b.context ?? '', b.textAfter ?? ''];
  if (b.ai) texts.push(b.ai.hint ?? '', b.ai.context ?? '', b.ai.instructions ?? '');
  if (b.change) texts.push(...b.change.added, ...b.change.removed);
  if (b.facts) texts.push(...b.facts.facts, b.facts.change);
  for (const p of b.previous) texts.push(p.narration);
  return texts;
}

export function exampleVocabulary(examples: { user: string }[]): string[] {
  const out = new Set<string>();
  for (const example of examples) {
    for (const match of example.user.matchAll(/^Product:\s*(.+)$/gm)) {
      for (const word of contentWords(match[1])) out.add(word);
    }
  }
  return [...out];
}

export function softProblems(text: string, b: Brief, foreignWords: string[] = []): string[] {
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
  for (const word of foreignWords) {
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

**Verify:** `npx tsc --noEmit` → no output, exit 0 except possible errors in files that Prompt 14 replaces.

---

## Prompt 12: tests/ai-prompt-isolation.test.ts

**Context:** Replaces the file from AI-3-fixes-1 (the label tests no longer apply): the missing-product line and `productWarning`, plus `configWarnings`.
**Target File:** `tests/ai-prompt-isolation.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { configWarnings, productWarning, type Brief } from '../src/ai/brief';
import { userText } from '../src/ai/prompt';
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

describe('product context', () => {
  it('the scene message says so when the product is not specified', () => {
    expect(userText(brief, 'steps')).toContain('Product: not specified; write only about what the scene information shows.');
    expect(userText({ ...brief, title: 'GSC Insight' }, 'steps')).not.toContain('not specified');
  });

  it('productWarning warns only when neither title nor description is set', () => {
    expect(productWarning(resolveConfig({}))).toContain('ai.title and ai.description are not set');
    expect(productWarning(resolveConfig({ ai: { title: 'GSC' } }))).toBeNull();
    expect(productWarning(resolveConfig({ ai: { description: 'A tool' } }))).toBeNull();
  });

  it('configWarnings collects the product and the style warning', () => {
    expect(configWarnings(resolveConfig({ ai: { title: 'GSC', style: 'captoin' } }))).toHaveLength(1);
    expect(configWarnings(resolveConfig({ ai: { style: 'captoin' } }))).toHaveLength(2);
    expect(configWarnings(resolveConfig({ ai: { title: 'GSC' } }))).toEqual([]);
  });
});
```

**Verify:** none yet.

---

## Prompt 13: tests/ai-checks-leakage.test.ts

**Context:** Replaces the file from AI-3-fixes-1: the foreign words now come from the configured examples.
**Target File:** `tests/ai-checks-leakage.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { exampleVocabulary, softProblems } from '../src/ai/checks';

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
const MESSAGE = 'mentions "notes", which comes from the prompt examples and not from this scene';

describe('exampleVocabulary', () => {
  it('takes the content words of the Product lines of the examples', () => {
    expect(
      exampleVocabulary([
        { user: 'Product: Notes app\nAbout: A simple note-taking web app.\nScene "a".' },
        { user: 'Product: Notes app\nScene "b".' },
      ]),
    ).toEqual(['notes', 'app']);
    expect(exampleVocabulary([])).toEqual([]);
  });
});

describe('words that come from the examples', () => {
  it('are flagged when the scene information does not contain them', () => {
    expect(softProblems(TEXT, brief, ['notes'])).toContain(MESSAGE);
  });

  it('are not flagged without examples or when the product itself is about them', () => {
    expect(softProblems(TEXT, brief)).not.toContain(MESSAGE);
    expect(softProblems(TEXT, { ...brief, title: 'Notes' }, ['notes'])).not.toContain(MESSAGE);
  });
});
```

**Verify:** none yet.

---

## Prompt 14: src/ai/narration.ts

**Context:** The generator and the vision facts stage use the prompt settings of the brief (`brief.prompt`, defaults when absent): `observeFacts` renders `ai.prompt.factsSystem` and `ai.prompt.facts` (placeholder `{{goal}}`), and the facts cache key includes those texts; `generateNarration` passes the vocabulary of the configured examples to the soft checks.
**Target File:** `src/ai/narration.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { imageDataUrl } from '../stages/llm-check';
import type { Brief, FactsResult, Level } from './brief';
import { exampleVocabulary, hardProblems, softProblems } from './checks';
import { chatJson, toJsonSchema, type LlmClient } from './llm';
import { DEFAULT_PROMPT, buildNarrationMessages } from './prompt';
import { renderTemplate } from './template';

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
  const prompt = brief.prompt ?? DEFAULT_PROMPT;
  return {
    narration,
    attempts: result.attempts,
    soft: softProblems(narration, brief, exampleVocabulary(prompt.examples)),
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

export async function observeFacts(client: LlmClient, brief: Brief, opts: FactsOptions = {}): Promise<FactsResult> {
  if (brief.images === null) throw new Error(`scene "${brief.sceneId}" has no screenshots`);
  const prompt = brief.prompt ?? DEFAULT_PROMPT;
  const load = opts.loadImage ?? imageDataUrl;
  const before = load(brief.images.before);
  const after = load(brief.images.after);

  const goal = brief.ai?.hint ? ` The goal of the scene is: ${brief.ai.hint}.` : '';
  const system = renderTemplate(prompt.factsSystem, {}, 'ai.prompt.factsSystem');
  const question = renderTemplate(prompt.facts, { goal }, 'ai.prompt.facts');

  const key = createHash('sha256')
    .update([before, after, system, question, opts.modelKey ?? ''].join('\n'))
    .digest('hex');
  const cached = opts.cache?.get(key);
  if (cached !== undefined) return cached;

  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: before } },
          { type: 'image_url', image_url: { url: after } },
          { type: 'text', text: question },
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

**Verify:** the end of Part A:
```
npx tsc --noEmit
npx vitest run
```
Expected: `tsc` no output; every test passes (the totals are in the review gate; the replaced test files count: template 4, style 5, prompt 11, isolation 3, leakage 3).

---

## Prompt 15: src/runtime/observe-text.ts

**Context:** Part B. The browser script now also returns the box `width`, skips text that is covered by another element (`document.elementFromPoint` at the centre of the text must be the element itself, a child or an ancestor of it), and `rowsFromBoxes` joins boxes of a row without any separator when they touch (gap smaller than 1.5 px and not overlapping by more than 2 px) and with ` | ` otherwise.
**Target File:** `src/runtime/observe-text.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
export interface TextBox {
  text: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export const FULL_TEXT_SCRIPT = 'document.body ? document.body.innerText : ""';

export const VISIBLE_TEXT_SCRIPT = String.raw`(() => {
  const out = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => !el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const inView = (r) => r.width >= 1 && r.height >= 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  const uncovered = (el, r) => {
    const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), vh - 1);
    const hit = document.elementFromPoint(x, y);
    return !hit || el.contains(hit) || hit.contains(el);
  };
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
    if (inView(r) && uncovered(el, r)) out.push({ text: text, top: r.top, left: r.left, width: r.width, height: r.height });
  }
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'password' || type === 'hidden' || type === 'button' || type === 'submit' || type === 'reset' || type === 'file') continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (!inView(r) || !uncovered(el, r)) continue;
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
    if (text) out.push({ text: text, top: r.top, left: r.left, width: r.width, height: r.height });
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
    .map((row) => {
      const items = [...row.items].sort((a, b) => a.left - b.left);
      let line = items[0].text;
      for (let i = 1; i < items.length; i++) {
        const gap = items[i].left - (items[i - 1].left + items[i - 1].width);
        line += (gap > -2 && gap < 1.5 ? '' : ' | ') + items[i].text;
      }
      return line;
    })
    .join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 16: tests/observe-text.test.ts

**Context:** Tests for `rowsFromBoxes` with widths (replaces the file): rows, separators, empty input, and the joining of touching fragments.
**Target File:** `tests/observe-text.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { rowsFromBoxes } from '../src/runtime/observe-text';

const box = (text: string, top: number, left: number, width: number = 50, height: number = 20) => ({
  text,
  top,
  left,
  width,
  height,
});

describe('rowsFromBoxes', () => {
  it('joins separate boxes of one row from left to right with a separator', () => {
    expect(rowsFromBoxes([box('308,503', 101, 200), box('Blog', 100, 10), box('0', 102, 300, 10)])).toBe(
      'Blog | 308,503 | 0',
    );
  });

  it('puts boxes of different rows on different lines, top to bottom', () => {
    expect(rowsFromBoxes([box('Tools', 130, 10), box('Blog', 100, 10), box('Total Clicks', 60, 10)])).toBe(
      'Total Clicks\nBlog\nTools',
    );
  });

  it('returns an empty string for no boxes', () => {
    expect(rowsFromBoxes([])).toBe('');
  });

  it('joins fragments that touch each other without a separator', () => {
    expect(rowsFromBoxes([box('3', 100, 100, 9), box('%', 100, 109, 12), box('Next', 100, 300, 30)])).toBe('3% | Next');
    expect(rowsFromBoxes([box('-19.1', 100, 200, 36), box('% vs previous', 100, 236.5, 90)])).toBe('-19.1% vs previous');
  });
});
```

**Verify:** `npx vitest run tests/observe-text.test.ts` → `4 passed`.

---

## Prompt 17: tests/observe-text-browser.test.ts

**Context:** The real-Chromium test of the browser script (replaces the file) with two new cases: fragments that touch (`3` and `%` in two spans) and text that is covered by another element.
**Target File:** `tests/observe-text-browser.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import { chromium } from 'playwright-core';
import { VISIBLE_TEXT_SCRIPT, rowsFromBoxes, type TextBox } from '../src/runtime/observe-text';

const HTML = `<body style="margin:0;font:16px sans-serif">
<h1>Report</h1>
<table><tr><th>Page Group</th><th>Impressions</th></tr><tr><td>Blog</td><td>308,503</td></tr><tr><td>Tools</td><td>49,388</td></tr></table>
<div><span>3</span><span>%</span></div>
<div style="display:none">hidden text</div>
<span style="visibility:hidden">invisible text</span>
<div style="position:absolute;top:5000px">far below</div>
<div><input aria-label="Search Pages" placeholder="Search Pages..." value="tool"></div>
<div><label><input type="checkbox" checked> Compare previous</label></div>
<div><select aria-label="Group by"><option>Day</option><option selected>Week</option></select></div>
<p style="position:absolute;top:400px;left:600px;margin:0">under the cover</p>
<div style="position:absolute;top:390px;left:590px;width:300px;height:60px;background:#fff">covering box</div>
</body>`;

describe('visible page text', () => {
  it('lists what is visible and uncovered in the viewport as rows, with the state of the form fields', async () => {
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
      expect(lines).toContain('3%');
      expect(lines).toContain('[Search Pages: tool]');
      expect(lines).toContain('[Group by: Week]');
      expect(lines).toContain('covering box');
      expect(lines.some((line) => /\[x\].*Compare previous/.test(line))).toBe(true);
      const all = lines.join('\n');
      for (const absent of ['hidden text', 'invisible text', 'far below', 'under the cover']) {
        expect(all).not.toContain(absent);
      }
      expect(all).not.toContain('Day');
    } finally {
      await browser.close();
    }
  }, 60_000);
});
```

**Verify:** `npx vitest run tests/observe-text-browser.test.ts tests/observe-demo.test.ts tests/e2e-observe.test.ts` → `12 passed`. If the browser test fails, paste the actual `lines`.

---

## Prompt 18: src/schemas/observe.ts

**Context:** Part C. `observe.json` stores a hash of the spec it was made from (`specHash`, optional), so that `narrate` can tell whether the observation is still current.
**Target File:** `src/schemas/observe.ts` (edit)

**Change 1:**
Identifier: inside `ObserveFileSchema`, the line `  version: z.literal(1),`
Instruction: add this line directly after it.
```ts
  specHash: z.string().optional(),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 19: src/spec-hash.ts

**Context:** The hash of a spec file (first 16 hex characters of its sha256).
**Target File:** `src/spec-hash.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';

export function specHashOf(file: string): string {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 20: src/stages/observe.ts

**Context:** `observeStage` records the spec hash in `observe.json` after a successful run. Three edits.
**Target File:** `src/stages/observe.ts` (edit)

**Change 1:**
Identifier: the line `import { buildDir, readJson } from '../io';`
Instruction: replace it with:
```ts
import { buildDir, readJson, writeJson } from '../io';
```

**Change 2:**
Identifier: the line `import { specFile } from '../project';`
Instruction: add this line directly after it.
```ts
import { specHashOf } from '../spec-hash';
```

**Change 3:**
Identifier: the line `  const file = readJson(out, ObserveFileSchema);`
Instruction: replace it with these three lines.
```ts
  const observed = readJson(out, ObserveFileSchema);
  const file = { ...observed, specHash: specHashOf(spec) };
  writeJson(out, ObserveFileSchema, file);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/observe-stage.test.ts tests/e2e-observe.test.ts` → `2 passed`.

---

## Prompt 21: src/ast/source.ts

**Context:** `markerDetails(statement)` describes the narration argument of an `await demo.scene(...)` marker: `kind` is `missing` (no second argument), `null` (`null` or `undefined`), `string` (a string or a template literal without expressions, with its `value`) or `other` (anything else); `range` is the character range of the narration argument and `idEnd` the end of the id literal (where a missing narration is inserted).
**Target File:** `src/ast/source.ts` (edit)

**Change 1:**
Identifier: the line `export function unawaitedDemoCall(statement: AstNode): string | null {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
export interface MarkerDetails {
  id: string;
  idEnd: number;
  kind: 'missing' | 'null' | 'string' | 'other';
  value: string | null;
  range: [number, number] | null;
}

export function markerDetails(statement: AstNode): MarkerDetails | null {
  const id = markerIdOf(statement);
  if (id === null) return null;
  const call = statement.expression.argument;
  const first = call.arguments[0];
  const second = call.arguments[1];
  const base = { id, idEnd: first.end as number };
  if (second === undefined) return { ...base, kind: 'missing', value: null, range: null };
  const range: [number, number] = [second.start, second.end];
  if (second.type === 'NullLiteral' || (second.type === 'Identifier' && second.name === 'undefined')) {
    return { ...base, kind: 'null', value: null, range };
  }
  if (second.type === 'StringLiteral') return { ...base, kind: 'string', value: second.value, range };
  if (second.type === 'TemplateLiteral' && second.expressions.length === 0) {
    return { ...base, kind: 'string', value: second.quasis[0].value.cooked ?? '', range };
  }
  return { ...base, kind: 'other', value: null, range: null };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 22: src/ast/narration-edit.ts

**Context:** `setNarrations(file, entries, { dryRun })` writes narrations into the markers named by id. A missing narration is inserted right after the id literal (`, '<text>'`); a `null`, `undefined` or string narration is replaced; every other character of the file (caption, `tts`, `padMs`, the `ai` option, all other statements) stays untouched, because only character ranges are spliced. The text is collapsed to one line and quoted with single quotes. Errors (unknown scene, empty text, a narration that is not a plain string, the same scene twice) are all reported together and nothing is written.
**Target File:** `src/ast/narration-edit.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import { oneLine, tsString } from './edits';
import { markerDetails, parseSpec, type MarkerDetails } from './source';

export interface NarrationEntry {
  id: string;
  narration: string;
}

export interface NarrationEditResult {
  text: string;
  changed: string[];
}

export function setNarrations(
  file: string,
  entries: NarrationEntry[],
  opts: { dryRun?: boolean } = {},
): NarrationEditResult {
  const source = fs.readFileSync(file, 'utf8');
  const spec = parseSpec(source, file);
  const details = new Map<string, MarkerDetails>();
  for (const statement of spec.statements) {
    const d = markerDetails(statement);
    if (d !== null) details.set(d.id, d);
  }

  const splices: { start: number; end: number; text: string }[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const d = details.get(entry.id);
    const text = oneLine(entry.narration);
    if (seen.has(entry.id)) {
      errors.push(`scene "${entry.id}" is given twice`);
      continue;
    }
    seen.add(entry.id);
    if (d === undefined) {
      errors.push(`scene "${entry.id}" not found (it needs an await demo.scene('${entry.id}', ...) marker)`);
    } else if (text === '') {
      errors.push(`scene "${entry.id}": narration is empty`);
    } else if (d.kind === 'other') {
      errors.push(`scene "${entry.id}": its narration is not a plain string; edit it by hand`);
    } else if (d.kind === 'missing') {
      splices.push({ start: d.idEnd, end: d.idEnd, text: `, ${tsString(text)}` });
    } else {
      const range = d.range as [number, number];
      splices.push({ start: range[0], end: range[1], text: tsString(text) });
    }
  }
  if (errors.length > 0) throw new Error(`cannot write the narrations:\n- ${errors.join('\n- ')}`);

  splices.sort((a, b) => b.start - a.start);
  let out = source;
  for (const s of splices) out = out.slice(0, s.start) + s.text + out.slice(s.end);
  if (!opts.dryRun) fs.writeFileSync(file, out);
  return { text: out, changed: entries.map((e) => e.id) };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 23: tests/ast-narration-edit.test.ts

**Context:** Tests for `markerDetails` and `setNarrations`.
**Target File:** `tests/ast-narration-edit.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setNarrations } from '../src/ast/narration-edit';
import { markerDetails, parseSpec } from '../src/ast/source';

const IMPORT = "import { test, expect } from '../../src/demo-fixture';";

function writeSpec(markers: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-narr-'));
  const file = path.join(dir, 'spec.ts');
  const lines = [IMPORT, '', "test('t', async ({ page, demo }) => {", ...markers.map((m) => `  ${m}`), '});'];
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

const lineOf = (file: string, n: number): string => fs.readFileSync(file, 'utf8').split('\n')[3 + n];

describe('markerDetails', () => {
  it('tells the kinds of narration arguments apart', () => {
    const file = writeSpec([
      "await demo.scene('a');",
      "await demo.scene('b', null, { ai: 'x' });",
      "await demo.scene('c', undefined);",
      "await demo.scene('d', 'Text.');",
      'await demo.scene(\'e\', `Template.`);',
      "await demo.scene('f', someVariable);",
    ]);
    const spec = parseSpec(fs.readFileSync(file, 'utf8'), file);
    const kinds = spec.statements.map((s) => markerDetails(s)?.kind);
    expect(kinds).toEqual(['missing', 'null', 'null', 'string', 'string', 'other']);
    expect(markerDetails(spec.statements[3])?.value).toBe('Text.');
    expect(markerDetails(spec.statements[4])?.value).toBe('Template.');
  });
});

describe('setNarrations', () => {
  it('inserts a missing narration after the id', () => {
    const file = writeSpec(["await demo.scene('a');"]);
    setNarrations(file, [{ id: 'a', narration: 'We open the shop.' }]);
    expect(lineOf(file, 0)).toBe("  await demo.scene('a', 'We open the shop.');");
  });

  it('replaces null and TODO narrations and keeps every option untouched', () => {
    const file = writeSpec([
      "await demo.scene('a', null, { caption: 'Cap', ai: { hint: 'Show the shop', context: 'More.' } });",
      "await demo.scene('b', 'TODO: later', { padMs: 300, ai: 'Pay' });",
    ]);
    setNarrations(file, [
      { id: 'a', narration: 'We open the shop.' },
      { id: 'b', narration: 'Then we pay.' },
    ]);
    expect(lineOf(file, 0)).toBe(
      "  await demo.scene('a', 'We open the shop.', { caption: 'Cap', ai: { hint: 'Show the shop', context: 'More.' } });",
    );
    expect(lineOf(file, 1)).toBe("  await demo.scene('b', 'Then we pay.', { padMs: 300, ai: 'Pay' });");
  });

  it('quotes and collapses the text and leaves all other lines identical', () => {
    const file = writeSpec(["await demo.scene('a');", "await page.getByRole('button', { name: 'Pay' }).click();"]);
    const before = fs.readFileSync(file, 'utf8').split('\n');
    setNarrations(file, [{ id: 'a', narration: "It's  a\n shop." }]);
    const after = fs.readFileSync(file, 'utf8').split('\n');
    expect(after[3]).toBe("  await demo.scene('a', 'It\\'s a shop.');");
    expect(after.filter((_, i) => i !== 3)).toEqual(before.filter((_, i) => i !== 3));
  });

  it('reports every problem and writes nothing', () => {
    const file = writeSpec(["await demo.scene('a', someVariable);", "await demo.scene('b');"]);
    const original = fs.readFileSync(file, 'utf8');
    expect(() =>
      setNarrations(file, [
        { id: 'a', narration: 'Text.' },
        { id: 'nope', narration: 'Text.' },
        { id: 'b', narration: '  ' },
        { id: 'b', narration: 'Again.' },
      ]),
    ).toThrow(/not a plain string[\s\S]*scene "nope" not found[\s\S]*narration is empty[\s\S]*given twice/);
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  });

  it('a dry run returns the text and does not write', () => {
    const file = writeSpec(["await demo.scene('a');"]);
    const original = fs.readFileSync(file, 'utf8');
    const result = setNarrations(file, [{ id: 'a', narration: 'We open the shop.' }], { dryRun: true });
    expect(result.text).toContain("await demo.scene('a', 'We open the shop.');");
    expect(result.changed).toEqual(['a']);
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  });

  it('edits several markers in one pass at the right places', () => {
    const file = writeSpec(["await demo.scene('a');", "await demo.scene('b', null);", "await demo.scene('c', 'Old.');"]);
    setNarrations(file, [
      { id: 'c', narration: 'Third.' },
      { id: 'a', narration: 'First.' },
      { id: 'b', narration: 'Second.' },
    ]);
    expect([0, 1, 2].map((n) => lineOf(file, n))).toEqual([
      "  await demo.scene('a', 'First.');",
      "  await demo.scene('b', 'Second.');",
      "  await demo.scene('c', 'Third.');",
    ]);
  });
});
```

**Verify:** `npx vitest run tests/ast-narration-edit.test.ts` → `7 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 24: src/stages/narrate.ts

**Context:** The `narrate` stage (see Part C above). `narrateDemo(demo, opts)` returns rows (`written`, `dry-run`, `sampled`, `skipped`, `failed`), whether it had to observe, and the configuration warnings; `formatNarrate` prints them. Options: `level` (default `ai.level`), `dryRun`, `samples`, `regenerate`, injectable `client`, `visionClient`, `loadImage`, `observe` and `log` (for tests). The writer is `new OpenAiChatClient(config.ai.narration)`; the `facts` level also uses `config.ai.vision`.
**Target File:** `src/stages/narrate.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LEVELS, assembleBrief, configWarnings, type Level } from '../ai/brief';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { generateNarration, observeFacts } from '../ai/narration';
import { buildNarrationMessages } from '../ai/prompt';
import { loadDemoEvidence } from '../ai/scenes';
import { setNarrations } from '../ast/narration-edit';
import { loadConfig } from '../config-loader';
import { buildDir, readJson } from '../io';
import { specFile } from '../project';
import { ObserveFileSchema, type Config } from '../schemas/index';
import { specHashOf } from '../spec-hash';
import { observeStage } from './observe';

export interface NarrateOptions {
  root?: string;
  config?: Config;
  level?: Level;
  dryRun?: boolean;
  samples?: number;
  regenerate?: string[];
  client?: LlmClient;
  visionClient?: LlmClient;
  loadImage?: (path: string) => string;
  observe?: (demo: string, root: string) => void;
  log?: (line: string) => void;
}

export interface NarrateRow {
  id: string;
  status: 'written' | 'dry-run' | 'sampled' | 'skipped' | 'failed';
  reason: string;
  samples: string[];
  attempts: number;
  soft: string[];
  error: string | null;
}

export interface NarrateResult {
  rows: NarrateRow[];
  observed: boolean;
  warnings: string[];
}

function observationIsCurrent(dir: string, spec: string): boolean {
  const file = path.join(dir, 'observe.json');
  if (!fs.existsSync(file)) return false;
  try {
    return readJson(file, ObserveFileSchema).specHash === specHashOf(spec);
  } catch {
    return false;
  }
}

export async function narrateDemo(demo: string, opts: NarrateOptions = {}): Promise<NarrateResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const level = opts.level ?? config.ai.level;
  if (!LEVELS.includes(level)) throw new Error(`unknown level "${level}" (use ${LEVELS.join(', ')})`);
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const samples = opts.samples ?? 1;
  const dryRun = opts.dryRun === true || samples > 1;
  const log = opts.log ?? ((): void => {});

  let observed = false;
  if (!observationIsCurrent(dir, spec)) {
    log('observing the demo first (the spec changed or was never observed) ...');
    (
      opts.observe ??
      ((d: string, r: string): void => {
        observeStage(d, { root: r, config });
      })
    )(demo, root);
    observed = true;
  }

  const scenes = loadDemoEvidence(demo, root);
  const regenerate = new Set(opts.regenerate ?? []);
  for (const id of regenerate) {
    if (!scenes.some((s) => s.id === id)) {
      throw new Error(`--regenerate: scene "${id}" not found (scenes: ${scenes.map((s) => s.id).join(', ')})`);
    }
  }

  const settings = config.ai.narration;
  const client = opts.client ?? new OpenAiChatClient(settings);
  const visionClient = level === 'facts' ? (opts.visionClient ?? new OpenAiChatClient(config.ai.vision)) : undefined;
  fs.mkdirSync(dir, { recursive: true });
  const historyFile = path.join(dir, 'ai-history.jsonl');

  const rows: NarrateRow[] = [];
  const toWrite: { id: string; narration: string }[] = [];
  const previous: { id: string; narration: string }[] = [];

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const existing = scene.reference;
    const empty = existing === null || /^todo\b/i.test(existing);
    const forced = regenerate.has(scene.id);
    if (!forced && !(scene.ai !== null && empty)) {
      if (!empty && existing !== null) previous.push({ id: scene.id, narration: existing });
      rows.push({
        id: scene.id,
        status: 'skipped',
        reason: scene.ai === null ? 'no ai option' : 'already has narration',
        samples: [],
        attempts: 0,
        soft: [],
        error: null,
      });
      continue;
    }

    try {
      const brief = assembleBrief(config, scene, i, scenes.length, previous);
      if (level === 'images' && scene.images === null) throw new Error('no screenshots for this scene');
      if (level === 'facts') {
        if (scene.images === null) throw new Error('no screenshots for this scene');
        brief.facts = await observeFacts(visionClient as LlmClient, brief, {
          retries: config.ai.vision.retries,
          loadImage: opts.loadImage,
          modelKey: `${config.ai.vision.baseURL}|${config.ai.vision.model}`,
        });
      }
      const results = [];
      for (let k = 0; k < samples; k++) {
        results.push(
          await generateNarration(client, brief, level, { retries: settings.retries, loadImage: opts.loadImage }),
        );
      }
      const first = results[0];
      const promptHash = createHash('sha256')
        .update(JSON.stringify(buildNarrationMessages(brief, level, () => 'image')))
        .digest('hex')
        .slice(0, 8);
      results.forEach((r, k) => {
        fs.appendFileSync(
          historyFile,
          JSON.stringify({
            time: new Date().toISOString(),
            demo,
            scene: scene.id,
            level,
            baseURL: settings.baseURL,
            model: settings.model,
            promptHash,
            narration: r.narration,
            attempts: r.attempts,
            soft: r.soft,
            written: !dryRun && k === 0,
          }) + '\n',
        );
      });
      previous.push({ id: scene.id, narration: first.narration });
      if (!dryRun) toWrite.push({ id: scene.id, narration: first.narration });
      rows.push({
        id: scene.id,
        status: samples > 1 ? 'sampled' : dryRun ? 'dry-run' : 'written',
        reason: forced ? 'regenerate' : 'no narration yet',
        samples: results.map((r) => r.narration),
        attempts: first.attempts,
        soft: first.soft,
        error: null,
      });
    } catch (e) {
      rows.push({
        id: scene.id,
        status: 'failed',
        reason: forced ? 'regenerate' : 'no narration yet',
        samples: [],
        attempts: 0,
        soft: [],
        error: (e as Error).message,
      });
    }
  }

  if (toWrite.length > 0) setNarrations(spec, toWrite);
  return { rows, observed, warnings: configWarnings(config) };
}

export function formatNarrate(result: NarrateResult): string {
  const lines: string[] = result.warnings.map((w) => `warning: ${w}`);
  if (result.observed) lines.push('(the demo was observed first)');
  const width = Math.max(5, ...result.rows.map((r) => r.id.length));
  for (const r of result.rows) {
    const head = `${r.id.padEnd(width)}  ${r.status.padEnd(8)}`;
    if (r.status === 'skipped') {
      lines.push(`${head}  (${r.reason})`);
    } else if (r.status === 'failed') {
      lines.push(`${head}  ${r.error}`);
    } else if (r.samples.length > 1) {
      lines.push(head);
      r.samples.forEach((sample, i) => lines.push(`    ${i + 1}. ${sample}`));
    } else {
      lines.push(`${head}  ${r.samples[0]}`);
    }
    for (const soft of r.soft) lines.push(`    soft: ${soft}`);
  }
  const written = result.rows.filter((r) => r.status === 'written').length;
  if (written > 0) {
    lines.push('', `${written} narration${written === 1 ? '' : 's'} written into the spec; review with git diff.`);
  }
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 25: tests/narrate.test.ts

**Context:** Tests with a temporary project (a spec with four scenes: `one` has `ai` and `null` narration, `two` has `ai` and a TODO narration plus a caption, `three` has `ai` and a real narration, `four` has no `ai`), an `observe.json` built by the test (with a matching or a stale spec hash) and a function-driven writer client.
**Target File:** `tests/narrate.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { specHashOf } from '../src/spec-hash';
import { formatNarrate, narrateDemo } from '../src/stages/narrate';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', null, { ai: 'Show the shop' });",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  "  await demo.scene('two', 'TODO: later', { caption: 'Cart', ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' } });",
  "  await page.getByRole('button', { name: 'Pay' }).click();",
  "  await demo.scene('three', 'Keep me.', { ai: 'Pay for the order' });",
  "  await page.getByRole('button', { name: 'Done' }).click();",
  "  await demo.scene('four');",
  "  await page.getByRole('button', { name: 'Close' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  private fn: (n: number) => string;
  constructor(fn: (n: number) => string) {
    this.fn = fn;
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: this.fn(this.requests.length), completionTokens: 9 };
  }
}

const good = (n: number): string =>
  JSON.stringify({ narration: `In part ${n} we use the shop and watch it change.` });

function writeObserve(root: string, hash: string): void {
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  const labels = ['one', 'two', 'three', 'four', 'end'];
  labels.forEach((label, i) => fs.writeFileSync(path.join(dir, 'observe', `0${i}-${label}.txt`), `Shop\nstate ${i}`));
  const state = (index: number) => ({
    index,
    label: labels[index],
    url: 'http://x/',
    title: 'T',
    screenshot: null,
    text: `observe/0${index}-${labels[index]}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, {
    version: 1,
    specHash: hash,
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [0, 1, 2, 3, 4].map(state),
    scenes: [
      { id: 'one', order: 0, narration: null, caption: null, ai: { hint: 'Show the shop' }, before: 0, after: 1 },
      {
        id: 'two',
        order: 1,
        narration: 'TODO: later',
        caption: 'Cart',
        ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' },
        before: 1,
        after: 2,
      },
      { id: 'three', order: 2, narration: 'Keep me.', caption: null, ai: { hint: 'Pay for the order' }, before: 2, after: 3 },
      { id: 'four', order: 3, narration: null, caption: null, ai: null, before: 3, after: 4 },
    ],
  });
}

function makeRoot(fresh: boolean = true): { root: string; spec: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-narrate-'));
  const dir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  writeObserve(root, fresh ? specHashOf(spec) : 'stale');
  return { root, spec };
}

const config = resolveConfig({});
const specLine = (spec: string, id: string): string =>
  fs.readFileSync(spec, 'utf8').split('\n').find((l) => l.includes(`demo.scene('${id}'`)) as string;

describe('narrateDemo', () => {
  it('fills scenes that have an ai option and no narration and keeps everything else', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, client: new FnClient(good) });
    expect(result.rows.map((r) => [r.id, r.status])).toEqual([
      ['one', 'written'],
      ['two', 'written'],
      ['three', 'skipped'],
      ['four', 'skipped'],
    ]);
    expect(specLine(spec, 'one')).toBe(
      "  await demo.scene('one', 'In part 1 we use the shop and watch it change.', { ai: 'Show the shop' });",
    );
    expect(specLine(spec, 'two')).toBe(
      "  await demo.scene('two', 'In part 2 we use the shop and watch it change.', { caption: 'Cart', ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' } });",
    );
    expect(specLine(spec, 'three')).toContain("'Keep me.'");
    expect(specLine(spec, 'four')).toBe("  await demo.scene('four');");
    expect(result.rows[2].reason).toBe('already has narration');
    expect(result.rows[3].reason).toBe('no ai option');
  });

  it('a dry run writes nothing', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, dryRun: true, client: new FnClient(good) });
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
    expect(result.rows[0].status).toBe('dry-run');
    expect(result.rows[0].samples[0]).toContain('In part 1');
  });

  it('regenerate replaces an existing narration and keeps its options', async () => {
    const { root, spec } = makeRoot();
    await narrateDemo('demo-a', { root, config, regenerate: ['three'], client: new FnClient(good) });
    expect(specLine(spec, 'three')).toBe(
      "  await demo.scene('three', 'In part 3 we use the shop and watch it change.', { ai: 'Pay for the order' });",
    );
  });

  it('a scene that fails the checks stays as it was and is reported', async () => {
    const { root, spec } = makeRoot();
    const cfg = resolveConfig({ ai: { narration: { retries: 0 } } });
    const result = await narrateDemo('demo-a', { root, config: cfg, client: new FnClient(() => 'nope') });
    expect(result.rows.slice(0, 2).map((r) => r.status)).toEqual(['failed', 'failed']);
    expect(result.rows[0].error).toContain('did not give a valid answer');
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });

  it('samples prints alternatives for each scene and never writes', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, samples: 3, client: new FnClient(good) });
    expect(result.rows[0].status).toBe('sampled');
    expect(result.rows[0].samples).toHaveLength(3);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });

  it('observes only when the observation is stale or missing', async () => {
    const { root, spec } = makeRoot(false);
    let calls = 0;
    const observe = (): void => {
      calls += 1;
      writeObserve(root, specHashOf(spec));
    };
    const first = await narrateDemo('demo-a', { root, config, dryRun: true, client: new FnClient(good), observe });
    const second = await narrateDemo('demo-a', { root, config, dryRun: true, client: new FnClient(good), observe });
    expect([calls, first.observed, second.observed]).toEqual([1, true, false]);
  });

  it('shows each scene the narration that was just written for the one before', async () => {
    const { root } = makeRoot();
    const client = new FnClient(good);
    await narrateDemo('demo-a', { root, config, client });
    const question = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(question.content)).toContain('Previous narration:');
    expect(String(question.content)).toContain('- one: In part 1 we use the shop and watch it change.');
  });

  it('rejects an unknown scene in regenerate', async () => {
    const { root } = makeRoot();
    await expect(
      narrateDemo('demo-a', { root, config, regenerate: ['nope'], client: new FnClient(good) }),
    ).rejects.toThrow(/scene "nope" not found \(scenes: one, two, three, four\)/);
  });

  it('appends every generation to the history file', async () => {
    const { root } = makeRoot();
    await narrateDemo('demo-a', { root, config, client: new FnClient(good) });
    const lines = fs
      .readFileSync(path.join(buildDir('demo-a', root), 'ai-history.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines.map((l) => [l.scene, l.written])).toEqual([['one', true], ['two', true]]);
    expect(lines[0].promptHash).toMatch(/^[0-9a-f]{8}$/);
    expect(lines[0].level).toBe('text');
  });
});

describe('formatNarrate', () => {
  it('prints warnings, one line per scene and a summary', () => {
    const text = formatNarrate({
      warnings: ['ai.title and ai.description are not set'],
      observed: true,
      rows: [
        { id: 'one', status: 'written', reason: 'x', samples: ['We open it.'], attempts: 1, soft: ['starts like the previous narration'], error: null },
        { id: 'two', status: 'skipped', reason: 'no ai option', samples: [], attempts: 0, soft: [], error: null },
        { id: 'three', status: 'failed', reason: 'x', samples: [], attempts: 0, soft: [], error: 'boom' },
      ],
    });
    expect(text).toContain('warning: ai.title and ai.description are not set');
    expect(text).toContain('(the demo was observed first)');
    expect(text).toContain('one    written   We open it.');
    expect(text).toContain('    soft: starts like the previous narration');
    expect(text).toContain('two    skipped   (no ai option)');
    expect(text).toContain('three  failed    boom');
    expect(text).toContain('1 narration written into the spec; review with git diff.');
  });
});
```

**Verify:** `npx vitest run tests/narrate.test.ts` → `10 passed`; `npx tsc --noEmit` → no output. If the `formatNarrate` expectations fail on spacing, paste the actual text.

---

## Prompt 26: src/cli.ts

**Context:** Add `pdg narrate` and show style warnings in `brief` and `eval narration`. Four edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { briefDemo } from './stages/brief';`
Instruction: add these two lines directly after it.
```ts
import { formatNarrate, narrateDemo } from './stages/narrate';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('narrate <demo>')
  .description('write narration for scenes that have an ai option and no narration yet (observes the demo first when needed)')
  .option('--level <level>', 'steps, hint, text, facts or images (default: ai.level)')
  .option('--dry-run', 'print the narrations without writing the spec')
  .option('--samples <n>', 'print n alternative narrations per scene and write nothing', '1')
  .option('--regenerate <ids>', 'also (re)write these scenes, comma separated')
  .action(
    async (
      demo: string,
      options: { level?: string; dryRun?: boolean; samples: string; regenerate?: string },
    ) => {
      if (options.level !== undefined && !LEVELS.includes(options.level as Level)) {
        throw new Error(`--level: unknown level "${options.level}" (use ${LEVELS.join(', ')})`);
      }
      const samples = Number.parseInt(options.samples, 10);
      if (!Number.isInteger(samples) || samples < 1) throw new Error('--samples must be a positive integer');
      const result = await narrateDemo(demo, {
        level: options.level as Level | undefined,
        dryRun: options.dryRun,
        samples,
        regenerate: options.regenerate === undefined ? [] : options.regenerate.split(',').map((s) => s.trim()),
        log: (line) => console.error(line),
      });
      console.log(formatNarrate(result));
    },
  );
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js narrate --help
```
Expected: `tsc` no output; the help lists the four options.

---

## Prompt 27: stage warnings (two files)

These two edits make `pdg brief` and `pdg eval narration` print the style warning too (they used the product warning only).

**Target File:** `src/stages/brief.ts` (edit)

**Change 1:**
Identifier: the line `import { assembleBrief, productWarning, type Level } from '../ai/brief';`
Instruction: replace it with:
```ts
import { assembleBrief, configWarnings, type Level } from '../ai/brief';
```

**Change 2:**
Identifier: the two lines `  const warning = productWarning(config);` and ``  return (warning === null ? '' : `warning: ${warning}\n\n`) + sections.join('\n\n');``
Instruction: replace those two lines with:
```ts
  const warnings = configWarnings(config)
    .map((w) => `warning: ${w}\n\n`)
    .join('');
  return warnings + sections.join('\n\n');
```

**Target File:** `src/stages/eval-narration.ts` (edit)

**Change 3:**
Identifier: the line `import { LEVELS, productWarning, type FactsResult, type Level } from '../ai/brief';`
Instruction: replace it with:
```ts
import { LEVELS, configWarnings, type FactsResult, type Level } from '../ai/brief';
```

**Change 4:**
Identifier: the two lines `  const warning = productWarning(config);` and ``  if (warning !== null) opts.log?.(`warning: ${warning}`);``
Instruction: replace those two lines with:
```ts
  for (const warning of configWarnings(config)) opts.log?.(`warning: ${warning}`);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/brief-stage.test.ts tests/eval-narration-stage.test.ts` → `6 passed`.

---

## Prompt 28: docs/ai.md

**Context:** Document the tuning loop, the styles, `narrate`. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the line that starts `Hard rules (the model is asked again):`
Instruction: add this block directly after that line (leave a blank line between).
````markdown
## Tuning prompts and styles (no code changes)

Everything the model is told is a setting, in `pdg.config.ts` or in `demos/<name>/demo.config.ts`. `node bin/pdg.js config-docs --template` shows all of them with their defaults, ready to copy.

```ts
export default defineConfig({
  ai: {
    title: 'GSC Insight',
    description: 'A browser tool that analyses Google Search Console exports.',
    style: 'caption',                                   // a name from ai.styles, or the style text itself
    styles: {
      mine: { text: 'Calm, second person, two sentences.', maxChars: 260 },   // your own style (text or { text, minChars, maxChars })
    },
    level: 'text',                                      // evidence used by pdg narrate
    prompt: {
      system: ['You write ...', '- Style: {{style}}', '{{examplesNote}}', 'Answer with a JSON object: {"narration": "<text>"}'],
      examples: [],                                     // optional: { user: 'the scene message', narration: 'the answer' }
    },
  },
});
```

- `ai.prompt.system` placeholders: `{{style}}`, `{{minChars}}`, `{{maxChars}}`, `{{examplesNote}}`.
- `ai.prompt.user` placeholders: `{{product}}`, `{{background}}`, `{{previous}}`, `{{scene}}`, `{{goal}}`, `{{notes}}`, `{{instructions}}`, `{{steps}}`, `{{pageText}}`, `{{changes}}`, `{{facts}}`, `{{imagesNote}}`, `{{sceneId}}`, `{{position}}`. A line that holds only a placeholder disappears when that block is empty at the chosen level. An unknown placeholder is an error that lists the valid ones.
- Examples are empty by default because small models are easily confused by them; add them only when you need them.
- Styles you define are added to the shipped ones (`concise`, `caption`, `explainer`, `tutorial`). A one-word `ai.style` that is not a known style is reported as a warning.

The loop: edit the config, run `pdg brief <demo> --scene <id>` to see the exact messages, run `pdg narrate <demo> --samples 3` to compare alternatives without writing anything, then run `pdg narrate <demo>`.

## pdg narrate

```
node bin/pdg.js narrate <demo>                       # write narration for scenes with an ai option and no narration
node bin/pdg.js narrate <demo> --dry-run             # print only
node bin/pdg.js narrate <demo> --samples 3           # three alternatives per scene, writes nothing
node bin/pdg.js narrate <demo> --regenerate a,b      # also (re)write these scenes
node bin/pdg.js narrate <demo> --level hint          # evidence level (default: ai.level)
```

A scene is filled in when it has an `ai` option and its narration is missing, `null` or starts with `TODO`. The demo is observed first when `observe.json` is missing or older than the spec. Only the narration argument of the marker is replaced (or inserted after the id); caption, `tts`, `padMs`, the `ai` option and all other statements stay untouched. Scenes are processed in order and see the previous narrations. A scene that fails the checks is left unchanged and reported. Every generation is appended to `.build/<demo>/ai-history.jsonl`. Review the result with `git diff`, then run `pdg run <demo>`.
````

**Verify:** `grep -n "pdg narrate" docs/ai.md` shows the new heading.

---

## Review gate AI-4 (human)

1. `npm run check`: all tests pass. If AI-3-fixes-1 is applied, the totals are 74 test files and 420 tests (395 + 25: template 4, style 5, narration-edit 7, narrate 10, and the changes in the replaced prompt, isolation, leakage and observe-text files).
2. `node bin/pdg.js config-docs --template | grep -n "prompt" ` shows `prompt: {`; open the template once and read the default system and user prompts: they are what the model gets.
3. Observe again: `node bin/pdg.js observe gsc-demo`. Paste `.build/gsc-demo/observe/01-grouping-intro.txt`: touching fragments are now joined (`3%`, `-19.1% vs previous`) and cards behind the open date menu are gone.
4. Tuning loop: `node bin/pdg.js brief gsc-demo --scene dates-intro` (no examples any more; product line present), then `node bin/pdg.js narrate gsc-demo --samples 3 --dry-run` and paste the output. Try a different style in `demos/gsc-demo/demo.config.ts` (`ai: { style: 'caption' }`) and run it again.
5. Real run on a copy of your demo folder (so that nothing of yours changes): add `ai` hints to a few scenes, empty their narrations, run `node bin/pdg.js narrate <copy>` and look at `git diff`: only the narration arguments may have changed.
6. Tell me which style you want as the default for your demos.

If anything fails, send me the failing prompt number and the full output. After this gate comes the decision on scene proposals (`pdg propose`), built as lightly as you prefer: probably one command that writes an edits file for `pdg apply`, tuned by the same config settings (no evaluation structure).
