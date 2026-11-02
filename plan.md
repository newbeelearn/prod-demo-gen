# prd-demo-gen — AI-1-fixes-1

**Two problems**
1. One test failed: `stripThinking > removes complete and unterminated think blocks`. The failing line in your copy is `stripThinking('{"n":1}never finished')`: the opening think tag is missing from the test text (my plan has it; it was lost when the line was typed or copied: tags in angle brackets are easy to lose). The code is fine. The replacement below builds the tags from two pieces so that nothing can swallow them.
2. `pdg llm-check` fails with "no JSON object found in the answer" although the server log shows tokens being generated. The error hides what the model really returned. The most likely cause for a thinking model such as Qwen: llama.cpp moves the model's thinking into a separate field (`reasoning_content`) and the visible answer (`content`) is empty because all `maxTokens` (512) were spent thinking. This plan makes the tool say what happened (finish reason, empty or not, how much reasoning, what the answer starts with, and what to try). It does not guess a fix.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the strings that are built from two pieces (`'<' + 'think>'`) exactly as written.
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: tests/ai-llm-json.test.ts

**Context:** Replace the one test block (the four lines of the `it(...)` that starts with `removes complete and unterminated think blocks`) with a version that builds the think tags from pieces.
**Target File:** `tests/ai-llm-json.test.ts` (edit)

**Change 1:**
Identifier: the whole `it('removes complete and unterminated think blocks', () => { ... });` block inside `describe('stripThinking', ...)`
Instruction: replace the whole block with exactly this.
```ts
  it('removes complete and unterminated think blocks', () => {
    const open = '<' + 'think>';
    const close = '<' + '/think>';
    expect(stripThinking(`${open}a\nb${close}\n{"n":1}`)).toBe('{"n":1}');
    expect(stripThinking(`{"n":1}${open}never finished`)).toBe('{"n":1}');
    expect(stripThinking(`${open}x${close}{"n":2}${open}y${close}`)).toBe('{"n":2}');
    expect(stripThinking('  plain  ')).toBe('plain');
  });
```

**Verify:** `npx vitest run tests/ai-llm-json.test.ts` → `8 passed`.

---

## Prompt 2: src/ai/llm.ts

**Context:** Same client and helpers as before, with these changes:
- `ChatResponse` gets `reasoningChars` (length of `reasoning_content` or `reasoning` in the answer message, when the server sends one).
- `stripThinking` no longer uses a regular expression; it removes every think block, also several of them and an unterminated last one.
- `chatJson` remembers the finish reason and the reasoning size, returns `reasoningChars`, and a failure message now contains diagnostics: `finish_reason=...`, `the answer was empty` or `answer starts with "..."` (first 100 characters), and the number of reasoning characters outside the answer. When the answer was empty it ends with a hint (thinking: set `extra` to `{ chat_template_kwargs: { enable_thinking: false } }` and/or raise `maxTokens`; no reasoning at all: check the server log and try `jsonMode: 'none'`).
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

export function stripThinking(text: string): string {
  let out = text;
  for (;;) {
    const start = out.indexOf(THINK_OPEN);
    if (start < 0) break;
    const end = out.indexOf(THINK_CLOSE, start + THINK_OPEN.length);
    out = end < 0 ? out.slice(0, start) : out.slice(0, start) + out.slice(end + THINK_CLOSE.length);
  }
  return out.trim();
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
  reasoningChars: number;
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

  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    const res = await client.chat({
      messages: [...messages],
      jsonSchema: { name: opts.name ?? 'result', schema: jsonSchema },
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
    });
    promptTokens += res.promptTokens ?? 0;
    completionTokens += res.completionTokens ?? 0;
    reasoningChars += res.reasoningChars ?? 0;
    lastRaw = res.content;
    lastFinish = res.finishReason;
    const text = stripThinking(res.content);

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
  let hint = '';
  if (answer === '' && (lastFinish === 'length' || reasoningChars > 0)) {
    hint =
      " Hint: the model probably spent its tokens thinking; set the role's extra to { chat_template_kwargs: { enable_thinking: false } } and/or raise maxTokens.";
  } else if (answer === '') {
    hint = ' Hint: the server returned no text; check the server log and try jsonMode "none".';
  }
  throw new LlmAnswerError(
    `the model did not give a valid answer after ${retries + 1} attempts: ${lastProblem} (${diagnostics.join(', ')}).${hint}`,
    lastRaw,
  );
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-llm-client.test.ts tests/ai-llm-json.test.ts` → `14 passed`.

---

## Prompt 3: tests/ai-llm-diagnostics.test.ts

**Context:** Tests for the reasoning field, the new failure message and the new result field.
**Target File:** `tests/ai-llm-diagnostics.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import {
  LlmAnswerError,
  OpenAiChatClient,
  chatJson,
  type ChatRequest,
  type ChatResponse,
  type LlmClient,
} from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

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

async function startServer(message: Record<string, unknown>, finishReason: string): Promise<string> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: finishReason }], usage: {} }));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

const messages = [{ role: 'user' as const, content: 'give n' }];
const schema = z.object({ n: z.number() });

describe('reasoning outside the answer', () => {
  it('the client reports the size of reasoning_content and the finish reason', async () => {
    const baseURL = await startServer({ content: '', reasoning_content: 'thinking...' }, 'length');
    const settings = resolveConfig({ ai: { narration: { baseURL } } }).ai.narration;
    const answer = await new OpenAiChatClient(settings, 1).chat({ messages });
    expect(answer.content).toBe('');
    expect(answer.reasoningChars).toBe(11);
    expect(answer.finishReason).toBe('length');
  });

  it('a failure with an empty answer explains what probably happened', async () => {
    const empty: ChatResponse = { content: '', finishReason: 'length', reasoningChars: 300 };
    const client = new ScriptedClient([empty, empty, empty]);
    const error = await chatJson(client, { messages, schema, retries: 2 }).catch((e) => e);
    expect(error).toBeInstanceOf(LlmAnswerError);
    expect(error.message).toContain('finish_reason=length');
    expect(error.message).toContain('the answer was empty');
    expect(error.message).toContain('900 chars of reasoning outside the answer');
    expect(error.message).toContain('enable_thinking');
  });

  it('a failure with a wrong answer shows its start and gives no thinking hint', async () => {
    const wrong: ChatResponse = { content: 'nope', finishReason: 'stop' };
    const client = new ScriptedClient([wrong, wrong, wrong]);
    const error = await chatJson(client, { messages, schema, retries: 2 }).catch((e) => e);
    expect(error.message).toContain('answer starts with "nope"');
    expect(error.message).toContain('finish_reason=stop');
    expect(error.message).not.toContain('Hint');
  });

  it('a success carries the reasoning size', async () => {
    const client = new ScriptedClient([{ content: '{"n":1}', reasoningChars: 50 }]);
    const result = await chatJson(client, { messages, schema });
    expect(result.reasoningChars).toBe(50);
  });
});
```

**Verify:** `npx vitest run tests/ai-llm-diagnostics.test.ts` → `4 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 4: src/stages/llm-check.ts

**Context:** `llm-check` reports the reasoning size and counts it as "thinking" even when the server keeps the thinking out of the answer text. Three edits.
**Target File:** `src/stages/llm-check.ts` (edit)

**Change 1:**
Identifier: inside `interface LlmCheckResult`, the line `  sawThinking: boolean;`
Instruction: add this line directly after it.
```ts
  reasoningChars?: number;
```

**Change 2:**
Identifier: the line `    sawThinking: result.raw.includes('<think>'),` (inside the returned object of `llmCheck`)
Instruction: replace that line with these two lines (keep the string built from two pieces exactly as written).
```ts
    sawThinking: result.raw.includes('<' + 'think>') || result.reasoningChars > 0,
    reasoningChars: result.reasoningChars,
```

**Change 3:**
Identifier: inside `formatLlmCheck`, the line that starts with ``    ? `seen: set ai.${r.role}.extra to``
Instruction: replace that whole line with:
```ts
    ? `seen (${r.reasoningChars ?? 0} chars outside the answer): set ai.${r.role}.extra to { chat_template_kwargs: { enable_thinking: false } } (if the server supports it) and keep maxTokens high`
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/llm-check.test.ts` → `3 passed`.

---

## Review gate (human)

1. `npm run check`: all tests pass (315 tests expected: 311 + 4).
2. Run `node bin/pdg.js llm-check` again. It will still fail if the cause is what I suspect, but now the message shows `finish_reason`, whether the answer was empty, the reasoning size and a hint. Paste it.
3. Try the likely fix right away. In `pdg.config.ts`:
```ts
ai: {
  narration: { maxTokens: 1024, extra: { chat_template_kwargs: { enable_thinking: false } } },
  implementer: { maxTokens: 1024, extra: { chat_template_kwargs: { enable_thinking: false } } },
},
```
   and run `node bin/pdg.js llm-check` again. (If you already have an `ai` block, merge the keys.)
4. If it still fails, send me the raw server answer, which shows everything:
```
curl -s http://localhost:8080/v1/chat/completions -H 'Content-Type: application/json' -d '{"model":"local","messages":[{"role":"user","content":"Reply with only this JSON: {\"reply\":\"hi\",\"words\":1}"}],"max_tokens":300,"stream":false}' | head -c 1500
```
   and the same command with `"chat_template_kwargs":{"enable_thinking":false}` added after `"stream":false,`.
