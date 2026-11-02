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
  reasoningChars?: number;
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
    sawThinking: result.raw.includes('<' + 'think>') || result.reasoningChars > 0,
    reasoningChars: result.reasoningChars,
  };
}

export function formatLlmCheck(r: LlmCheckResult): string {
  const thinking = r.sawThinking
    ? `seen (${r.reasoningChars ?? 0} chars outside the answer): set ai.${r.role}.extra to { chat_template_kwargs: { enable_thinking: false } } (if the server supports it) and keep maxTokens high`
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
