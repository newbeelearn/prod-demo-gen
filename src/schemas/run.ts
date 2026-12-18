import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';
import { ConfigSchema } from './config';

export const RunSchema = z.object({
  version: z.literal(1),
  mode: z.enum(['collect', 'record', 'observe']),
  demo: z.string().regex(SCENE_ID_PATTERN, 'demo name must be kebab-case'),
  outDir: z.string().min(1),
  config: ConfigSchema,
  // a recording of another format (outputs.formats with mode record): its own folder and window
  take: z
    .object({
      name: z.string().regex(SCENE_ID_PATTERN),
      dir: z.string().min(1),
      mobile: z.boolean(),
    })
    .optional(),
});

export type Run = z.output<typeof RunSchema>;
