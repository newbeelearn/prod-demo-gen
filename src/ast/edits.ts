import { z } from 'zod';
import { SCENE_ID_PATTERN } from '../schemas/index';

export const EditSchema = z
  .object({
    insertBefore: z.number().int().min(0).optional(),
    before: z
      .string()
      .regex(/^[1-9][0-9]*:[0-9a-f]{4,40}$/, 'before must look like 1:a3f9c1 (occurrence:hash)')
      .optional(),
    id: z.string().regex(SCENE_ID_PATTERN, 'scene id must be kebab-case'),
    narration: z.string().nullable().optional(),
    caption: z.string().optional(),
    tts: z.string().optional(),
    voice: z.string().optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
    ai: z.string().optional(),
    zoom: z.boolean().optional(),
  })
  .refine((e) => (e.insertBefore === undefined) !== (e.before === undefined), {
    message: 'give exactly one of insertBefore and before',
  });

export const EditsFileSchema = z.union([
  z.array(EditSchema),
  z.object({ basedOn: z.string().optional(), edits: z.array(EditSchema) }),
]);

export type Edit = z.infer<typeof EditSchema>;
export type ResolvedEdit = Omit<Edit, 'insertBefore' | 'before'> & { insertBefore: number };

export function normalizeEditsFile(data: z.infer<typeof EditsFileSchema>): {
  basedOn: string | undefined;
  edits: Edit[];
} {
  if (Array.isArray(data)) return { basedOn: undefined, edits: data };
  return { basedOn: data.basedOn, edits: data.edits };
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function tsString(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export interface AnchorItem {
  index: number;
  anchor: string;
  hash: string;
}

export function resolveEdits(edits: Edit[], items: AnchorItem[]): { edits: ResolvedEdit[]; errors: string[] } {
  const resolved: ResolvedEdit[] = [];
  const errors: string[] = [];
  edits.forEach((edit, i) => {
    const label = `edit ${i + 1} ("${edit.id}")`;
    if (edit.insertBefore !== undefined) {
      const { before: _before, ...rest } = edit;
      resolved.push({ ...rest, insertBefore: edit.insertBefore });
      return;
    }
    const match = /^([1-9][0-9]*):([0-9a-f]+)$/.exec(edit.before ?? '');
    if (match === null) {
      errors.push(`${label}: "before" must look like 1:a3f9c1`);
      return;
    }
    const occurrence = Number(match[1]);
    const candidates = items.filter(
      (item) => Number(item.anchor.split(':')[0]) === occurrence && item.hash.startsWith(match[2]),
    );
    if (candidates.length === 0) {
      errors.push(`${label}: anchor "${edit.before}" not found (did the file change? run "pdg outline" again)`);
      return;
    }
    if (candidates.length > 1) {
      errors.push(
        `${label}: anchor "${edit.before}" is ambiguous (statements ${candidates.map((c) => c.index).join(', ')}); use insertBefore`,
      );
      return;
    }
    const { before: _b, insertBefore: _i, ...rest } = edit;
    resolved.push({ ...rest, insertBefore: candidates[0].index });
  });
  return { edits: resolved, errors };
}

export function validateEdits(edits: ResolvedEdit[], statementCount: number, existingIds: string[]): string[] {
  const errors: string[] = [];
  const seen = new Set(existingIds);
  edits.forEach((edit, i) => {
    const label = `edit ${i + 1} ("${edit.id}")`;
    if (edit.insertBefore > statementCount) {
      errors.push(
        `${label}: insertBefore ${edit.insertBefore} is beyond the end (the test has ${statementCount} statements, valid values are 0 to ${statementCount})`,
      );
    }
    if (seen.has(edit.id)) errors.push(`${label}: scene id already exists`);
    seen.add(edit.id);
    if (edit.narration !== undefined && edit.narration !== null && oneLine(edit.narration) === '') {
      errors.push(`${label}: narration is empty`);
    }
    for (const key of ['caption', 'tts', 'voice', 'ai'] as const) {
      const value = edit[key];
      if (value !== undefined && oneLine(value) === '') errors.push(`${label}: ${key} is empty`);
    }
  });
  return errors;
}

export function markerStatement(edit: Edit): string {
  const narration = edit.narration === undefined || edit.narration === null ? null : oneLine(edit.narration);
  const options: string[] = [];
  if (edit.caption !== undefined) options.push(`caption: ${tsString(oneLine(edit.caption))}`);
  if (edit.tts !== undefined) options.push(`tts: ${tsString(oneLine(edit.tts))}`);
  if (edit.voice !== undefined) options.push(`voice: ${tsString(oneLine(edit.voice))}`);
  if (edit.padMs !== undefined) options.push(`padMs: ${edit.padMs}`);
  if (edit.offsetMs !== undefined) options.push(`offsetMs: ${edit.offsetMs}`);
  if (edit.ai !== undefined) options.push(`ai: ${tsString(oneLine(edit.ai))}`);
  if (edit.zoom !== undefined) options.push(`zoom: ${edit.zoom}`);

  const args = [tsString(edit.id)];
  if (narration !== null) args.push(tsString(narration));
  else if (options.length > 0) args.push('null');
  if (options.length > 0) args.push(`{ ${options.join(', ')} }`);
  return `await demo.scene(${args.join(', ')});`;
}
