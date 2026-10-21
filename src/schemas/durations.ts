import { z } from 'zod';

export const DurationEntrySchema = z.object({
  file: z.string().min(1),
  durationMs: z.number().int().positive(),
  hash: z.string().regex(/^sha256:[0-9a-f]{64}$/, 'hash must be sha256:<64 hex chars>'),
});

export const DurationsFileSchema = z.object({
  version: z.literal(1),
  tts: z.object({
    baseURL: z.string().min(1),
    model: z.string().min(1),
    voice: z.string().min(1),
    speed: z.number().positive(),
  }),
  scenes: z.record(z.string(), DurationEntrySchema),
});

export type DurationEntry = z.infer<typeof DurationEntrySchema>;
export type DurationsFile = z.infer<typeof DurationsFileSchema>;