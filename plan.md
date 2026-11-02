# prd-demo-gen — AI-1 Implementation Plan (A1: AI settings, LLM client, `pdg llm-check`)

**Scope:** everything needed to talk to a local language model and to verify the connection, nothing else yet. Later plans build on it: AI-2 (narration prompts, quality checks, evaluation harness) and AI-3 (`pdg narrate` writes narration into the spec).
**Exit criteria:** `pdg llm-check` gets a valid, schema-checked JSON answer from your llama.cpp server and reports latency, tokens per second, whether the model "thinks" before answering, and which JSON mode the server accepts.

## Design decisions

- **Plain chat completions, no tool calling.** The client uses `POST {baseURL}/chat/completions` of any OpenAI-compatible server (llama.cpp `llama serve`, others). For a small model, a JSON answer constrained by a schema is more reliable than tool calls, and each step of the AI phase is a single question with a single JSON answer. The deterministic tools (`outline`, `apply`, `narrate`) validate and apply what the model proposes. Your pi agent can still call those `pdg` commands as tools.
- **Two model settings: `ai.narration` and `ai.implementer`.** Same shape, separate values (different `baseURL`, `model`, temperature, ...). The narration model is used from AI-3 on; the implementer model is reserved for the scene-proposal step (A4) and is only checkable with `llm-check --role implementer` for now.
- **Settings are agnostic.** `baseURL` (default `http://localhost:8080/v1`), `model` (default `local`, llama.cpp ignores it), optional `apiKey`, `temperature` 0.3, `maxTokens` 512, `timeoutMs` 120000, `retries` 2 (how often the model is asked again when its answer is invalid), `jsonMode`, and `extra` (fields merged into every request, for example `{ chat_template_kwargs: { enable_thinking: false } }` for Qwen-style thinking models; the default is empty because strict OpenAI servers reject unknown fields).
- **JSON modes.** `json_schema` (default): the request carries a JSON schema (llama.cpp turns it into a grammar, so the output must match). If the server answers HTTP 400, the client falls back to `json_object` and then to `none` (plain prompt) and remembers the working mode. Every answer is validated with zod no matter which mode was used; an invalid answer is sent back to the model together with the error list, up to `retries` times.
- **Thinking models.** `<think>...</think>` blocks are removed before parsing. `llm-check` tells you whether the model produced one and what to set if so.
- **Multimodal ready.** Messages may contain `image_url` and `input_audio` parts (OpenAI format) so that a model that accepts audio and video (such as the one you plan to try) can be used for reviewing rendered demos later. Only the text path is used and tested now.
- **Context for the model** (used from AI-2): `ai.title`, `ai.description` (both optional), `ai.style`, `ai.minChars`, `ai.maxChars`. Per-demo values go into `demos/<name>/demo.config.ts` like every other setting.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order. Between Prompt 1 and Prompt 4 the test `tests/config-docs.test.ts` and `tests/docs-drift.test.ts` are expected to fail (a new setting without documentation); do not run the whole test suite before Prompt 4.

---

## Prompt 1: src/schemas/config.ts

**Context:** Add the `ai` settings. Two edits.
**Target File:** `src/schemas/config.ts` (edit)

**Change 1:**
Identifier: the line `export const ConfigSchema = z.object({`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
const LlmSchema = z.object({
  baseURL: z.string().min(1).default('http://localhost:8080/v1'),
  model: z.string().min(1).default('local'),
  apiKey: z.string().optional(),
  temperature: z.number().min(0).max(2).default(0.3),
  maxTokens: z.number().int().positive().default(512),
  timeoutMs: z.number().int().positive().default(120000),
  retries: z.number().int().min(0).max(5).default(2),
  jsonMode: z.enum(['json_schema', 'json_object', 'none']).default('json_schema'),
  extra: z.record(z.string(), z.unknown()).default({}),
});

const AiSchema = z.object({
  narration: LlmSchema.prefault({}),
  implementer: LlmSchema.prefault({}),
  title: z.string().optional(),
  description: z.string().optional(),
  style: z.string().min(1).default('Friendly and concise, in the present tense, one or two short sentences.'),
  minChars: z.number().int().positive().default(30),
  maxChars: z.number().int().positive().default(220),
});
```

**Change 2:**
Identifier: inside `ConfigSchema`, the line `  lint: LintSchema.prefault({}),`
Instruction: add this line directly after it.
```ts
  ai: AiSchema.prefault({}),
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: src/config-docs.ts

**Context:** Document the new settings (a test fails for every setting without a description and for every description without a setting). Three edits. `EXTRA_SETTINGS` is now exported and every entry also carries its real `value` (used by a test); entries are settings that have no default value (optional ones).
**Target File:** `src/config-docs.ts` (edit)

**Change 1:**
Identifier: the line `class Raw {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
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
};

for (const role of ['narration', 'implementer']) {
  for (const [key, doc] of Object.entries(LLM_DOCS)) {
    CONFIG_DOCS[`ai.${role}.${key}`] = `${ROLE_NOTES[role]}: ${doc}`;
  }
}

Object.assign(CONFIG_DOCS, {
  'ai.title': 'product or demo title, given to the model as context',
  'ai.description': 'one or two sentences about the product, given to the model as context',
  'ai.style': 'tone and style the narration should have',
  'ai.minChars': 'shortest accepted narration, in characters',
  'ai.maxChars': 'longest accepted narration, in characters',
});
```

**Change 2:**
Identifier: the line `const EXTRA_SETTINGS: { path: string; example: string }[] = [{ path: 'tts.apiKey', example: "'your-api-key'" }];`
Instruction: replace that line with:
```ts
export const EXTRA_SETTINGS: { path: string; example: string; value: string }[] = [
  { path: 'tts.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.narration.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.implementer.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.title', example: "'My product'", value: 'My product' },
  {
    path: 'ai.description',
    example: "'One or two sentences about the product.'",
    value: 'One or two sentences about the product.',
  },
];
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: tests/config-docs.test.ts

**Context:** The "uncommented template resolves to the defaults" test now sets every entry of `EXTRA_SETTINGS` in the expected object instead of only `tts.apiKey`. Everything else is unchanged, plus one assertion for an `ai` setting.
**Target File:** `tests/config-docs.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import {
  CONFIG_DOCS,
  EXTRA_SETTINGS,
  configLeafPaths,
  renderConfigReference,
  renderConfigTemplate,
} from '../src/config-docs';
import { resolveConfig } from '../src/schemas/index';

describe('settings documentation', () => {
  it('has exactly one single-line description per setting (no missing, no stale)', () => {
    expect(Object.keys(CONFIG_DOCS).sort()).toEqual(configLeafPaths().sort());
    for (const doc of Object.values(CONFIG_DOCS)) expect(doc).not.toContain('\n');
  });

  it('the template, once uncommented, resolves to the default config', () => {
    const text = renderConfigTemplate('demo');
    const start = text.indexOf('defineConfig({\n') + 'defineConfig({\n'.length;
    const end = text.lastIndexOf('\n});');
    const body = text
      .slice(start, end)
      .split('\n')
      .map((line) => line.replace(/^(\s*)\/\/ ?/, '$1'))
      .join('\n');
    const object = new Function(`return ({\n${body}\n});`)();

    const expected = JSON.parse(JSON.stringify(resolveConfig({})));
    for (const extra of EXTRA_SETTINGS) {
      const parts = extra.path.split('.');
      let node = expected;
      for (const part of parts.slice(0, -1)) node = node[part];
      node[parts[parts.length - 1]] = extra.value;
    }
    expect(resolveConfig(object)).toEqual(expected);
  });

  it('the global template imports from the repository root', () => {
    expect(renderConfigTemplate('global')).toContain("import { defineConfig } from './src/schemas/index';");
    expect(renderConfigTemplate('demo')).toContain("import { defineConfig } from '../../src/schemas/index';");
  });

  it('the reference table lists defaults and descriptions', () => {
    const text = renderConfigReference();
    expect(text).toContain('| `video.fps` | `30` | frames per second of the recording and of the final video |');
    expect(text).toContain('| `tts.apiKey` | (none) |');
    expect(text).toContain('| `pronunciations` | `{}` |');
    expect(text).toContain("| `ai.narration.model` | `'local'` |");
  });
});
```

**Verify:** `npx vitest run tests/config-docs.test.ts` → `4 passed`.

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

**Verify:** `npx vitest run tests/docs-drift.test.ts tests/config-docs.test.ts` → `6 passed`; `grep -c "ai\." docs/config-reference.md` prints a number larger than 20.

---

## Prompt 5: src/ai/llm.ts

**Context:** The LLM client and the JSON helpers.
- `OpenAiChatClient`: `POST {baseURL}/chat/completions` with `model`, `messages`, `temperature`, `max_tokens`, `stream: false`, the `response_format` of the current JSON mode, and `settings.extra` merged last. Network errors and HTTP 5xx are retried 3 times in total with exponential backoff. HTTP 400 on a request that asked for JSON moves the mode `json_schema` to `json_object` to `none` and repeats the request; the mode is remembered. Content may be a string or a list of text parts. Returns content, token counts and finish reason.
- `stripThinking`: removes `<think>...</think>` blocks and an unterminated trailing `<think>`.
- `extractJson`: parses a JSON object from an answer that may be wrapped in a code fence or in text.
- `toJsonSchema`: JSON schema of a zod schema without the `$schema` key.
- `chatJson`: asks, strips, extracts, validates with zod; on an invalid answer it appends the answer and the error list as new messages and asks again, up to `retries` times; then throws `LlmAnswerError`. Token counts are summed over all attempts.
**Target File:** `src/ai/llm.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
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
  return {
    content,
    promptTokens: json?.usage?.prompt_tokens,
    completionTokens: json?.usage?.completion_tokens,
    finishReason: choice?.finish_reason,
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

export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .trim();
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
  constructor(message: string, raw: string) {
    super(message);
    this.name = 'LlmAnswerError';
    this.raw = raw;
  }
}

export interface ChatJsonOptions<T> {
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  jsonSchema?: Record<string, unknown>;
  name?: string;
  retries?: number;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatJsonResult<T> {
  value: T;
  attempts: number;
  raw: string;
  promptTokens: number;
  completionTokens: number;
}

export async function chatJson<T>(client: LlmClient, opts: ChatJsonOptions<T>): Promise<ChatJsonResult<T>> {
  const retries = opts.retries ?? 2;
  const messages: ChatMessage[] = [...opts.messages];
  const jsonSchema = opts.jsonSchema ?? toJsonSchema(opts.schema);
  let promptTokens = 0;
  let completionTokens = 0;
  let lastProblem = '';
  let lastRaw = '';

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
    const text = stripThinking(res.content);

    let problem: string;
    try {
      const parsed = opts.schema.safeParse(extractJson(text));
      if (parsed.success) {
        return { value: parsed.data, attempts: attempt, raw: res.content, promptTokens, completionTokens };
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
  throw new LlmAnswerError(
    `the model did not give a valid answer after ${retries + 1} attempts: ${lastProblem}`,
    lastRaw,
  );
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/ai-llm-client.test.ts

**Context:** Tests the client against a real local fake HTTP server (no mocking of `fetch`): request body and headers, 5xx retry, the JSON-mode fallback chain (and that it is remembered), no fallback without a schema, content given as parts, and an unreachable server.
**Target File:** `tests/ai-llm-client.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { OpenAiChatClient } from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

interface Seen {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}
type Handler = (count: number, body: any, res: http.ServerResponse) => void;

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function startServer(handler: Handler): Promise<{ baseURL: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      seen.push({ url: req.url ?? '', headers: req.headers, body });
      handler(seen.length, body, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { baseURL: `http://127.0.0.1:${port}/v1`, seen };
}

function ok(res: http.ServerResponse, content: unknown = '{"a":1}'): void {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }),
  );
}

function fail(res: http.ServerResponse, status: number): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end('{"error":"nope"}');
}

const settings = (baseURL: string, over: Record<string, unknown> = {}) =>
  resolveConfig({ ai: { narration: { baseURL, ...over } } }).ai.narration;

const request = {
  messages: [{ role: 'user' as const, content: 'hi' }],
  jsonSchema: { name: 'result', schema: { type: 'object' } },
};

describe('OpenAiChatClient', () => {
  it('posts the expected body and headers and parses the answer', async () => {
    const { baseURL, seen } = await startServer((_n, _b, res) => ok(res));
    const client = new OpenAiChatClient(
      settings(baseURL + '/', {
        model: 'm',
        temperature: 0.1,
        maxTokens: 50,
        apiKey: 'k',
        extra: { chat_template_kwargs: { enable_thinking: false } },
      }),
      1,
    );
    const answer = await client.chat(request);
    expect(answer).toEqual({ content: '{"a":1}', promptTokens: 10, completionTokens: 5, finishReason: 'stop' });
    expect(seen[0].url).toBe('/v1/chat/completions');
    expect(seen[0].headers.authorization).toBe('Bearer k');
    expect(seen[0].body).toEqual({
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.1,
      max_tokens: 50,
      stream: false,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'result', strict: true, schema: { type: 'object' } },
      },
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it('retries a 5xx response and then succeeds', async () => {
    const { baseURL, seen } = await startServer((n, _b, res) => (n === 1 ? fail(res, 503) : ok(res)));
    await new OpenAiChatClient(settings(baseURL), 1).chat(request);
    expect(seen).toHaveLength(2);
  });

  it('falls back from json_schema to json_object to none on HTTP 400 and remembers it', async () => {
    const { baseURL, seen } = await startServer((_n, body, res) =>
      body.response_format !== undefined ? fail(res, 400) : ok(res),
    );
    const client = new OpenAiChatClient(settings(baseURL), 1);
    await client.chat(request);
    expect(seen.map((s) => s.body.response_format?.type)).toEqual(['json_schema', 'json_object', undefined]);
    expect(client.currentMode()).toBe('none');
    await client.chat(request);
    expect(seen).toHaveLength(4);
    expect(seen[3].body.response_format).toBeUndefined();
  });

  it('does not fall back when no schema was requested', async () => {
    const { baseURL, seen } = await startServer((_n, _b, res) => fail(res, 400));
    const client = new OpenAiChatClient(settings(baseURL), 1);
    await expect(client.chat({ messages: request.messages })).rejects.toThrow(/HTTP 400/);
    expect(seen).toHaveLength(1);
  });

  it('joins content that arrives as a list of text parts', async () => {
    const { baseURL } = await startServer((_n, _b, res) =>
      ok(res, [
        { type: 'text', text: '{"a":' },
        { type: 'text', text: '1}' },
      ]),
    );
    const answer = await new OpenAiChatClient(settings(baseURL), 1).chat(request);
    expect(answer.content).toBe('{"a":1}');
  });

  it('reports an unreachable server clearly', async () => {
    const client = new OpenAiChatClient(settings('http://127.0.0.1:1/v1'), 1);
    await expect(client.chat(request)).rejects.toThrow(/failed/);
  });
});
```

**Verify:** `npx vitest run tests/ai-llm-client.test.ts` → `6 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 7: tests/ai-llm-json.test.ts

**Context:** Tests for `stripThinking`, `extractJson`, `toJsonSchema` and `chatJson` with a scripted client (answers are queued; every request is recorded).
**Target File:** `tests/ai-llm-json.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  LlmAnswerError,
  chatJson,
  extractJson,
  stripThinking,
  toJsonSchema,
  type ChatRequest,
  type ChatResponse,
  type LlmClient,
} from '../src/ai/llm';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: (string | ChatResponse)[];
  constructor(answers: (string | ChatResponse)[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    const next = this.answers.shift();
    if (next === undefined) throw new Error('no more scripted answers');
    return typeof next === 'string' ? { content: next } : next;
  }
}

const schema = z.object({ n: z.number() });
const messages = [{ role: 'user' as const, content: 'give n' }];

describe('stripThinking', () => {
  it('removes complete and unterminated think blocks', () => {
    expect(stripThinking('<think>a\nb</think>\n{"n":1}')).toBe('{"n":1}');
    expect(stripThinking('{"n":1}<think>never finished')).toBe('{"n":1}');
    expect(stripThinking('  plain  ')).toBe('plain');
  });
});

describe('extractJson', () => {
  it('reads plain, fenced and embedded JSON and rejects text without JSON', () => {
    expect(extractJson('{"n":1}')).toEqual({ n: 1 });
    expect(extractJson('```json\n{"n":2}\n```')).toEqual({ n: 2 });
    expect(extractJson('Sure! Here it is: {"n":3} Hope that helps.')).toEqual({ n: 3 });
    expect(() => extractJson('no json here')).toThrow(/no JSON object/);
  });
});

describe('toJsonSchema', () => {
  it('describes the object without a $schema key', () => {
    const json = toJsonSchema(z.object({ a: z.string() })) as any;
    expect(json.$schema).toBeUndefined();
    expect(json.type).toBe('object');
    expect(json.properties.a.type).toBe('string');
    expect(json.required).toEqual(['a']);
  });
});

describe('chatJson', () => {
  it('returns a valid answer on the first try and sends the schema', async () => {
    const client = new ScriptedClient(['{"n": 3}']);
    const result = await chatJson(client, { messages, schema });
    expect(result.value).toEqual({ n: 3 });
    expect(result.attempts).toBe(1);
    expect(client.requests[0].jsonSchema?.name).toBe('result');
    expect((client.requests[0].jsonSchema?.schema as any).properties.n.type).toBe('number');
  });

  it('asks again with the error list when the answer is invalid', async () => {
    const client = new ScriptedClient(['{"n":"x"}', '{"n": 4}']);
    const result = await chatJson(client, { messages, schema });
    expect(result.value).toEqual({ n: 4 });
    expect(result.attempts).toBe(2);
    expect(client.requests[0].messages).toHaveLength(1);
    const second = client.requests[1].messages;
    expect(second).toHaveLength(3);
    expect(second[1]).toEqual({ role: 'assistant', content: '{"n":"x"}' });
    expect(String(second[2].content)).toContain('not valid');
    expect(String(second[2].content)).toContain('n:');
  });

  it('handles a think block and a code fence', async () => {
    const client = new ScriptedClient(['<think>hmm</think>\n```json\n{"n": 5}\n```']);
    const result = await chatJson(client, { messages, schema });
    expect(result.value).toEqual({ n: 5 });
    expect(result.raw).toContain('<think>');
  });

  it('gives up after the configured retries with an LlmAnswerError', async () => {
    const client = new ScriptedClient(['nope', 'nope', 'nope']);
    const error = await chatJson(client, { messages, schema, retries: 2 }).catch((e) => e);
    expect(error).toBeInstanceOf(LlmAnswerError);
    expect(error.message).toMatch(/after 3 attempts: no JSON object/);
    expect(error.raw).toBe('nope');
    expect(client.requests).toHaveLength(3);
  });

  it('sums the token counts over all attempts', async () => {
    const client = new ScriptedClient([
      { content: 'bad', promptTokens: 10, completionTokens: 2 },
      { content: '{"n":1}', promptTokens: 12, completionTokens: 3 },
    ]);
    const result = await chatJson(client, { messages, schema });
    expect(result.promptTokens).toBe(22);
    expect(result.completionTokens).toBe(5);
  });
});
```

**Verify:** `npx vitest run tests/ai-llm-json.test.ts` → `8 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 8: src/stages/llm-check.ts

**Context:** `llmCheck` sends a tiny JSON question to the model of a role (`narration` or `implementer`), validates the answer with zod through `chatJson`, and measures latency and token speed. `sawThinking` is true if the raw answer contained `<think>`. `jsonModeUsed` is the mode the client ended up with (it may have fallen back). The client can be injected (tests).
**Target File:** `src/stages/llm-check.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { loadConfig } from '../config-loader';
import { OpenAiChatClient, chatJson, type JsonMode, type LlmClient } from '../ai/llm';
import type { Config } from '../schemas/index';

export type LlmRole = 'narration' | 'implementer';

export const DEFAULT_LLM_CHECK_PROMPT =
  'Reply with a JSON object with two fields: "reply", one short friendly sentence, and "words", the number of words in that sentence.';

export interface LlmCheckOptions {
  root?: string;
  config?: Config;
  role?: LlmRole;
  prompt?: string;
  client?: LlmClient;
}

export interface LlmCheckResult {
  role: LlmRole;
  baseURL: string;
  model: string;
  jsonModeConfigured: JsonMode;
  jsonModeUsed: JsonMode;
  attempts: number;
  reply: string;
  words: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  tokensPerSecond: number;
  sawThinking: boolean;
}

const AnswerSchema = z.object({ reply: z.string().min(1), words: z.number().int() });

export async function llmCheck(opts: LlmCheckOptions = {}): Promise<LlmCheckResult> {
  const role = opts.role ?? 'narration';
  const config = opts.config ?? loadConfig(opts.root ?? process.cwd());
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);

  const started = Date.now();
  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: 'You answer with JSON only.' },
      { role: 'user', content: opts.prompt ?? DEFAULT_LLM_CHECK_PROMPT },
    ],
    schema: AnswerSchema,
    retries: settings.retries,
  });
  const latencyMs = Date.now() - started;

  return {
    role,
    baseURL: settings.baseURL,
    model: settings.model,
    jsonModeConfigured: settings.jsonMode,
    jsonModeUsed: client instanceof OpenAiChatClient ? client.currentMode() : settings.jsonMode,
    attempts: result.attempts,
    reply: result.value.reply,
    words: result.value.words,
    latencyMs,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    tokensPerSecond:
      result.completionTokens > 0 ? Math.round((result.completionTokens / (latencyMs / 1000)) * 10) / 10 : 0,
    sawThinking: result.raw.includes('<think>'),
  };
}

export function formatLlmCheck(r: LlmCheckResult): string {
  const thinking = r.sawThinking
    ? `seen: set ai.${r.role}.extra to { chat_template_kwargs: { enable_thinking: false } } (if the server supports it) and keep maxTokens high`
    : 'not seen';
  return [
    `llm check (${r.role})`,
    `  server:      ${r.baseURL}  model ${r.model}`,
    `  json mode:   ${r.jsonModeConfigured} (configured) -> ${r.jsonModeUsed} (used)`,
    `  attempts:    ${r.attempts}`,
    `  latency:     ${r.latencyMs} ms`,
    `  tokens:      prompt ${r.promptTokens}, completion ${r.completionTokens} (${r.tokensPerSecond} tokens/s)`,
    `  thinking:    ${thinking}`,
    `  reply:       "${r.reply}" (the model counted ${r.words} words)`,
  ].join('\n');
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 9: tests/llm-check.test.ts

**Context:** Tests with a scripted client.
**Target File:** `tests/llm-check.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { formatLlmCheck, llmCheck } from '../src/stages/llm-check';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: ChatResponse[];
  constructor(answers: ChatResponse[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return this.answers.shift() as ChatResponse;
  }
}

const config = resolveConfig({});

describe('llmCheck', () => {
  it('reports the answer, the attempts and the token speed', async () => {
    const client = new ScriptedClient([
      { content: '{"reply":"Hello there!","words":2}', promptTokens: 40, completionTokens: 12 },
    ]);
    const result = await llmCheck({ config, client });
    expect(result).toMatchObject({
      role: 'narration',
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      promptTokens: 40,
      completionTokens: 12,
      sawThinking: false,
      jsonModeUsed: 'json_schema',
    });
    expect(result.tokensPerSecond).toBeGreaterThan(0);
  });

  it('notices a thinking model and checks the implementer role with its own settings', async () => {
    const cfg = resolveConfig({ ai: { implementer: { model: 'big-model' } } });
    const client = new ScriptedClient([
      { content: '<think>hm</think>{"reply":"Hi.","words":1}', promptTokens: 5, completionTokens: 30 },
    ]);
    const result = await llmCheck({ config: cfg, client, role: 'implementer' });
    expect(result.role).toBe('implementer');
    expect(result.model).toBe('big-model');
    expect(result.sawThinking).toBe(true);
  });
});

describe('formatLlmCheck', () => {
  it('prints one line per fact and advice when the model thinks', () => {
    const base = {
      role: 'narration' as const,
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      jsonModeConfigured: 'json_schema' as const,
      jsonModeUsed: 'json_object' as const,
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      latencyMs: 1850,
      promptTokens: 61,
      completionTokens: 24,
      tokensPerSecond: 13,
      sawThinking: false,
    };
    const text = formatLlmCheck(base);
    expect(text).toContain('llm check (narration)');
    expect(text).toContain('json_schema (configured) -> json_object (used)');
    expect(text).toContain('prompt 61, completion 24 (13 tokens/s)');
    expect(text).toContain('thinking:    not seen');
    expect(formatLlmCheck({ ...base, sawThinking: true })).toContain('enable_thinking: false');
  });
});
```

**Verify:** `npx vitest run tests/llm-check.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 10: src/cli.ts

**Context:** Add the `llm-check` command. Two edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { MockProvider } from './tts/mock-provider';`
Instruction: add this line directly after it.
```ts
import { formatLlmCheck, llmCheck } from './stages/llm-check';
```

**Change 2:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('llm-check')
  .description('ask the configured language model a tiny JSON question and report latency, tokens per second and JSON mode')
  .option('--role <role>', 'narration or implementer', 'narration')
  .option('--prompt <text>', 'your own question (the answer must be a JSON object with reply and words)')
  .option('--demo <name>', 'use the settings of this demo (demo.config.ts)')
  .action(async (options: { role: string; prompt?: string; demo?: string }) => {
    if (options.role !== 'narration' && options.role !== 'implementer') {
      throw new Error('--role must be narration or implementer');
    }
    const root = process.cwd();
    const result = await llmCheck({
      config: loadConfig(root, options.demo),
      role: options.role,
      prompt: options.prompt,
    });
    console.log(formatLlmCheck(result));
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js llm-check
```
Expected: `tsc` no output; with your llama.cpp server running on port 8080 the command prints the `llm check (narration)` block. Without a server it prints `LLM request to ... failed` and exits with code 1.

---

## Prompt 11: docs/runbook.md

**Context:** Add the command to the everyday table. One edit.
**Target File:** `docs/runbook.md` (edit)

**Change 1:**
Identifier: the table row that starts `| Try a TTS server, voice or sentence |`
Instruction: add this row directly after it.
```
| Check the language model | `node bin/pdg.js llm-check [--role narration\|implementer]` (latency, tokens per second, JSON mode, thinking) |
```

**Verify:** `grep -n "llm-check" docs/runbook.md` shows the new row.

---

## Review gate AI-1 (human)

1. Start your server as usual (`./llama-b11960/llama serve -m models/Qwen3.5-2B-Q8_0.gguf -ctxcp 4 -c 50000 --port 8080`).
2. Run:
```
npm run check
node bin/pdg.js llm-check
node bin/pdg.js llm-check --role implementer
```
3. `npm run check`: all tests pass. If you applied everything before this plan, the totals are 52 test files and 311 tests (294 + 6 + 8 + 3).
4. Paste the full `llm-check` output. What I look at:
   - **json mode:** `json_schema -> json_schema` means your server accepts schema-constrained answers (best case). A fallback to `json_object` or `none` tells me how much the prompt must carry.
   - **thinking:** if it says `seen`, add this to `pdg.config.ts` and run again:
     ```ts
     ai: {
       narration: { model: 'Qwen3.5-2B-Q8_0', extra: { chat_template_kwargs: { enable_thinking: false } } },
     },
     ```
   - **latency and tokens/s:** a narration of about 40 tokens must take a few seconds at most; I use your number to set timeouts and the number of retries for the evaluation.
5. Add the optional context to your config (it is used from AI-2 on), for example in `demos/gsc-demo/demo.config.ts`: `ai: { title: 'GSC Insight', description: 'A browser tool that analyses Google Search Console exports.' }`. `pdg config-docs --template` shows every setting.
6. If you later switch to another model or server (for example the audio/video model), change `ai.narration.baseURL` and `ai.narration.model`, run `llm-check` again, and check the three lines above.

If anything fails, send me the failing prompt number and the full output. Do not continue to AI-2 until AI-1 is green.
