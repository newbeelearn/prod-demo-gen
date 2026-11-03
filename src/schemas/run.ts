import { z } from 'zod';
import { SCENE_ID_PATTERN } from './narration';
import { ConfigSchema } from './config';

export const RunSchema = z.object({
  version: z.literal(1),
  mode: z.enum(['collect', 'record', 'observe']),
  demo: z.string().regex(SCENE_ID_PATTERN, 'demo name must be kebab-case'),
  outDir: z.string().min(1),
  config: ConfigSchema,
});

export type Run = z.output<typeof RunSchema>;
