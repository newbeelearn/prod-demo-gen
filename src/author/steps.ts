import { z } from 'zod';
import { chatJson, toJsonSchema, type ChatMessage, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import { resolveTarget, suggestNames } from './resolve';
import type { SnapshotEntry } from './snapshot';
import type { AuthorAction } from './statement';
import type { VocabularyView } from './vocabulary';

export interface PlannedStep {
  action: AuthorAction;
  target: string;
  value: string;
}

export interface StepsInput {
  goal: string;
  url: string;
  title: string;
  product: string;
  history: string[];
  entries: SnapshotEntry[];
  view: VocabularyView;
  viewport: { width: number; height: number };
  image: string | null;
  system: string[];
  user: string[];
}

export interface StepsResult {
  done: boolean;
  steps: PlannedStep[];
  reason: string;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check'] as const;

export function stepsVars(input: StepsInput): Record<string, string> {
  return {
    product: input.product,
    goal: input.goal,
    title: input.title,
    url: input.url,
    view: input.image !== null ? 'A screenshot of the page is attached.' : '',
    history: input.history.length > 0 ? `Steps so far:\n${input.history.slice(-8).join('\n')}` : '',
    elements: input.view.text,
  };
}

export async function decideSteps(
  client: LlmClient,
  input: StepsInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<StepsResult> {
  const vars = stepsVars(input);
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorSystem');
  const text = renderTemplate(input.user, vars, 'ai.prompt.author');

  const forServer = z.object({
    done: z.boolean(),
    steps: z.array(z.object({ action: z.enum(ACTIONS), target: z.string(), value: z.string() })).max(4),
    reason: z.string(),
  });
  const validating = z
    .object({
      done: z.boolean(),
      steps: z.array(z.object({ action: z.string(), target: z.string(), value: z.string() })),
      reason: z.string(),
    })
    .superRefine((d, ctx) => {
      if (d.done) return;
      const issue = (message: string): void => ctx.addIssue({ code: 'custom', message, path: ['steps'] });
      if (d.steps.length === 0) {
        issue('give at least one step, or answer done true when the goal is reached');
        return;
      }
      if (d.steps.length > 4) {
        issue('give at most 4 steps');
        return;
      }
      for (let i = 0; i < d.steps.length; i++) {
        const s = d.steps[i];
        const label = `step ${i + 1}`;
        if (!(ACTIONS as readonly string[]).includes(s.action)) {
          issue(`${label}: action "${s.action}" is not one of ${ACTIONS.join(', ')}`);
          return;
        }
        const action = s.action as AuthorAction;
        if (s.target.trim() === '') {
          issue(`${label}: target is empty; copy the name of an element from the list`);
          return;
        }
        if ((action === 'fill' || action === 'select' || action === 'press') && s.value.trim() === '') {
          issue(`${label}: ${action} needs a non-empty value`);
          return;
        }
        if (i === 0 && resolveTarget(input.entries, action, s.target, input.viewport) === null) {
          const names = suggestNames(input.entries, action, s.target, 10);
          issue(`${label}: no element for ${action} is called "${s.target}"; use one of these names: ${names.join(', ')}`);
          return;
        }
      }
    });

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    {
      role: 'user',
      content:
        input.image === null
          ? text
          : [
              { type: 'image_url', image_url: { url: input.image } },
              { type: 'text', text },
            ],
    },
  ];
  const result = await chatJson(client, {
    messages,
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'steps',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  const d = result.value;
  return {
    done: d.done,
    steps: d.done ? [] : d.steps.map((s) => ({ action: s.action as AuthorAction, target: s.target.trim(), value: s.value })),
    reason: d.reason,
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
