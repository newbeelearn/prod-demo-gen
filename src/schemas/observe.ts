import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';

export const AiSceneSchema = z.object({
  hint: z.string().min(1).optional(),
  context: z.string().min(1).optional(),
  instructions: z.string().min(1).optional(),
});

export const ObserveStateSchema = z.object({
  index: z.number().int().min(0),
  label: z.string().min(1),
  url: z.string(),
  title: z.string(),
  screenshot: z.string().nullable(),
  text: z.string().nullable(),
  fullText: z.string().nullable().optional(),
  aria: z.string().nullable(),
  textChars: z.number().int().min(0),
  error: z.string().nullable(),
});

export const ObserveSceneSchema = z.object({
  id: z.string().regex(SCENE_ID_PATTERN),
  order: z.number().int().min(0),
  narration: z.string().nullable(),
  caption: z.string().nullable(),
  ai: AiSceneSchema.nullable(),
  before: z.number().int().min(0),
  after: z.number().int().min(0).nullable(),
});

export const ObserveFileSchema = z.object({
  specHash: z.string().optional(),
  version: z.literal(1),
  demo: z.string().regex(SCENE_ID_PATTERN),
  viewport: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  states: z.array(ObserveStateSchema),
  scenes: z.array(ObserveSceneSchema),
});

export type AiScene = z.output<typeof AiSceneSchema>;
export type ObserveState = z.output<typeof ObserveStateSchema>;
export type ObserveScene = z.output<typeof ObserveSceneSchema>;
export type ObserveFile = z.output<typeof ObserveFileSchema>;
