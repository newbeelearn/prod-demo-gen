import type { AiScene, Config } from '../schemas/index';
import { diffText, trimText, type TextChange } from './evidence';

export type Level = 'steps' | 'hint' | 'text' | 'facts' | 'images';
export const LEVELS: Level[] = ['steps', 'hint', 'text', 'facts', 'images'];

export type Position = 'only' | 'first' | 'middle' | 'last';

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

export function productWarning(config: Config): string | null {
  if (config.ai.title || config.ai.description) return null;
  return 'ai.title and ai.description are not set: the model does not know what the product is. Set them in pdg.config.ts or demos/<name>/demo.config.ts (ai: { title, description }).';
}

export function assembleBrief(
  config: Config,
  scene: SceneEvidence,
  index: number,
  total: number,
  previous: { id: string; narration: string }[],
): Brief {
  const settings = config.ai.brief;
  return {
    sceneId: scene.id,
    position: positionOf(index, total),
    title: config.ai.title,
    description: config.ai.description,
    context: config.ai.context,
    style: config.ai.style,
    minChars: config.ai.minChars,
    maxChars: config.ai.maxChars,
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
  };
}
