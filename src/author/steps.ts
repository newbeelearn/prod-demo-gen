import { z } from 'zod';
import { chatJson, toJsonSchema, type ChatMessage, type LlmClient } from '../ai/llm';
import { renderTemplate } from '../ai/template';
import { TEXT_ROLES, isRoleWord, matchOption, parseTarget, resolveTarget, suggestNames } from './resolve';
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
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

const ACTIONS = ['click', 'fill', 'press', 'select', 'check'] as const;

// Rules that depend on the element that was found; null when the step is fine.
export function stepProblem(action: AuthorAction, value: string, entry: SnapshotEntry): string | null {
  if (action === 'click' && TEXT_ROLES.includes(entry.role)) {
    return `"${entry.label}" is a text field: do not click it, use fill with the text to type (fill focuses it by itself)`;
  }
  const isList = entry.options !== null && entry.options.length > 0;
  if (action === 'fill' && isList) {
    return `"${entry.label}" is a list, not a text field; use select with one of its options: ${(entry.options as string[]).slice(0, 15).join(', ')}`;
  }
  if (action === 'select' && isList && matchOption(entry.options as string[], value) === null) {
    return `"${value}" is not an option of "${entry.label}"; the options are: ${(entry.options as string[]).slice(0, 15).join(', ')}`;
  }
  return null;
}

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
  });
  const validating = z
    .object({
      done: z.boolean(),
      steps: z.array(z.object({ action: z.string(), target: z.string(), value: z.string() })),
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
        if (isRoleWord(parseTarget(s.target).name)) {
          issue(`${label}: target "${s.target}" is only a kind of element; write the name from the list, for example "${suggestNames(input.entries, action, '', 1)[0] ?? 'Apply'}"`);
          return;
        }
        if (i === 0) {
          const found = resolveTarget(input.entries, action, s.target, input.viewport);
          if (found === null) {
            const names = suggestNames(input.entries, action, s.target, 10);
            issue(`${label}: no element for ${action} is called "${s.target}"; use one of these names: ${names.join(', ')}`);
            return;
          }
          const problem = stepProblem(action, s.value, found.entry);
          if (problem !== null) {
            issue(`${label}: ${problem}`);
            return;
          }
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
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
