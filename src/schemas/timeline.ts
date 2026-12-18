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
    // false when the scene opted out of the automatic zoom (demo.scene option zoom: false); missing means true
    zoom: z.boolean().optional(),
  })
  .refine((s) => s.endMs >= s.startMs, {
    message: 'endMs must be >= startMs',
    path: ['endMs'],
  });

const BoxSchema = z.object({ x: z.number(), y: z.number(), width: z.number().min(0), height: z.number().min(0) });

// What the page did while recording, in video pixels: clicks, typing and selects (from the page), and demo.focus() shots.
export const TimelineActionSchema = z.object({
  atMs: z.number().int().min(0),
  kind: z.enum(['click', 'type', 'select', 'focus']),
  scene: z.string().nullable(),
  x: z.number(),
  y: z.number(),
  box: BoxSchema.nullable(),
  pauseMs: z.number().int().min(0).optional(),
  zoom: z.number().positive().optional(),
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
    // missing in recordings made before the camera existed
    actions: z.array(TimelineActionSchema).optional(),
    // the address of the page when the first scene started (shown in the browser frame)
    pageUrl: z.string().nullable().optional(),
  })
  .refine((f) => f.scenes.every((s, i) => i === 0 || s.startMs >= f.scenes[i - 1].endMs), {
    message: 'scenes overlap or are out of order',
    path: ['scenes'],
  });

export type TimelineScene = z.infer<typeof TimelineSceneSchema>;
export type TimelineAction = z.infer<typeof TimelineActionSchema>;
export type TimelineFile = z.infer<typeof TimelineFileSchema>;