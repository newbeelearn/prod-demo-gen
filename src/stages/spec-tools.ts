import * as fs from 'node:fs';
import { applyEdits, type ApplyResult } from '../ast/apply';
import { EditsFileSchema, normalizeEditsFile } from '../ast/edits';
import { outlineSpec, type OutlineResult } from '../ast/outline';
import { scaffoldEdits } from '../ast/scaffold';
import { removeScene, updateScene, type SceneChange, type SceneEditResult } from '../ast/scene-edit';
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

export function editDemoScene(demo: string, id: string, change: SceneChange, opts: SpecToolOptions = {}): SceneEditResult {
  return updateScene(specOrThrow(demo, opts.root ?? process.cwd()), id, change, { dryRun: opts.dryRun });
}

export function removeDemoScene(demo: string, id: string, opts: SpecToolOptions = {}): SceneEditResult {
  return removeScene(specOrThrow(demo, opts.root ?? process.cwd()), id, { dryRun: opts.dryRun });
}

export interface SceneFlags {
  narration?: string;
  silent?: boolean;
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: string;
  offsetMs?: string;
  ai?: string;
  zoom?: string;
  clear?: string;
  rename?: string;
}

const CLEARABLE = ['caption', 'tts', 'voice', 'padMs', 'offsetMs', 'ai', 'zoom'] as const;

function zoomFlag(value: string | undefined): boolean | null | undefined {
  if (value === undefined) return undefined;
  if (value === 'off') return false;
  if (value === 'on') return null;
  throw new Error('--zoom must be on or off');
}

function wholeNumber(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === '' || !Number.isInteger(n) || n < 0) throw new Error(`${flag} must be a whole number of 0 or more`);
  return n;
}

export function sceneChangeFromFlags(flags: SceneFlags): SceneChange {
  if (flags.narration !== undefined && flags.silent === true) throw new Error('give only one of --narration and --silent');
  const change: SceneChange = {
    id: flags.rename,
    narration: flags.silent === true ? null : flags.narration,
    caption: flags.caption,
    tts: flags.tts,
    voice: flags.voice,
    padMs: wholeNumber(flags.padMs, '--pad-ms'),
    offsetMs: wholeNumber(flags.offsetMs, '--offset-ms'),
    ai: flags.ai,
    zoom: zoomFlag(flags.zoom),
  };
  const names = (flags.clear ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');
  for (const name of names) {
    if (!(CLEARABLE as readonly string[]).includes(name)) {
      throw new Error(`--clear: unknown option "${name}" (use ${CLEARABLE.join(', ')})`);
    }
    const key = name as (typeof CLEARABLE)[number];
    if (change[key] !== undefined) throw new Error(`--clear ${name}: do not also set it`);
    change[key] = null;
  }
  if (Object.values(change).every((v) => v === undefined)) throw new Error('nothing to change; see: pdg scene --help');
  return change;
}
