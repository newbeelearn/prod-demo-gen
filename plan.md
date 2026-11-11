# prd-demo-gen — AI-4-fixes-2

**What your `narrate --rewrite --samples 3` output showed (besides "it works now")**
1. **Sentences are cut in the middle** ("... for your 8", "... without scrolling through every单一"). Cause: the tool sent the length limit to the server as a JSON schema `maxLength: 220`; the server turns it into a grammar that forbids a 221st character, so the string is cut where it happens to be. Nothing flagged it. Fix: the server-side limit is now twice `maxChars` (only a safety net against runaway text); the real limit is checked by the tool, and an answer that is too long is sent back to the model together with the length it had ("too long (270 characters, at most 220)"), so the model learns to shorten it.
2. **A stray Chinese word** (`单一`) in an English narration. New hard rule: a narration that mixes English with characters of another script (CJK, Hangul, Cyrillic, Arabic, Devanagari, Thai) is rejected and sent back.
3. New hard rule: a narration has to end with `.`, `!` or `?` (a closing quote or bracket may follow), which catches any cut-off text.
4. **You cannot see what the model is thinking.** The tool only counted the reasoning characters. Now the reasoning text is kept (from the server's `reasoning_content`/`reasoning` field and from `<think>` blocks), shown by `pdg narrate --show-reasoning` and `pdg llm-check`, shown in the error message when an answer fails (the last 200 characters), and saved in `ai-history.jsonl`. `pdg narrate --thinking [tokens]` switches thinking ON for one run (answer limit 8192 tokens unless you give a number, timeout at least 10 minutes) and shows the reasoning, so that you can see why the model understood a scene the way it did. It is slow (at about 14 tokens per second a long reasoning takes minutes), so use it on one scene: `pdg narrate gsc-demo --regenerate pages-intro --thinking --dry-run`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve". Keep strings that are built from two pieces (`'<' + 'think>'`) exactly as written.
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/ai/llm.ts

**Context:** Same client and helpers as before (including `settingsPath` of the previous fix), with the reasoning text:
- `ChatResponse.reasoning`: the text of `message.reasoning_content` or `message.reasoning` when the server sends one.
- `splitThinking(text)` returns `{ answer, thinking }` (all think blocks, also an unterminated last one); `stripThinking` is `splitThinking(text).answer`.
- `chatJson` collects the reasoning of every attempt (server field plus think blocks) and returns it as `reasoning` (`''` when there is none; with more than one attempt each part starts with `--- attempt N ---`); `reasoningChars` now also counts think blocks inside the answer; a failure message adds `the last reasoning ends with "..."` (last 200 characters); `LlmAnswerError` carries `reasoning`.
This replaces the whole file.
**Target File:** `src/ai/llm.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { z } from 'zod';
import type { Config } from '../schemas/index';

export type LlmSettings = Config['ai']['narration'];
export type JsonMode = LlmSettings['jsonMode'];

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'input_audio'; input_audio: { data: string; format: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface ChatRequest {
  messages: ChatMessage[];
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  temperature?: number;
  maxTokens?: number;
}

export interface ChatResponse {
  content: string;
  promptTokens?: number;
  completionTokens?: number;
  finishReason?: string;
  reasoningChars?: number;
  reasoning?: string;
}

export interface LlmClient {
  chat(req: ChatRequest): Promise<ChatResponse>;
}

function parseChatResponse(text: string, url: string): ChatResponse {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`LLM response from ${url} is not JSON: ${text.slice(0, 200)}`);
  }
  const choice = json?.choices?.[0];
  const raw = choice?.message?.content;
  const content =
    typeof raw === 'string'
      ? raw
      : Array.isArray(raw)
        ? raw.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
        : '';
  const reasoning = choice?.message?.reasoning_content ?? choice?.message?.reasoning;
  return {
    content,
    promptTokens: json?.usage?.prompt_tokens,
    completionTokens: json?.usage?.completion_tokens,
    finishReason: choice?.finish_reason,
    reasoningChars: typeof reasoning === 'string' ? reasoning.length : undefined,
    reasoning: typeof reasoning === 'string' ? reasoning : undefined,
  };
}

export class OpenAiChatClient implements LlmClient {
  private readonly settings: LlmSettings;
  private readonly baseURL: string;
  private readonly backoffMs: number;
  private mode: JsonMode;

  constructor(settings: LlmSettings, backoffMs: number = 500) {
    this.settings = settings;
    this.baseURL = settings.baseURL.replace(/\/+$/, '');
    this.backoffMs = backoffMs;
    this.mode = settings.jsonMode;
  }

  currentMode(): JsonMode {
    return this.mode;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const url = `${this.baseURL}/chat/completions`;
    for (;;) {
      const res = await this.post(url, this.body(req));
      if (res.status === 400 && req.jsonSchema !== undefined && this.mode !== 'none') {
        this.mode = this.mode === 'json_schema' ? 'json_object' : 'none';
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`LLM request to ${url} failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
      }
      return parseChatResponse(res.text, url);
    }
  }

  private body(req: ChatRequest): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.settings.model,
      messages: req.messages,
      temperature: req.temperature ?? this.settings.temperature,
      max_tokens: req.maxTokens ?? this.settings.maxTokens,
      stream: false,
    };
    if (req.jsonSchema !== undefined) {
      if (this.mode === 'json_schema') {
        body.response_format = {
          type: 'json_schema',
          json_schema: { name: req.jsonSchema.name, strict: true, schema: req.jsonSchema.schema },
        };
      } else if (this.mode === 'json_object') {
        body.response_format = { type: 'json_object' };
      }
    }
    return { ...body, ...this.settings.extra };
  }

  private async post(url: string, body: Record<string, unknown>): Promise<{ status: number; text: string }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.settings.apiKey) headers['Authorization'] = `Bearer ${this.settings.apiKey}`;
    let lastError = new Error('LLM request failed');
    for (let attempt = 0; attempt <= 2; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.backoffMs * 2 ** (attempt - 1)));
      }
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.settings.timeoutMs),
        });
        const text = await res.text();
        if (res.status >= 500) {
          lastError = new Error(`LLM request to ${url} failed: HTTP ${res.status} ${text.slice(0, 200)}`);
          continue;
        }
        return { status: res.status, text };
      } catch (e) {
        lastError = new Error(`LLM request to ${url} failed: ${(e as Error).message}`);
      }
    }
    throw lastError;
  }
}

const THINK_OPEN = '<' + 'think>';
const THINK_CLOSE = '<' + '/think>';

export function splitThinking(text: string): { answer: string; thinking: string } {
  let answer = text;
  const thoughts: string[] = [];
  for (;;) {
    const start = answer.indexOf(THINK_OPEN);
    if (start < 0) break;
    const end = answer.indexOf(THINK_CLOSE, start + THINK_OPEN.length);
    if (end < 0) {
      thoughts.push(answer.slice(start + THINK_OPEN.length).trim());
      answer = answer.slice(0, start);
      break;
    }
    thoughts.push(answer.slice(start + THINK_OPEN.length, end).trim());
    answer = answer.slice(0, start) + answer.slice(end + THINK_CLOSE.length);
  }
  return { answer: answer.trim(), thinking: thoughts.filter((t) => t !== '').join('\n\n') };
}

export function stripThinking(text: string): string {
  return splitThinking(text).answer;
}

export function extractJson(text: string): unknown {
  let candidate = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(candidate);
  if (fenced) candidate = fenced[1];
  try {
    return JSON.parse(candidate);
  } catch {
    // fall through to the brace search
  }
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
  throw new Error('no JSON object found in the answer');
}

export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _unused, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}

export class LlmAnswerError extends Error {
  readonly raw: string;
  readonly reasoning: string;
  constructor(message: string, raw: string, reasoning: string = '') {
    super(message);
    this.name = 'LlmAnswerError';
    this.raw = raw;
    this.reasoning = reasoning;
  }
}

export interface ChatJsonOptions<T> {
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  jsonSchema?: Record<string, unknown>;
  name?: string;
  retries?: number;
  settingsPath?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatJsonResult<T> {
  value: T;
  attempts: number;
  raw: string;
  promptTokens: number;
  completionTokens: number;
  reasoningChars: number;
  reasoning: string;
}

function joinReasoning(parts: string[]): string {
  if (parts.length === 1) return parts[0];
  return parts
    .map((part, i) => ({ part, i }))
    .filter((x) => x.part !== '')
    .map((x) => `--- attempt ${x.i + 1} ---\n${x.part}`)
    .join('\n\n');
}

export async function chatJson<T>(client: LlmClient, opts: ChatJsonOptions<T>): Promise<ChatJsonResult<T>> {
  const retries = opts.retries ?? 2;
  const messages: ChatMessage[] = [...opts.messages];
  const jsonSchema = opts.jsonSchema ?? toJsonSchema(opts.schema);
  let promptTokens = 0;
  let completionTokens = 0;
  let reasoningChars = 0;
  let lastProblem = '';
  let lastRaw = '';
  let lastFinish: string | undefined;
  let lastReasoning = '';
  const reasoningByAttempt: string[] = [];

  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    const res = await client.chat({
      messages: [...messages],
      jsonSchema: { name: opts.name ?? 'result', schema: jsonSchema },
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
    });
    promptTokens += res.promptTokens ?? 0;
    completionTokens += res.completionTokens ?? 0;
    lastRaw = res.content;
    lastFinish = res.finishReason;
    const split = splitThinking(res.content);
    lastReasoning = [res.reasoning ?? '', split.thinking].filter((p) => p !== '').join('\n\n');
    reasoningByAttempt.push(lastReasoning);
    reasoningChars += (res.reasoningChars ?? 0) + split.thinking.length;
    const text = split.answer;

    let problem: string;
    try {
      const parsed = opts.schema.safeParse(extractJson(text));
      if (parsed.success) {
        return {
          value: parsed.data,
          attempts: attempt,
          raw: res.content,
          promptTokens,
          completionTokens,
          reasoningChars,
          reasoning: joinReasoning(reasoningByAttempt),
        };
      }
      problem = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    } catch (e) {
      problem = (e as Error).message;
    }
    lastProblem = problem;
    messages.push(
      { role: 'assistant', content: text === '' ? '(empty answer)' : text },
      {
        role: 'user',
        content: `Your answer was not valid: ${problem}. Answer again with only a JSON object that matches the schema.`,
      },
    );
  }

  const answer = stripThinking(lastRaw);
  const diagnostics = [
    `finish_reason=${lastFinish ?? 'unknown'}`,
    answer === '' ? 'the answer was empty' : `answer starts with ${JSON.stringify(answer.slice(0, 100))}`,
  ];
  if (reasoningChars > 0) diagnostics.push(`${reasoningChars} chars of reasoning outside the answer`);
  if (lastReasoning !== '') diagnostics.push(`the last reasoning ends with ${JSON.stringify(lastReasoning.slice(-200))}`);
  let hint = '';
  if (answer === '' && (lastFinish === 'length' || reasoningChars > 0)) {
    hint = ` Hint: the model probably spent its tokens thinking; set extra to { chat_template_kwargs: { enable_thinking: false } } and/or raise maxTokens in ${opts.settingsPath ?? "the role's settings"} (maxTokens is the model's answer limit, not ai.maxChars).`;
  } else if (answer === '') {
    hint = ' Hint: the server returned no text; check the server log and try jsonMode "none".';
  }
  throw new LlmAnswerError(
    `the model did not give a valid answer after ${retries + 1} attempts: ${lastProblem} (${diagnostics.join(', ')}).${hint}`,
    lastRaw,
    joinReasoning(reasoningByAttempt),
  );
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-llm-client.test.ts tests/ai-llm-json.test.ts tests/ai-llm-diagnostics.test.ts` → `18 passed`.

---

## Prompt 2: tests/ai-llm-reasoning.test.ts

**Context:** Tests for the reasoning text.
**Target File:** `tests/ai-llm-reasoning.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import {
  OpenAiChatClient,
  chatJson,
  splitThinking,
  type ChatRequest,
  type ChatResponse,
  type LlmClient,
} from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

const OPEN = '<' + 'think>';
const CLOSE = '<' + '/think>';

class ScriptedClient implements LlmClient {
  private answers: ChatResponse[];
  constructor(answers: ChatResponse[]) {
    this.answers = [...answers];
  }
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    return this.answers.shift() as ChatResponse;
  }
}

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function startServer(message: Record<string, unknown>): Promise<string> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }], usage: {} }));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

const schema = z.object({ n: z.number() });
const messages = [{ role: 'user' as const, content: 'give n' }];

describe('splitThinking', () => {
  it('separates the answer from every think block, also an unterminated last one', () => {
    expect(splitThinking(`${OPEN}first${CLOSE}{"n":1}${OPEN}second${CLOSE}`)).toEqual({
      answer: '{"n":1}',
      thinking: 'first\n\nsecond',
    });
    expect(splitThinking(`{"n":1}${OPEN}never finished`)).toEqual({ answer: '{"n":1}', thinking: 'never finished' });
    expect(splitThinking('  plain  ')).toEqual({ answer: 'plain', thinking: '' });
  });
});

describe('reasoning text', () => {
  it('the client returns the text of reasoning_content and of reasoning', async () => {
    for (const field of ['reasoning_content', 'reasoning']) {
      const baseURL = await startServer({ content: '{"n":1}', [field]: 'because of the goal' });
      const settings = resolveConfig({ ai: { narration: { baseURL } } }).ai.narration;
      const answer = await new OpenAiChatClient(settings, 1).chat({ messages });
      expect(answer.reasoning).toBe('because of the goal');
      expect(answer.reasoningChars).toBe(19);
    }
  });

  it('chatJson returns the reasoning, labelled by attempt when there was more than one', async () => {
    const single = await chatJson(new ScriptedClient([{ content: '{"n":1}', reasoning: 'only' }]), { messages, schema });
    expect(single.reasoning).toBe('only');
    const twice = await chatJson(
      new ScriptedClient([{ content: `${OPEN}first${CLOSE}nope` }, { content: '{"n":1}', reasoning: 'second' }]),
      { messages, schema },
    );
    expect(twice.attempts).toBe(2);
    expect(twice.reasoning).toBe('--- attempt 1 ---\nfirst\n\n--- attempt 2 ---\nsecond');
    const none = await chatJson(new ScriptedClient([{ content: '{"n":1}' }]), { messages, schema });
    expect(none.reasoning).toBe('');
  });

  it('a failure shows the end of the last reasoning', async () => {
    const stuck: ChatResponse = {
      content: '',
      finishReason: 'length',
      reasoningChars: 44,
      reasoning: 'I should write about the date range and then',
    };
    const error = await chatJson(new ScriptedClient([stuck, stuck, stuck]), {
      messages,
      schema,
      settingsPath: 'ai.narration',
    }).catch((e) => e);
    expect(error.message).toContain('the last reasoning ends with "I should write about the date range and then"');
    expect(error.message).toContain('in ai.narration');
    expect(error.reasoning).toContain('--- attempt 3 ---');
  });
});
```

**Verify:** `npx vitest run tests/ai-llm-reasoning.test.ts` → `4 passed`.

---

## Prompt 3: src/ai/narration.ts

**Context:** (1) The schema sent to the server limits the narration to `2 * maxChars` characters (a safety net) instead of `maxChars`, so that text is not cut in the middle of a sentence; the tool's own hard rule still enforces `maxChars` and asks again. (2) `GeneratedNarration` has `reasoning` (text, `''` when none). Everything else is as before. This replaces the whole file.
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
  reasoning: string;
}

export async function generateNarration(
  client: LlmClient,
  brief: Brief,
  level: Level,
  opts: GenerateOptions = {},
): Promise<GeneratedNarration> {
  const forServer = z.object({ narration: z.string().min(brief.minChars).max(brief.maxChars * 2) });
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
    reasoning: result.reasoning,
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

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: tests/ai-narration.test.ts

**Context:** The test "sends a JSON schema with the length limits" now expects `maxLength` 440 (twice `maxChars` 220).
**Target File:** `tests/ai-narration.test.ts` (edit)

**Change 1:**
Identifier: the line `      maxLength: 220,`
Instruction: replace it with:
```ts
      maxLength: 440,
```

**Verify:** `npx vitest run tests/ai-narration.test.ts` → `7 passed`.

---

## Prompt 5: src/ai/checks.ts

**Context:** Two new hard rules in `hardProblems`, inserted right after the placeholders rule: the narration must end with `.`, `!` or `?` (optionally followed by a closing quote or bracket), and it must not mix Latin letters with characters of another script (Cyrillic, Arabic/Hebrew, Devanagari, Thai, Hangul, kana, CJK).
**Target File:** `src/ai/checks.ts` (edit)

**Change 1:**
Identifier: the line `  if (/todo|lorem ipsum|\.\.\./i.test(t)) problems.push('must not contain placeholders');`
Instruction: add these lines directly after it.
```ts
  if (!/[.!?]["')\u201D\u2019]?$/.test(t)) problems.push('must end with a complete sentence (it ends without . ! or ?)');
  if (
    /[A-Za-z]/.test(t) &&
    /[\u0400-\u04FF\u0590-\u06FF\u0900-\u097F\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(t)
  ) {
    problems.push('mixes English with characters of another script');
  }
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-checks.test.ts tests/ai-narration.test.ts tests/ai-eval.test.ts tests/narrate.test.ts` → all pass (the test narrations all end with a period).

---

## Prompt 6: tests/ai-checks-rules.test.ts

**Context:** Tests for the two new hard rules.
**Target File:** `tests/ai-checks-rules.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { hardProblems } from '../src/ai/checks';

const rules = { minChars: 30, maxChars: 220 };

describe('end of the narration', () => {
  it('flags text that stops in the middle of a sentence', () => {
    const cut = 'You see the data grouped by weeks, which helps you compare it with the noise of daily spikes. It';
    expect(hardProblems(cut, rules)).toContain('must end with a complete sentence (it ends without . ! or ?)');
  });

  it('accepts a sentence that ends with . ! ? or a closing quote', () => {
    for (const ok of [
      'We open the report and look at the numbers.',
      'We open the report and look at the numbers!',
      'Why does the number change when we group by week?',
      'We call this view "the weekly report."',
    ]) {
      expect(hardProblems(ok, rules)).toEqual([]);
    }
  });
});

describe('scripts', () => {
  it('flags English mixed with characters of another script', () => {
    const mixed = 'You see the filter appear, giving you a new way to sort by every\u5355\u4e00 region.';
    expect(hardProblems(mixed, rules)).toContain('mixes English with characters of another script');
    const cyrillic = 'You see the filter appear and the \u0444\u0438\u043b\u044c\u0442\u0440 narrows the table.';
    expect(hardProblems(cyrillic, rules)).toContain('mixes English with characters of another script');
  });

  it('does not flag English or text without any Latin letters', () => {
    expect(hardProblems('We open the report and look at the numbers.', rules).join(' ')).not.toContain('mixes');
    expect(hardProblems('\u6211\u4eec\u770b\u5230\u65e5\u671f\u8303\u56f4\u5df2\u7ecf\u66f4\u65b0\u3002', rules).join(' ')).not.toContain('mixes');
  });
});
```

**Verify:** `npx vitest run tests/ai-checks-rules.test.ts` → `4 passed`.

---

## Prompt 7: src/stages/narrate.ts

**Context:** Reasoning and the thinking switch. Changes:
- `NarrateRow.reasoning` (optional array, one entry per sample).
- `thinkingSettings(settings, tokens)` returns the narration settings for a thinking run: `maxTokens` = tokens, `timeoutMs` at least 600000, and `extra.chat_template_kwargs.enable_thinking = true` while every other `extra` key is kept.
- `NarrateOptions.thinking` (tokens): the client of the run uses those settings.
- The history file also stores `reasoning` (first 4000 characters) and `thinking` (true when `--thinking` was used).
- `formatNarrate(result, { showReasoning })` prints `thinking:` lines after each narration when asked.
Everything else is as before (including `--rewrite`). This replaces the whole file.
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
  thinking?: number;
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
  reasoning?: string[];
}

export interface NarrateResult {
  rows: NarrateRow[];
  observed: boolean;
  warnings: string[];
}

export function thinkingSettings(settings: Config['ai']['narration'], tokens: number): Config['ai']['narration'] {
  const extra = settings.extra as Record<string, unknown>;
  const kwargs = (
    typeof extra.chat_template_kwargs === 'object' && extra.chat_template_kwargs !== null ? extra.chat_template_kwargs : {}
  ) as Record<string, unknown>;
  return {
    ...settings,
    maxTokens: tokens,
    timeoutMs: Math.max(settings.timeoutMs, 600_000),
    extra: { ...extra, chat_template_kwargs: { ...kwargs, enable_thinking: true } },
  };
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

  const settings = opts.thinking !== undefined ? thinkingSettings(config.ai.narration, opts.thinking) : config.ai.narration;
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
            thinking: opts.thinking !== undefined,
            reasoning: r.reasoning.slice(0, 4000),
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
        reasoning: results.map((r) => r.reasoning),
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

export function formatNarrate(result: NarrateResult, opts: { showReasoning?: boolean } = {}): string {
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
    if (opts.showReasoning === true && r.reasoning !== undefined) {
      r.reasoning.forEach((text, i) => {
        if (text === '') return;
        const label = r.reasoning !== undefined && r.reasoning.length > 1 ? `thinking ${i + 1}` : 'thinking';
        lines.push(`    ${label}: ${text.split('\n').join('\n      ')}`);
      });
    }
  }
  const written = result.rows.filter((r) => r.status === 'written').length;
  if (written > 0) {
    lines.push('', `${written} narration${written === 1 ? '' : 's'} written into the spec; review with git diff.`);
  }
  return lines.join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/narrate.test.ts tests/narrate-rewrite.test.ts` → `13 passed`.

---

## Prompt 8: tests/narrate-reasoning.test.ts

**Context:** Tests for the reasoning rows, the printed reasoning, `thinkingSettings` and the history.
**Target File:** `tests/narrate-reasoning.test.ts` (new)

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
import { formatNarrate, narrateDemo, thinkingSettings } from '../src/stages/narrate';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', null, { ai: 'Show the shop' });",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class ReasoningClient implements LlmClient {
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    return {
      content: JSON.stringify({ narration: 'We open the shop and look around.' }),
      reasoning: 'The goal is to show the shop, so I describe the shop.',
      completionTokens: 9,
    };
  }
}

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-reason-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  const spec = path.join(specDir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'observe', '00-one.txt'), 'Shop\nAdd');
  fs.writeFileSync(path.join(dir, 'observe', '01-end.txt'), 'Shop\nAdded');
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
    specHash: specHashOf(spec),
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'end', '01-end')],
    scenes: [{ id: 'one', order: 0, narration: null, caption: null, ai: { hint: 'Show the shop' }, before: 0, after: 1 }],
  });
  return root;
}

const config = resolveConfig({});

describe('reasoning in narrate', () => {
  it('the rows carry the reasoning of every sample', async () => {
    const result = await narrateDemo('demo-a', { root: makeRoot(), config, samples: 2, client: new ReasoningClient() });
    expect(result.rows[0].reasoning).toEqual([
      'The goal is to show the shop, so I describe the shop.',
      'The goal is to show the shop, so I describe the shop.',
    ]);
  });

  it('prints the reasoning only when asked', async () => {
    const result = await narrateDemo('demo-a', { root: makeRoot(), config, dryRun: true, client: new ReasoningClient() });
    expect(formatNarrate(result)).not.toContain('thinking');
    expect(formatNarrate(result, { showReasoning: true })).toContain(
      '    thinking: The goal is to show the shop, so I describe the shop.',
    );
  });

  it('the history file keeps the reasoning', async () => {
    const root = makeRoot();
    await narrateDemo('demo-a', { root, config, dryRun: true, client: new ReasoningClient() });
    const line = JSON.parse(
      fs.readFileSync(path.join(buildDir('demo-a', root), 'ai-history.jsonl'), 'utf8').trim().split('\n')[0],
    );
    expect(line.reasoning).toBe('The goal is to show the shop, so I describe the shop.');
    expect(line.thinking).toBe(false);
  });
});

describe('thinkingSettings', () => {
  it('turns thinking on with a bigger answer limit and a longer timeout and keeps the other extra fields', () => {
    const base = resolveConfig({
      ai: { narration: { maxTokens: 1024, extra: { top_k: 20, chat_template_kwargs: { enable_thinking: false, other: 1 } } } },
    }).ai.narration;
    const settings = thinkingSettings(base, 8192);
    expect(settings.maxTokens).toBe(8192);
    expect(settings.timeoutMs).toBe(600000);
    expect(settings.extra).toEqual({ top_k: 20, chat_template_kwargs: { enable_thinking: true, other: 1 } });
    expect(base.extra).toEqual({ top_k: 20, chat_template_kwargs: { enable_thinking: false, other: 1 } });
  });
});
```

**Verify:** `npx vitest run tests/narrate-reasoning.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 9: src/stages/llm-check.ts

**Context:** `llm-check` also shows the reasoning (first 300 characters). Three edits.
**Target File:** `src/stages/llm-check.ts` (edit)

**Change 1:**
Identifier: inside `interface LlmCheckResult`, the line `  reasoningChars?: number;`
Instruction: add this line directly after it.
```ts
  reasoning?: string;
```

**Change 2:**
Identifier: the line `    reasoningChars: result.reasoningChars,`
Instruction: add this line directly after it.
```ts
    reasoning: result.reasoning === '' ? undefined : result.reasoning,
```

**Change 3:**
Identifier: the line ``    `  thinking:    ${thinking}`,`` (inside `formatLlmCheck`)
Instruction: replace it with these two lines.
```ts
    `  thinking:    ${thinking}`,
    ...(r.reasoning ? [`  reasoning:   ${JSON.stringify(r.reasoning.slice(0, 300))}${r.reasoning.length > 300 ? ' ...' : ''}`] : []),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/llm-check.test.ts` → `7 passed`.

---

## Prompt 10: src/cli.ts

**Context:** `narrate --show-reasoning` and `narrate --thinking [tokens]`. Five edits.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `  .option('--rewrite', 'also rewrite scenes that already have a narration, using it as the hint')`
Instruction: add these two lines directly after it.
```ts
  .option('--show-reasoning', 'print the reasoning of the model (only when it thinks)')
  .option('--thinking [tokens]', 'let the model think in this run (answer limit in tokens, default 8192) and show its reasoning; slow')
```

**Change 2:**
Identifier: the line `      options: { level?: string; dryRun?: boolean; samples: string; regenerate?: string; rewrite?: boolean },`
Instruction: replace it with:
```ts
      options: {
        level?: string;
        dryRun?: boolean;
        samples: string;
        regenerate?: string;
        rewrite?: boolean;
        showReasoning?: boolean;
        thinking?: string | boolean;
      },
```

**Change 3:**
Identifier: the line `      if (!Number.isInteger(samples) || samples < 1) throw new Error('--samples must be a positive integer');`
Instruction: add these three lines directly after it.
```ts
      const thinkingTokens =
        options.thinking === undefined ? undefined : options.thinking === true ? 8192 : Number.parseInt(options.thinking, 10);
      if (thinkingTokens !== undefined && !(thinkingTokens > 0)) throw new Error('--thinking must be a number of tokens');
```

**Change 4:**
Identifier: the line `        rewrite: options.rewrite,`
Instruction: add this line directly after it.
```ts
        thinking: thinkingTokens,
```

**Change 5:**
Identifier: the line `      console.log(formatNarrate(result));`
Instruction: replace it with:
```ts
      console.log(formatNarrate(result, { showReasoning: options.showReasoning === true || thinkingTokens !== undefined }));
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js narrate --help
```
Expected: `tsc` no output; the help lists `--show-reasoning` and `--thinking [tokens]`.

---

## Prompt 11: docs/ai.md

**Context:** Document how to see what the model thinks. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the bullet line that starts `- A warning that names` (the last line of the Troubleshooting section)
Instruction: add this block directly after it (leave a blank line between).
````markdown
## Seeing what the model thinks

```
node bin/pdg.js narrate <demo> --regenerate <scene> --thinking --dry-run   # thinking ON for this run (slow), prints the reasoning
node bin/pdg.js narrate <demo> --show-reasoning --dry-run                  # prints the reasoning when your settings let the model think
node bin/pdg.js brief <demo> --scene <scene>                               # the exact messages the model gets
```

`--thinking [tokens]` switches thinking on for one run (answer limit 8192 tokens unless you give a number, timeout at least ten minutes) and prints the reasoning: it shows how the model understood the scene, which is usually the fastest way to find what is missing or misleading in the prompt. On a CPU it takes minutes for one scene, so use it on one scene. The reasoning is also saved in `.build/<demo>/ai-history.jsonl`, and `pdg llm-check` prints the start of it. When an answer fails, the error shows the end of the reasoning.

The tool rejects (and asks the model again about) narrations that are too long or too short, are not one plain paragraph, do not end with `.`, `!` or `?`, mix English with characters of another script, or mention selectors and code. The limit sent to the server is twice `maxChars`, so text is never cut in the middle of a sentence.
````

**Verify:** `grep -n "Seeing what the model thinks" docs/ai.md` shows the heading.

---

## Review gate (human)

1. `npm run check`: all tests pass. If AI-4-fixes-1 is applied, the totals are 80 test files and 442 tests (431 + 4 + 3 + 4).
2. `node bin/pdg.js narrate gsc-demo --rewrite --samples 3`: the narrations must no longer be cut in the middle, and no stray foreign characters. Some scenes may now take more attempts (the first answer too long); that is the tool asking again.
3. One scene with thinking: `node bin/pdg.js narrate gsc-demo --regenerate pages-intro --thinking --dry-run`. Paste the output (the reasoning shows how the model reads the scene).
4. Prompt tuning in the config, using what the samples showed. Your narrations all start with "You see", the model invents things (a URL box, a CSV upload), and it does not hold on to the goal. Things to try in `demos/gsc-demo/demo.config.ts` (copy the default `prompt.system` from `node bin/pdg.js config-docs --template` and add lines like these before the "Answer with a JSON object" line):
```
'- Start each narration with a different word than the previous one. Never start with "You see".',
'- The Goal line says what this scene is about. Write about the goal, using only the steps and the page text. If something is not in them, do not mention it.',
```
   and try `temperature: 0.1` in `ai.narration`, and `--level hint` (without the page text) to compare: `node bin/pdg.js narrate gsc-demo --rewrite --samples 3 --level hint`.
5. Tell me what the reasoning showed; if the model misreads the steps themselves (it said "type in a URL" for a search box), the step summaries may need to be clearer for that kind of statement, and I will improve them.
