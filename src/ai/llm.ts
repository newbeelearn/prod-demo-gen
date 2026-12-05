import { z } from 'zod';
import * as http from 'node:http';
import * as https from 'node:https';
import type { Config } from '../schemas/index';

export type LlmSettings = Config['ai']['narration'];
export type JsonMode = LlmSettings['jsonMode'];

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'input_audio'; input_audio: { data: string; format: string } };

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ContentPart[];
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  messages: ChatMessage[];
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'required' | 'none';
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
  toolCalls?: ToolCall[];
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
  const calls = Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [];
  const toolCalls: ToolCall[] = calls.map((c: any, i: number) => ({
    id: typeof c?.id === 'string' ? c.id : `call-${i}`,
    name: String(c?.function?.name ?? ''),
    arguments:
      typeof c?.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c?.function?.arguments ?? {}),
  }));
  return {
    content,
    promptTokens: json?.usage?.prompt_tokens,
    completionTokens: json?.usage?.completion_tokens,
    finishReason: choice?.finish_reason,
    reasoningChars: typeof reasoning === 'string' ? reasoning.length : undefined,
    reasoning: typeof reasoning === 'string' ? reasoning : undefined,
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}

export function describeNetworkError(e: unknown): { message: string; timeout: boolean } {
  const error = e as {
    name?: string;
    message?: string;
    code?: string;
    errors?: { code?: string; message?: string }[];
  };
  const inner = error.errors?.[0];
  const code = error.code ?? inner?.code;
  const text = error.message || inner?.message || String(e);
  const message = code !== undefined && !text.includes(code) ? `${code}: ${text}` : text;
  return { message, timeout: error.name === 'TimeoutError' };
}

function httpPost(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === 'https:' ? https : http;
    const req = transport.request(
      target,
      { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          clearTimeout(timer);
          resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
        });
        res.on('error', (e) => {
          clearTimeout(timer);
          reject(e);
        });
      },
    );
    const timer = setTimeout(() => {
      req.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    }, timeoutMs);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    req.end(body);
  });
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
    if (req.tools !== undefined && req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: t }));
      body.tool_choice = req.toolChoice ?? 'auto';
    }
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
    const payload = JSON.stringify(body);
    let lastError = new Error('LLM request failed');
    for (let attempt = 0; attempt <= 2; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.backoffMs * 2 ** (attempt - 1)));
      }
      try {
        const res = await httpPost(url, headers, payload, this.settings.timeoutMs);
        if (res.status >= 500) {
          lastError = new Error(`LLM request to ${url} failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
          continue;
        }
        return res;
      } catch (e) {
        const reason = describeNetworkError(e);
        if (reason.timeout) {
          throw new Error(
            `LLM request to ${url} failed: timed out after ${this.settings.timeoutMs / 1000} s waiting for the model; raise timeoutMs in the role's settings (a thinking model needs minutes)`,
          );
        }
        lastError = new Error(`LLM request to ${url} failed: ${reason.message}`);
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
