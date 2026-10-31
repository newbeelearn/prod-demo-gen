import * as fs from 'node:fs';
import { applyEdits, type ApplyResult } from '../ast/apply';
import { EditsFileSchema, normalizeEditsFile } from '../ast/edits';
import { outlineSpec, type OutlineResult } from '../ast/outline';
import { scaffoldEdits } from '../ast/scaffold';
import { specFile } from '../project';

export interface SpecToolOptions {
  root?: string;
  dryRun?: boolean;
}

function specOrThrow(demo: string, root: string): string {
  const file = specFile(demo, root);
  if (!fs.existsSync(file)) throw new Error(`spec not found: ${file}`);
  return file;
}

export function outlineDemo(demo: string, opts: SpecToolOptions = {}): OutlineResult {
  return outlineSpec(specOrThrow(demo, opts.root ?? process.cwd()));
}

export function applyDemoEdits(demo: string, editsFile: string, opts: SpecToolOptions = {}): ApplyResult {
  const file = specOrThrow(demo, opts.root ?? process.cwd());
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(editsFile, 'utf8'));
  } catch (e) {
    throw new Error(`${editsFile}: cannot read JSON (${(e as Error).message})`);
  }
  const parsed = EditsFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`${editsFile}: invalid edits (${issues})`);
  }
  const { basedOn, edits } = normalizeEditsFile(parsed.data);
  return applyEdits(file, edits, { dryRun: opts.dryRun, basedOn });
}

export function scaffoldDemoMarkers(demo: string, every: number, opts: SpecToolOptions = {}): ApplyResult {
  const file = specOrThrow(demo, opts.root ?? process.cwd());
  const edits = scaffoldEdits(outlineSpec(file).items, every);
  if (edits.length === 0) return { text: fs.readFileSync(file, 'utf8'), inserted: 0 };
  return applyEdits(file, edits, { dryRun: opts.dryRun });
}
