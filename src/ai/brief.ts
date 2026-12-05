import type { AiScene, Config } from '../schemas/index';
import { diffText, trimText, type TextChange } from './evidence';

export type Level = 'steps' | 'hint' | 'text' | 'facts' | 'images';
export const LEVELS: Level[] = ['steps', 'hint', 'text', 'facts', 'images'];

export type Position = 'only' | 'first' | 'middle' | 'last';

export type PromptSettings = Config['ai']['prompt'];

export interface FactsResult {
  facts: string[];
  change: string;
}

export interface Brief {
  sceneId: string;
  position: Position;
  title: string | undefined;
  description: string | undefined;
  context: string | undefined;
  style: string;
  minChars: number;
  maxChars: number;
  steps: string[];
  ai: AiScene | null;
  textAfter: string | null;
  change: TextChange | null;
  facts: FactsResult | null;
  images: { before: string; after: string } | null;
  previous: { id: string; narration: string }[];
  prompt?: PromptSettings;
}

export interface SceneEvidence {
  id: string;
  steps: string[];
  ai: AiScene | null;
  textBefore: string | null;
  textAfter: string | null;
  images: { before: string; after: string } | null;
}

export function positionOf(index: number, total: number): Position {
  if (total <= 1) return 'only';
  if (index === 0) return 'first';
  if (index === total - 1) return 'last';
  return 'middle';
}

export function resolveStyle(config: Config): { text: string; minChars: number; maxChars: number } {
  const entry: string | { text: string; minChars?: number; maxChars?: number } | undefined =
    config.ai.styles[config.ai.style];
  if (entry === undefined) {
    return { text: config.ai.style, minChars: config.ai.minChars, maxChars: config.ai.maxChars };
  }
  if (typeof entry === 'string') {
    return { text: entry, minChars: config.ai.minChars, maxChars: config.ai.maxChars };
  }
  return {
    text: entry.text,
    minChars: entry.minChars ?? config.ai.minChars,
    maxChars: entry.maxChars ?? config.ai.maxChars,
  };
}

export function styleWarning(config: Config): string | null {
  if (config.ai.styles[config.ai.style] !== undefined || /\s/.test(config.ai.style)) return null;
  return `ai.style "${config.ai.style}" is not a known style (known: ${Object.keys(config.ai.styles).join(', ')}); it is used as the style text itself`;
}

export function productWarning(config: Config): string | null {
  if (config.ai.title || config.ai.description) return null;
  return 'ai.title and ai.description are not set: the model does not know what the product is. Set them in pdg.config.json or demos/<name>/demo.config.json ("ai": { "title": ..., "description": ... }).';
}

export function limitWarning(config: Config): string | null {
  const limit = resolveStyle(config).maxChars;
  if (limit <= 1000) return null;
  return `the longest narration is set to ${limit} characters (ai.maxChars or the style's maxChars); this is not the model's token limit, which is ai.narration.maxTokens`;
}

export function configWarnings(config: Config): string[] {
  return [productWarning(config), styleWarning(config), limitWarning(config)].filter((w): w is string => w !== null);
}

export function assembleBrief(
  config: Config,
  scene: SceneEvidence,
  index: number,
  total: number,
  previous: { id: string; narration: string }[],
): Brief {
  const settings = config.ai.brief;
  const style = resolveStyle(config);
  return {
    sceneId: scene.id,
    position: positionOf(index, total),
    title: config.ai.title,
    description: config.ai.description,
    context: config.ai.context,
    style: style.text,
    minChars: style.minChars,
    maxChars: style.maxChars,
    steps: scene.steps,
    ai: scene.ai,
    textAfter: scene.textAfter === null ? null : trimText(scene.textAfter, settings.maxTextChars),
    change:
      scene.textBefore !== null && scene.textAfter !== null
        ? diffText(scene.textBefore, scene.textAfter, settings.maxChangeLines)
        : null,
    facts: null,
    images: scene.images,
    previous: settings.previousScenes === 0 ? [] : previous.slice(-settings.previousScenes),
    prompt: config.ai.prompt,
  };
}
