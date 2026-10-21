import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';

export const TimelineSceneSchema = z
  .object({
    id: z.string().regex(SCENE_ID_PATTERN, 'scene id must be kebab-case'),
    startMs: z.number().int().min(0),
    narrationStartMs: z.number().int().min(0).nullable(),
    audioMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
    caption: z.string().nullable(),
    text: z.string().nullable(),
  })
  .refine((s) => s.endMs >= s.startMs, {
    message: 'endMs must be >= startMs',
    path: ['endMs'],
  });

export const TimelineFileSchema = z
  .object({
    version: z.literal(1),
    demo: z.string().min(1),
    video: z.string().min(1),
    size: z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
    preRollMs: z.number().int().min(0),
    scenes: z.array(TimelineSceneSchema),
  })
  .refine((f) => f.scenes.every((s, i) => i === 0 || s.startMs >= f.scenes[i - 1].endMs), {
    message: 'scenes overlap or are out of order',
    path: ['scenes'],
  });

export type TimelineScene = z.infer<typeof TimelineSceneSchema>;
export type TimelineFile = z.infer<typeof TimelineFileSchema>;