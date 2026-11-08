# prd-demo-gen — AI-4-fixes-1

**Why:** `pdg narrate gsc-demo` failed with `finish_reason=length, the answer was empty, 5904 chars of reasoning outside the answer`: the model was still thinking and ran out of tokens. Two things made this hard to fix: nothing shows which settings a command really uses (global config merged with the demo config), and the hint did not name the exact setting. `ai.maxChars` (the longest allowed narration, in characters) was raised to 16384 in the attempt to fix it, but the setting that limits the model's answer is `ai.narration.maxTokens`.

**What this plan adds**
1. `pdg config-show [section] [--demo <name>]`: prints the effective settings (global config merged with the demo config), API keys masked. Example: `pdg config-show ai.narration --demo gsc-demo`.
2. The thinking hint names the exact setting: `ai.narration` (for `llm-check`: `ai.<role>`), and says that `maxTokens` is not `ai.maxChars`.
3. A warning when `ai.maxChars` (or a style's `maxChars`) is above 1000: it is the longest narration in characters, not the model's token limit. It is shown by `brief`, `eval narration` and `narrate`.
4. `pdg narrate <demo> --rewrite`: also rewrites scenes that already have a narration, using the existing narration as the hint (scenes that have an `ai` option keep that hint). This is how your short manual narrations ("search pages", "top queries") become AI narrations without annotating every scene first. Review with `git diff`.
5. `pdg run <demo> --narrate`: runs `narrate` first (it writes the spec), then the normal pipeline: one command from annotated spec to video.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/stages/config-show.ts

**Context:** `showConfig` returns the effective settings as JSON text; every value whose key contains `apikey` (any case) is replaced by `***`. With `section` (a dotted path such as `ai.narration`) only that part is printed; an unknown path is an error. The config can be injected (tests); otherwise it is loaded like every stage does: global config merged with `demos/<demo>/demo.config.ts`.
**Target File:** `src/stages/config-show.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, /apikey/i.test(key) && typeof v === 'string' ? '***' : maskSecrets(v)]),
    );
  }
  return value;
}

export interface ShowConfigOptions {
  root?: string;
  demo?: string;
  config?: Config;
  section?: string;
}

export function showConfig(opts: ShowConfigOptions = {}): string {
  const config = opts.config ?? loadConfig(opts.root ?? process.cwd(), opts.demo);
  let value: unknown = maskSecrets(config);
  if (opts.section !== undefined) {
    for (const part of opts.section.split('.')) {
      if (typeof value !== 'object' || value === null || !(part in value)) {
        throw new Error(`no such setting: ${opts.section}`);
      }
      value = (value as Record<string, unknown>)[part];
    }
  }
  return JSON.stringify(value, null, 2);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/config-show.test.ts

**Context:** Tests for `showConfig`.
**Target File:** `tests/config-show.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { maskSecrets, showConfig } from '../src/stages/config-show';
import { resolveConfig } from '../src/schemas/index';

describe('showConfig', () => {
  it('masks API keys at every depth', () => {
    const config = resolveConfig({ tts: { apiKey: 'secret-1' }, ai: { narration: { apiKey: 'secret-2' } } });
    const text = showConfig({ config });
    expect(text).not.toContain('secret-1');
    expect(text).not.toContain('secret-2');
    expect(JSON.parse(text).ai.narration.apiKey).toBe('***');
    expect(JSON.parse(text).tts.apiKey).toBe('***');
    expect(maskSecrets({ a: [{ apiKey: 'x', other: 'y' }] })).toEqual({ a: [{ apiKey: '***', other: 'y' }] });
  });

  it('prints only the requested section', () => {
    const config = resolveConfig({ ai: { narration: { maxTokens: 2048, extra: { chat_template_kwargs: { enable_thinking: false } } } } });
    const section = JSON.parse(showConfig({ config, section: 'ai.narration' }));
    expect(section.maxTokens).toBe(2048);
    expect(section.extra).toEqual({ chat_template_kwargs: { enable_thinking: false } });
    expect(JSON.parse(showConfig({ config, section: 'ai.narration.maxTokens' }))).toBe(2048);
  });

  it('rejects an unknown section', () => {
    expect(() => showConfig({ config: resolveConfig({}), section: 'ai.nope' })).toThrow(/no such setting: ai\.nope/);
  });
});
```

**Verify:** `npx vitest run tests/config-show.test.ts` → `3 passed`.

---

## Prompt 3: src/ai/llm.ts

**Context:** The thinking hint names the setting. `ChatJsonOptions` gets `settingsPath` (for example `ai.narration`); the hint becomes: `Hint: the model probably spent its tokens thinking; set extra to { chat_template_kwargs: { enable_thinking: false } } and/or raise maxTokens in <settingsPath> (maxTokens is the model's answer limit, not ai.maxChars).` Without `settingsPath` it says `the role's settings`. Two edits.
**Target File:** `src/ai/llm.ts` (edit)

**Change 1:**
Identifier: inside `interface ChatJsonOptions<T>`, the line `  retries?: number;`
Instruction: add this line directly after it.
```ts
  settingsPath?: string;
```

**Change 2:**
Identifier: the string line that starts `      " Hint: the model probably spent its tokens thinking;` (the line after `hint =`, ending with `raise maxTokens.";`)
Instruction: replace that line with:
```ts
      ` Hint: the model probably spent its tokens thinking; set extra to { chat_template_kwargs: { enable_thinking: false } } and/or raise maxTokens in ${opts.settingsPath ?? "the role's settings"} (maxTokens is the model's answer limit, not ai.maxChars).`;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-llm-diagnostics.test.ts` → `4 passed`.

---

## Prompt 4: src/ai/narration.ts

**Context:** `generateNarration` accepts `settingsPath` and passes it on to `chatJson`. Everything else is as before. This replaces the whole file.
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
  settingsPath?: string;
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
    settingsPath: opts.settingsPath,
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
    settingsPath: 'ai.vision',
  });
  opts.cache?.set(key, result.value);
  return result.value;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-narration.test.ts` → `7 passed`.

---

## Prompt 5: src/stages/llm-check.ts

**Context:** `llm-check` names its role in the hint. One edit.
**Target File:** `src/stages/llm-check.ts` (edit)

**Change 1:**
Identifier: the line `  const result = await chatJson(client, { messages, schema: AnswerSchema, retries: settings.retries });`
Instruction: replace it with:
```ts
  const result = await chatJson(client, {
    messages,
    schema: AnswerSchema,
    retries: settings.retries,
    settingsPath: `ai.${role}`,
  });
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/llm-check.test.ts` → `7 passed`.

---

## Prompt 6: src/ai/brief.ts

**Context:** A warning when the character limit is very high. `limitWarning(config)` looks at the resolved style limit (`resolveStyle(config).maxChars`) and warns above 1000; `configWarnings` includes it. Two edits.
**Target File:** `src/ai/brief.ts` (edit)

**Change 1:**
Identifier: the line `export function configWarnings(config: Config): string[] {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
export function limitWarning(config: Config): string | null {
  const limit = resolveStyle(config).maxChars;
  if (limit <= 1000) return null;
  return `the longest narration is set to ${limit} characters (ai.maxChars or the style's maxChars); this is not the model's token limit, which is ai.narration.maxTokens`;
}
```

**Change 2:**
Identifier: the line `  return [productWarning(config), styleWarning(config)].filter((w): w is string => w !== null);`
Instruction: replace it with:
```ts
  return [productWarning(config), styleWarning(config), limitWarning(config)].filter((w): w is string => w !== null);
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-prompt-isolation.test.ts tests/ai-style.test.ts` → `8 passed`.

---

## Prompt 7: tests/ai-limit-warning.test.ts

**Context:** Test for the new warning.
**Target File:** `tests/ai-limit-warning.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { configWarnings, limitWarning } from '../src/ai/brief';
import { resolveConfig } from '../src/schemas/index';

describe('limitWarning', () => {
  it('warns when the narration limit is above 1000 characters, from ai.maxChars or from the style', () => {
    expect(limitWarning(resolveConfig({}))).toBeNull();
    expect(limitWarning(resolveConfig({ ai: { maxChars: 1000 } }))).toBeNull();
    expect(limitWarning(resolveConfig({ ai: { maxChars: 16384 } }))).toContain('16384 characters');
    expect(limitWarning(resolveConfig({ ai: { maxChars: 16384 } }))).toContain('ai.narration.maxTokens');
    const viaStyle = resolveConfig({ ai: { style: 'long', styles: { long: { text: 'Long.', maxChars: 5000 } } } });
    expect(limitWarning(viaStyle)).toContain('5000 characters');
    expect(configWarnings(resolveConfig({ ai: { title: 'GSC', maxChars: 16384 } }))).toHaveLength(1);
  });
});
```

**Verify:** `npx vitest run tests/ai-limit-warning.test.ts` → `1 passed`.

---

## Prompt 8: src/stages/narrate.ts

**Context:** Two changes to the narrate stage: (1) `rewrite`: scenes that already have a real narration (not missing, not `null`, not `TODO`) are rewritten too; their existing narration is the hint unless the scene has an `ai` option (then that hint is used); the row reason is `rewrite`; (2) the generator is told its settings path (`ai.narration`) for the thinking hint. Everything else is as before. This replaces the whole file.
**Target File:** `src/stages/narrate.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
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
  rewrite?: boolean;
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
    const rewrite = opts.rewrite === true && !empty;
    if (!forced && !rewrite && !(scene.ai !== null && empty)) {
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
    const reason = forced ? 'regenerate' : rewrite ? 'rewrite' : 'no narration yet';

    try {
      const evidence =
        rewrite && scene.ai === null && existing !== null ? { ...scene, ai: { hint: existing } } : scene;
      const brief = assembleBrief(config, evidence, i, scenes.length, previous);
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
          await generateNarration(client, brief, level, {
            retries: settings.retries,
            loadImage: opts.loadImage,
            settingsPath: 'ai.narration',
          }),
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
        reason,
        samples: results.map((r) => r.narration),
        attempts: first.attempts,
        soft: first.soft,
        error: null,
      });
    } catch (e) {
      rows.push({
        id: scene.id,
        status: 'failed',
        reason,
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

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/narrate.test.ts` → `10 passed`.

---

## Prompt 9: tests/narrate-rewrite.test.ts

**Context:** Tests for `rewrite`, with a spec of short manual narrations (`one` has no `ai` option, `two` has an `ai` option and a narration, `three` has a TODO narration and no `ai`).
**Target File:** `tests/narrate-rewrite.test.ts` (new)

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
import { narrateDemo } from '../src/stages/narrate';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', 'search pages');",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  "  await demo.scene('two', 'top queries', { ai: 'Show the most clicked queries' });",
  "  await page.getByRole('button', { name: 'Pay' }).click();",
  "  await demo.scene('three', 'TODO: later');",
  "  await page.getByRole('button', { name: 'Done' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return {
      content: JSON.stringify({ narration: `In part ${this.requests.length} we use the shop and watch it change.` }),
      completionTokens: 9,
    };
  }
}

function makeRoot(): { root: string; spec: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-rewrite-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  const spec = path.join(specDir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);

  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  const labels = ['one', 'two', 'three', 'end'];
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
    specHash: specHashOf(spec),
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [0, 1, 2, 3].map(state),
    scenes: [
      { id: 'one', order: 0, narration: 'search pages', caption: null, ai: null, before: 0, after: 1 },
      { id: 'two', order: 1, narration: 'top queries', caption: null, ai: { hint: 'Show the most clicked queries' }, before: 1, after: 2 },
      { id: 'three', order: 2, narration: 'TODO: later', caption: null, ai: null, before: 2, after: 3 },
    ],
  });
  return { root, spec };
}

const config = resolveConfig({});
const lastMessage = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('narrate --rewrite', () => {
  it('without rewrite nothing is touched', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, client: new FnClient() });
    expect(result.rows.map((r) => r.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });

  it('uses the existing narration as the hint, keeps an ai hint, and leaves a TODO scene without ai alone', async () => {
    const { root, spec } = makeRoot();
    const client = new FnClient();
    const result = await narrateDemo('demo-a', { root, config, rewrite: true, client });
    expect(result.rows.map((r) => [r.id, r.status, r.reason])).toEqual([
      ['one', 'written', 'rewrite'],
      ['two', 'written', 'rewrite'],
      ['three', 'skipped', 'no ai option'],
    ]);
    expect(lastMessage(client.requests[0])).toContain('Goal: search pages');
    expect(lastMessage(client.requests[1])).toContain('Goal: Show the most clicked queries');
    const lines = fs.readFileSync(spec, 'utf8').split('\n');
    expect(lines.find((l) => l.includes("scene('one'"))).toBe(
      "  await demo.scene('one', 'In part 1 we use the shop and watch it change.');",
    );
    expect(lines.find((l) => l.includes("scene('two'"))).toBe(
      "  await demo.scene('two', 'In part 2 we use the shop and watch it change.', { ai: 'Show the most clicked queries' });",
    );
    expect(lines.find((l) => l.includes("scene('three'"))).toBe("  await demo.scene('three', 'TODO: later');");
  });

  it('a rewrite dry run writes nothing', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, rewrite: true, dryRun: true, client: new FnClient() });
    expect(result.rows.slice(0, 2).map((r) => r.status)).toEqual(['dry-run', 'dry-run']);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });
});
```

**Verify:** `npx vitest run tests/narrate-rewrite.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 10: src/cli.ts

**Context:** Add `config-show`, `narrate --rewrite` and `run --narrate`. Seven edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { formatNarrate, narrateDemo } from './stages/narrate';`
Instruction: add this line directly after it.
```ts
import { showConfig } from './stages/config-show';
```

**Change 2:**
Identifier: the line `  .option('--regenerate <ids>', 'also (re)write these scenes, comma separated')`
Instruction: add this line directly after it.
```ts
  .option('--rewrite', 'also rewrite scenes that already have a narration, using it as the hint')
```

**Change 3:**
Identifier: the line `      options: { level?: string; dryRun?: boolean; samples: string; regenerate?: string },`
Instruction: replace it with:
```ts
      options: { level?: string; dryRun?: boolean; samples: string; regenerate?: string; rewrite?: boolean },
```

**Change 4:**
Identifier: the line `        regenerate: options.regenerate === undefined ? [] : options.regenerate.split(',').map((s) => s.trim()),`
Instruction: add this line directly after it.
```ts
        rewrite: options.rewrite,
```

**Change 5:**
Identifier: the line `  .option('--headed', 'show the browser while recording')`
Instruction: add this line directly after it.
```ts
  .option('--narrate', 'write narration for scenes with an ai option first (pdg narrate), then run the pipeline')
```

**Change 6:**
Identifier: the line `      options: { from?: string; to?: string; force?: boolean; mock?: boolean; draft?: boolean; headed?: boolean },`
Instruction: replace it with:
```ts
      options: {
        from?: string;
        to?: string;
        force?: boolean;
        mock?: boolean;
        draft?: boolean;
        headed?: boolean;
        narrate?: boolean;
      },
```

**Change 7:**
Identifier: the line ``      appendLog(dir, `--- run ${new Date().toISOString()} ---`);``
Instruction: add this line directly after it.
```ts
      if (options.narrate) log(formatNarrate(await narrateDemo(demo, { log })));
```

**Change 8:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('config-show [section]')
  .description('print the effective settings of a demo (global config merged with its demo config), API keys masked')
  .option('--demo <name>', 'merge demos/<name>/demo.config.ts')
  .action((section: string | undefined, options: { demo?: string }) => {
    console.log(showConfig({ demo: options.demo, section }));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js config-show ai.narration --demo gsc-demo
node bin/pdg.js run --help
```
Expected: `tsc` no output; `config-show` prints the effective `ai.narration` settings as JSON (with `extra` and `maxTokens`); the `run` help lists `--narrate`.

---

## Prompt 11: docs/ai.md

**Context:** Troubleshooting and the new options. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the paragraph that starts `A scene is filled in when it has an` (the last paragraph of the `pdg narrate` section)
Instruction: add this block directly after that paragraph (leave a blank line between).
````markdown
More options: `--rewrite` also rewrites scenes that already have a narration, using it as the hint (scenes with an `ai` option keep their hint), so short manual narrations can be upgraded without annotating every scene. `pdg run <demo> --narrate` runs `narrate` first and then the whole pipeline.

## Troubleshooting

- `node bin/pdg.js config-show ai.narration --demo <demo>` prints the settings the AI steps really use (the global config merged with the demo config, API keys masked). Check `extra` and `maxTokens` there.
- "the model probably spent its tokens thinking": the model thinks before it answers and the answer limit ran out. Set `ai.narration.extra` to `{ chat_template_kwargs: { enable_thinking: false } }` and keep `ai.narration.maxTokens` large (for example 2048). `maxTokens` is the limit of the model's answer in tokens; `ai.maxChars` is only the longest allowed narration in characters and should stay small (a few hundred).
- A warning that names `ai.title` and `ai.description`: the model does not know what the product is; set them.
````

**Verify:** `grep -n "Troubleshooting" docs/ai.md` shows the heading.

---

## Review gate (human)

1. `npm run check`: all tests pass. If AI-4 is applied, the totals are 77 test files and 431 tests (424 + 3 + 1 + 3).
2. First fix your settings (this is what failed). In `pdg.config.ts` (or the demo config) make sure this exists, and remove `maxChars: 16384` from the demo config:
```ts
ai: {
  narration: { maxTokens: 2048, extra: { chat_template_kwargs: { enable_thinking: false } } },
},
```
3. `node bin/pdg.js config-show ai.narration --demo gsc-demo`: paste it. It must show `maxTokens` 2048 and the `enable_thinking: false` extra.
4. Narrate your demo end to end (from your short manual narrations):
```
node bin/pdg.js narrate gsc-demo --rewrite --dry-run
node bin/pdg.js narrate gsc-demo --rewrite --samples 3
git diff --stat
node bin/pdg.js narrate gsc-demo --rewrite
node bin/pdg.js run gsc-demo --draft
```
   or in one go once the dry run looks right: `node bin/pdg.js run gsc-demo --narrate --draft`.
5. Paste the `--samples 3` output and tell me what you think of the narrations.
