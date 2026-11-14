import { z } from 'zod';
import { chatJson, toJsonSchema, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import { elementsView, type SnapshotEntry } from './snapshot';
import { allowedRoles, roleAllows, type ActionChoice, type AuthorAction } from './statement';

export interface AuthorDecision {
  action: AuthorAction | 'done';
  ref: string;
  value: string;
  reason: string;
}

export interface DecideInput {
  goal: string;
  url: string;
  title: string;
  product: string;
  history: string[];
  entries: SnapshotEntry[];
  maxElements: number;
  system: string[];
  user: string[];
  previous: { choice: ActionChoice; changed: boolean } | null;
}

export interface DecideResult {
  decision: AuthorDecision;
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
  elementsText: string;
  shown: number;
  total: number;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check', 'done'] as const;

export function authorVars(input: DecideInput, elementsText: string): Record<string, string> {
  return {
    product: input.product,
    goal: input.goal,
    title: input.title,
    url: input.url,
    history: input.history.length > 0 ? `Steps so far:\n${input.history.slice(-8).join('\n')}` : '',
    elements: elementsText,
  };
}

export async function decideNext(
  client: LlmClient,
  input: DecideInput,
  opts: { retries?: number; settingsPath?: string } = {},
): Promise<DecideResult> {
  const view = elementsView(input.entries, input.maxElements);
  const vars = authorVars(input, view.text);
  const system = renderTemplate(input.system, vars, 'ai.prompt.authorSystem');
  const user = renderTemplate(input.user, vars, 'ai.prompt.author');
  const byRef = new Map(input.entries.filter((e) => e.ref !== null).map((e) => [e.ref as string, e]));
  const shown = new Set(view.refs);

  const forServer = z.object({
    action: z.enum(ACTIONS),
    ref: z.string(),
    value: z.string(),
    reason: z.string(),
  });
  const validating = z
    .object({ action: z.string(), ref: z.string(), value: z.string(), reason: z.string() })
    .superRefine((d, ctx) => {
      const problem = (message: string): void => ctx.addIssue({ code: 'custom', message, path: ['action'] });
      if (!(ACTIONS as readonly string[]).includes(d.action)) {
        problem(`action "${d.action}" is not one of ${ACTIONS.join(', ')}`);
        return;
      }
      if (d.action === 'done') return;
      const action = d.action as AuthorAction;
      const entry = byRef.get(d.ref);
      if (entry === undefined || !shown.has(d.ref)) {
        problem(`ref "${d.ref}" is not in the list; use one of: ${view.refs.slice(0, 30).join(', ')}`);
        return;
      }
      if (!roleAllows(action, entry.role)) {
        problem(`${action} cannot be used on a ${entry.role}; ${action} works on: ${(allowedRoles(action) ?? []).join(', ')}`);
        return;
      }
      if ((action === 'fill' || action === 'select' || action === 'press') && d.value.trim() === '') {
        problem(`${action} needs a non-empty value`);
        return;
      }
      const prev = input.previous;
      if (prev !== null && !prev.changed && prev.choice.action === action && prev.choice.ref === d.ref && prev.choice.value === d.value) {
        problem('this action was just done and the page did not change; choose another action or say done');
      }
    });

  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'action',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  const d = result.value;
  return {
    decision: { action: d.action as AuthorAction | 'done', ref: d.ref, value: d.value, reason: d.reason },
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
    elementsText: view.text,
    shown: view.shown,
    total: view.total,
  };
}
