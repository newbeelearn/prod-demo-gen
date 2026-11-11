import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { loadConfig } from '../config-loader';
import { OpenAiChatClient, chatJson, type ChatMessage, type JsonMode, type LlmClient } from '../ai/llm';
import type { Config } from '../schemas/index';

export type LlmRole = 'narration' | 'implementer' | 'vision';

export const DEFAULT_LLM_CHECK_PROMPT =
  'Reply with a JSON object with two fields: "reply", one short friendly sentence, and "words", the number of words in that sentence.';

export const DEFAULT_IMAGE_CHECK_PROMPT =
  'Look at the image. Reply with a JSON object with two fields: "reply", one short sentence describing what the image shows, and "words", the number of words in that sentence.';

const IMAGE_SYSTEM_PROMPT =
  'Answer questions about the provided image. Base every answer only on what can be seen. Answer with JSON only.';

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function imageDataUrl(file: string): string {
  const mime = MIME[path.extname(file).toLowerCase()];
  if (mime === undefined) throw new Error(`unsupported image type: ${file} (use png, jpg or webp)`);
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

export interface LlmCheckOptions {
  root?: string;
  config?: Config;
  role?: LlmRole;
  prompt?: string;
  imagePath?: string;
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
  reasoning?: string;
  image: string | null;
  imageKb: number | null;
}

const AnswerSchema = z.object({ reply: z.string().min(1), words: z.number().int() });

export async function llmCheck(opts: LlmCheckOptions = {}): Promise<LlmCheckResult> {
  const role = opts.role ?? 'narration';
  const config = opts.config ?? loadConfig(opts.root ?? process.cwd());
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);

  const messages: ChatMessage[] =
    opts.imagePath === undefined
      ? [
          { role: 'system', content: 'You answer with JSON only.' },
          { role: 'user', content: opts.prompt ?? DEFAULT_LLM_CHECK_PROMPT },
        ]
      : [
          { role: 'system', content: IMAGE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageDataUrl(opts.imagePath) } },
              { type: 'text', text: opts.prompt ?? DEFAULT_IMAGE_CHECK_PROMPT },
            ],
          },
        ];

  const started = Date.now();
  const result = await chatJson(client, {
    messages,
    schema: AnswerSchema,
    retries: settings.retries,
    settingsPath: `ai.${role}`,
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
    reasoning: result.reasoning === '' ? undefined : result.reasoning,
    image: opts.imagePath ?? null,
    imageKb: opts.imagePath !== undefined ? Math.round(fs.statSync(opts.imagePath).size / 1024) : null,
  };
}

export function formatLlmCheck(r: LlmCheckResult): string {
  const thinking = r.sawThinking
    ? `seen (${r.reasoningChars ?? 0} chars outside the answer): set ai.${r.role}.extra to { chat_template_kwargs: { enable_thinking: false } } (if the server supports it) and keep maxTokens high`
    : 'not seen';
  const lines = [
    `llm check (${r.role})`,
    `  server:      ${r.baseURL}  model ${r.model}`,
  ];
  if (r.image !== null) lines.push(`  image:       ${r.image} (${r.imageKb} KB)`);
  lines.push(
    `  json mode:   ${r.jsonModeConfigured} (configured) -> ${r.jsonModeUsed} (used)`,
    `  attempts:    ${r.attempts}`,
    `  latency:     ${r.latencyMs} ms`,
    `  tokens:      prompt ${r.promptTokens}, completion ${r.completionTokens} (${r.tokensPerSecond} tokens/s)`,
    `  thinking:    ${thinking}`,
    ...(r.reasoning ? [`  reasoning:   ${JSON.stringify(r.reasoning.slice(0, 300))}${r.reasoning.length > 300 ? ' ...' : ''}`] : []),
    `  reply:       "${r.reply}" (the model counted ${r.words} words)`,
  );
  return lines.join('\n');
}
