import { z } from 'zod';

export const SCENE_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const NarrationSceneSchema = z.object({
  id: z.string().regex(SCENE_ID_PATTERN, 'scene id must be kebab-case'),
  order: z.number().int().min(0),
  narration: z.string().min(1).nullable(),
  caption: z.string().min(1).nullable(),
  tts: z.string().min(1).nullable(),
  padMs: z.number().int().min(0).nullable(),
  offsetMs: z.number().int().min(0),
  // a voice for this scene only; without it the scene uses tts.voice
  voice: z.string().min(1).optional(),
});

export const NarrationFileSchema = z
  .object({
    version: z.literal(1),
    demo: z.string().min(1),
    scenes: z.array(NarrationSceneSchema),
  })
  .refine((f) => new Set(f.scenes.map((s) => s.id)).size === f.scenes.length, {
    message: 'duplicate scene id',
    path: ['scenes'],
  });

export type NarrationScene = z.infer<typeof NarrationSceneSchema>;
export type NarrationFile = z.infer<typeof NarrationFileSchema>;