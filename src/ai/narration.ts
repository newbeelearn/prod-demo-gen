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
