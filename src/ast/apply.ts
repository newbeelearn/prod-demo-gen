import * as fs from 'node:fs';
import { markerStatement, resolveEdits, validateEdits, type Edit } from './edits';
import { applyInsertions } from './insert';
import { outlineSource } from './outline';
import { fileHash, parseSpec } from './source';

export interface ApplyOptions {
  dryRun?: boolean;
  basedOn?: string;
}

export interface ApplyResult {
  text: string;
  inserted: number;
}

export function applyEdits(file: string, edits: Edit[], opts: ApplyOptions = {}): ApplyResult {
  const source = fs.readFileSync(file, 'utf8');
  if (opts.basedOn !== undefined && opts.basedOn !== fileHash(source)) {
    throw new Error(
      `${file} changed since the outline (basedOn ${opts.basedOn}, now ${fileHash(source)}); run "pdg outline" again`,
    );
  }

  const outline = outlineSource(source, file);
  const spec = parseSpec(source, file);
  const existingIds = outline.items.map((i) => i.markerId).filter((id): id is string => id !== null);

  const resolved = resolveEdits(edits, outline.items);
  const errors = [...resolved.errors, ...validateEdits(resolved.edits, spec.statements.length, existingIds)];
  if (errors.length > 0) throw new Error(`cannot apply the edits:\n- ${errors.join('\n- ')}`);

  const groups = new Map<number, string[]>();
  for (const edit of resolved.edits) {
    const list = groups.get(edit.insertBefore) ?? [];
    list.push(markerStatement(edit));
    groups.set(edit.insertBefore, list);
  }

  const text = applyInsertions(spec, groups);
  if (!opts.dryRun) fs.writeFileSync(file, text);
  return { text, inserted: resolved.edits.length };
}
