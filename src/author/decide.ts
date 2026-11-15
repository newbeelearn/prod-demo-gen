import { z } from 'zod';
import { chatJson, toJsonSchema, type ChatMessage, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import type { CandidateView } from './candidates';
import { allowedRoles, roleAllows, type ActionChoice, type AuthorAction } from './statement';

export interface AuthorDecision {
  action: AuthorAction | 'done';
  element: number;
  ref: string;
  value: string;
  reason: string;
}

export interface DecideInput {
  goal: string;
  url: string;
  title: string;
  product: string;
  plan: string[];
  history: string[];
  view: CandidateView;
  image: string | null;
  imageNote: string;
  recent: ActionChoice[];
  system: string[];
  user: string[];
}

export interface DecideResult {
  decision: AuthorDecision;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check', 'done'] as const;

export function authorVars(input: DecideInput): Record<string, string> {
  return {
    product: input.product,
    goal: input.goal,
    title: input.title,
    url: input.url,
    plan: input.plan.length > 0 ? `Plan:\n${input.plan.map((step, i) => `${i + 1}. ${step}`).join('\n')}` : '',
    view: input.image !== null ? input.imageNote : '',
    history: input.history.length > 0 ? `Steps so far:\n${input.history.slice(-8).join('\n')}` : '',
    elements: input.view.text,
  };
}

const same = (a: ActionChoice, b: ActionChoice): boolean => a.action === b.action && a.ref === b.ref && a.value === b.value;

export async function decideNext(
  client: LlmClient,
  input: DecideInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<DecideResult> {
  const vars = authorVars(input);
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorSystem');
  const text = renderTemplate(input.user, vars, 'ai.prompt.author');
  const byNumber = new Map(input.view.candidates.map((c) => [c.n, c.entry]));
  const numbers = input.view.candidates.map((c) => c.n);

  const forServer = z.object({
    action: z.enum(ACTIONS),
    element: z.number().int().min(0).max(Math.max(numbers.length, 1)),
    value: z.string(),
    reason: z.string(),
  });
  const validating = z
    .object({ action: z.string(), element: z.number(), value: z.string(), reason: z.string() })
    .superRefine((d, ctx) => {
      const problem = (message: string): void => ctx.addIssue({ code: 'custom', message, path: ['action'] });
      if (!(ACTIONS as readonly string[]).includes(d.action)) {
        problem(`action "${d.action}" is not one of ${ACTIONS.join(', ')}`);
        return;
      }
      if (d.action === 'done') return;
      const action = d.action as AuthorAction;
      const entry = byNumber.get(d.element);
      if (entry === undefined) {
        problem(`element ${d.element} is not in the list; use a number from 1 to ${numbers.length}`);
        return;
      }
      if (!roleAllows(action, entry.role)) {
        problem(`${action} cannot be used on a ${entry.role} (element ${d.element}); ${action} works on: ${(allowedRoles(action) ?? []).join(', ')}`);
        return;
      }
      if ((action === 'fill' || action === 'select' || action === 'press') && d.value.trim() === '') {
        problem(`${action} needs a non-empty value`);
        return;
      }
      const choice: ActionChoice = { action, ref: entry.ref as string, value: d.value };
      const times = input.recent.filter((r) => same(r, choice)).length;
      if (times >= 2) problem(`this exact action was already done ${times} times; choose another element, do the next step of the plan, or say done`);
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
    name: 'action',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  const d = result.value;
  const entry = byNumber.get(d.element);
  return {
    decision: {
      action: d.action as AuthorAction | 'done',
      element: d.element,
      ref: d.action === 'done' || entry === undefined ? '' : (entry.ref as string),
      value: d.value,
      reason: d.reason,
    },
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
