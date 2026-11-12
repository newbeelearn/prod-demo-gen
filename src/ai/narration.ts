import { createHash } from 'node:crypto';
import { z } from 'zod';
import { imageDataUrl } from '../stages/llm-check';
import type { Brief, FactsResult, Level } from './brief';
import { exampleVocabulary, hardProblems, softProblems, trimToSentences } from './checks';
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
  const validating = z
    .object({ narration: z.string() })
    .transform((value) => {
      const cut = trimToSentences(value.narration, brief.maxChars, brief.minChars);
      return cut === null
        ? { narration: value.narration, cutFrom: null as number | null }
        : { narration: cut, cutFrom: value.narration.trim().length as number | null };
    })
    .superRefine((value, ctx) => {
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
  const soft = softProblems(narration, brief, exampleVocabulary((brief.prompt ?? DEFAULT_PROMPT).examples));
  if (result.value.cutFrom !== null) {
    soft.unshift(
      `the answer had ${result.value.cutFrom} characters; it was cut after the last whole sentence that fits ${brief.maxChars}`,
    );
  }
  return {
    narration,
    attempts: result.attempts,
    soft,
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
