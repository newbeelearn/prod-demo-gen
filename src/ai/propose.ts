import { z } from 'zod';
import type { OutlineItem } from '../ast/outline';
import { SCENE_ID_PATTERN, type Config } from '../schemas/index';
import { chatJson, toJsonSchema, type LlmClient } from './llm';
import { renderTemplate } from './template';

export interface ProposedScene {
  insertBefore: number;
  id: string;
  hint: string;
}

export interface Proposal {
  scenes: ProposedScene[];
  notes: string[];
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  reasoning: string;
}

export interface Limits {
  maxScenes: number;
  minStatements: number;
}

interface RawScene {
  start: number;
  id: string;
  hint: string;
}

const isOpen = (item: OutlineItem): boolean => item.kind === 'statement' && item.summary.startsWith('open ');
const isEnd = (item: OutlineItem): boolean => item.kind === 'statement' && /^await demo\.end\(/.test(item.text);

function usableCount(items: OutlineItem[]): number {
  let usable = items.length;
  while (usable > 0 && isEnd(items[usable - 1])) usable--;
  return usable;
}

function firstStep(items: OutlineItem[], usable: number): number {
  let index = 0;
  while (index < usable && isOpen(items[index])) index++;
  return index;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

export function normalizeScenes(
  raw: RawScene[],
  items: OutlineItem[],
  limits: Limits,
): { scenes: ProposedScene[]; notes: string[] } {
  const notes: string[] = [];
  const usable = usableCount(items);
  const startIndex = firstStep(items, usable);
  const markers = items
    .filter((item) => item.kind === 'marker')
    .map((item) => item.index)
    .sort((a, b) => a - b);
  const markerAt = new Set(markers);
  const used = new Set(items.map((item) => item.markerId).filter((id): id is string => id !== null));

  const valid = raw.filter((r) => Number.isInteger(r.start) && r.start >= 0 && r.start < usable);
  if (valid.length < raw.length) {
    notes.push(`${raw.length - valid.length} proposed scene(s) dropped: the step number does not exist`);
  }
  const sorted = valid.map((r) => ({ ...r })).sort((a, b) => a.start - b.start);

  for (const r of sorted) {
    if (r.start < startIndex) {
      notes.push(`scene "${r.id}" moved from step ${r.start} to step ${startIndex} (opening the page is not a scene)`);
      r.start = startIndex;
    }
  }
  const firstMarker = markers.length > 0 ? markers[0] : Infinity;
  if (sorted.length > 0 && sorted[0].start > startIndex && firstMarker > sorted[0].start) {
    notes.push(`scene "${sorted[0].id}" moved from step ${sorted[0].start} to step ${startIndex} so that the first steps belong to a scene`);
    sorted[0].start = startIndex;
  }

  const kept: RawScene[] = [];
  for (const r of sorted) {
    if (markerAt.has(r.start)) {
      notes.push(`scene "${r.id}" dropped: a scene already starts at step ${r.start}`);
      continue;
    }
    if (kept.length > 0 && kept[kept.length - 1].start === r.start) {
      notes.push(`scene "${r.id}" dropped: another scene starts at step ${r.start}`);
      continue;
    }
    const previousMarker = markers.filter((m) => m < r.start).pop();
    if (previousMarker !== undefined && !kept.some((k) => k.start > previousMarker)) {
      const steps = r.start - previousMarker - 1;
      if (steps < limits.minStatements) {
        notes.push(`scene "${r.id}" dropped: fewer than ${limits.minStatements} steps since the scene at step ${previousMarker}`);
        continue;
      }
    }
    kept.push(r);
  }

  for (let again = true; again && kept.length > 1; ) {
    again = false;
    for (let i = 0; i < kept.length; i++) {
      const nextMarker = markers.find((m) => m > kept[i].start);
      const end = Math.min(i + 1 < kept.length ? kept[i + 1].start : usable, nextMarker ?? usable);
      if (end - kept[i].start >= limits.minStatements) continue;
      const hasPrevious = i > 0 || markers.some((m) => m < kept[i].start);
      const drop = !hasPrevious && i + 1 < kept.length ? i + 1 : i;
      notes.push(
        `scene "${kept[drop].id}" dropped: a scene with fewer than ${limits.minStatements} steps is merged into its neighbour`,
      );
      kept.splice(drop, 1);
      again = true;
      break;
    }
  }

  if (kept.length > limits.maxScenes) {
    notes.push(`${kept.length - limits.maxScenes} scene(s) dropped: more than ${limits.maxScenes} scenes`);
    kept.length = limits.maxScenes;
  }

  const scenes = kept.map((r, n): ProposedScene => {
    let base = slug(r.id);
    if (base === '' || !SCENE_ID_PATTERN.test(base)) base = `scene-${n + 1}`;
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
    used.add(id);
    if (id !== r.id) notes.push(`scene id "${r.id}" written as "${id}"`);
    let hint = r.hint.replace(/\s+/g, ' ').trim();
    if (hint === '') {
      hint = items[r.start].summary;
      notes.push(`scene "${id}" had no hint; the summary of its first step was used`);
    }
    return { insertBefore: r.start, id, hint };
  });
  return { scenes, notes };
}

export function stepRange(items: OutlineItem[]): [number, number] {
  const usable = usableCount(items);
  return [firstStep(items, usable), Math.max(usable - 1, 0)];
}

export function plainSummary(summary: string): string {
  return summary.replace(/"([^"]{30,})"/g, (match, inner: string) => (/[>[]|:nth-/.test(inner) ? '(a page element)' : match));
}

export function proposeVars(config: Config, items: OutlineItem[]): Record<string, string> {
  const usable = usableCount(items);
  const startIndex = firstStep(items, usable);
  const product: string[] = [];
  if (config.ai.title) product.push(`Product: ${config.ai.title}`);
  if (config.ai.description) product.push(`About: ${config.ai.description}`);
  const markers = items.filter((item) => item.kind === 'marker');
  const existing =
    markers.length > 0
      ? `Scenes that already exist (do not repeat them): ${markers.map((m) => `"${m.markerId}" (step ${m.index})`).join(', ')}`
      : '';
  const outline = items
    .slice(0, usable)
    .map((item) => (item.kind === 'marker' ? `[${item.index}] (scene "${item.markerId}" starts here)` : `[${item.index}] ${plainSummary(item.summary)}`))
    .join('\n');
  return {
    product: product.join('\n'),
    existing,
    outline,
    startNote: markers.length === 0 ? `The first scene starts at step ${startIndex}.` : '',
    maxScenes: String(config.ai.propose.maxScenes),
    minStatements: String(config.ai.propose.minStatements),
  };
}

export interface GenerateProposalOptions {
  retries?: number;
  settingsPath?: string;
}

export async function generateProposal(
  client: LlmClient,
  config: Config,
  items: OutlineItem[],
  opts: GenerateProposalOptions = {},
): Promise<Proposal> {
  const limits: Limits = { maxScenes: config.ai.propose.maxScenes, minStatements: config.ai.propose.minStatements };
  const vars = proposeVars(config, items);
  const system = renderTemplate(config.ai.prompt.proposeSystem, vars, 'ai.prompt.proposeSystem');
  const user = renderTemplate(config.ai.prompt.propose, vars, 'ai.prompt.propose');

  const forServer = z.object({
    scenes: z.array(z.object({ start: z.number().int(), id: z.string(), hint: z.string() })).min(1).max(limits.maxScenes * 2),
  });
  const existing = items.filter((item) => item.kind === 'marker').length;
  const [firstStart, lastStart] = stepRange(items);
  const validating = z
    .object({ scenes: z.array(z.object({ start: z.number(), id: z.string(), hint: z.string() })) })
    .transform((raw) => ({ ...normalizeScenes(raw.scenes, items, limits), proposed: raw.scenes.map((s) => s.start) }))
    .superRefine((value, ctx) => {
      if (value.scenes.length === 0 && existing === 0) {
        const notes = value.notes.length > 0 ? ` (${value.notes.join('; ')})` : '';
        ctx.addIssue({
          code: 'custom',
          message: `no usable scene: you proposed the starts ${value.proposed.join(', ') || '(none)'}, but a start must be one of the step numbers in square brackets from ${firstStart} to ${lastStart}${notes}`,
          path: ['scenes'],
        });
      }
    });

  const result = await chatJson(client, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: validating,
    jsonSchema: toJsonSchema(forServer),
    name: 'scenes',
    retries: opts.retries,
    settingsPath: opts.settingsPath,
  });
  return {
    scenes: result.value.scenes,
    notes: result.value.notes,
    attempts: result.attempts,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoning: result.reasoning,
  };
}
