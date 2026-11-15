import { z } from 'zod';
import { chatJson, toJsonSchema, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';

export interface PlanInput {
  goal: string;
  title: string;
  url: string;
  product: string;
  system: string[];
  user: string[];
}

export interface PlanResult {
  steps: string[];
  attempts: number;
  promptTokens: number;
  completionTokens: number;
}

export async function makePlan(
  client: LlmClient,
  input: PlanInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<PlanResult> {
  const vars = { product: input.product, goal: input.goal, title: input.title, url: input.url };
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorPlanSystem');
  const user = renderTemplate(input.user, vars, 'ai.prompt.authorPlan');
  const forServer = z.object({ steps: z.array(z.string()).min(1).max(12) });
  const validating = z
    .object({ steps: z.array(z.string()) })
    .transform((v) => ({ steps: v.steps.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s !== '').slice(0, 8) }))
    .superRefine((v, ctx) => {
      if (v.steps.length === 0) ctx.addIssue({ code: 'custom', message: 'write at least one step', path: ['steps'] });
    });
  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'plan',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  return {
    steps: result.value.steps,
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
  };
}
