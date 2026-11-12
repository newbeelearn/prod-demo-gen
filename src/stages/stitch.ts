import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSource } from '../ast/outline';
import { recordedStatements } from '../ast/recorded';
import {
  describeMode,
  realStatementCount,
  stitchChoices,
  stitchSource,
  type StitchChoice,
  type StitchMode,
} from '../ast/stitch';
import { askChoice } from '../choice';
import { buildDir } from '../io';
import { specFile } from '../project';

export interface StitchOptions {
  root?: string;
  file?: string;
  mode?: StitchMode;
  dryRun?: boolean;
  interactive?: boolean;
  choose?: (choices: StitchChoice[]) => Promise<StitchMode | null>;
}

export interface StitchStageResult {
  demo: string;
  cancelled: boolean;
  mode: StitchMode | null;
  inserted: number;
  removed: number;
  droppedGoto: boolean;
  recordedFile: string;
  backup: string | null;
  text: string | null;
  dryRun: boolean;
}

export function recordedFileOf(demo: string, root: string = process.cwd()): string {
  return path.join(buildDir(demo, root), 'codegen.ts');
}

export function stitchModeFromFlags(flags: { append?: boolean; after?: string; replace?: string }): StitchMode | undefined {
  const given = [flags.append === true, flags.after !== undefined, flags.replace !== undefined].filter(Boolean).length;
  if (given > 1) throw new Error('give only one of --append, --after <scene> and --replace <scene>');
  if (flags.append === true) return { kind: 'append' };
  if (flags.after !== undefined) return { kind: 'after', scene: flags.after };
  if (flags.replace !== undefined) return { kind: 'replace', scene: flags.replace };
  return undefined;
}

async function askWhere(choices: StitchChoice[]): Promise<StitchMode | null> {
  const index = await askChoice(
    'Where should the recorded statements go?',
    choices.map((choice) => choice.label),
  );
  return index === null ? null : choices[index].mode;
}

export async function stitchDemo(demo: string, opts: StitchOptions = {}): Promise<StitchStageResult> {
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const recordedFile = opts.file ?? recordedFileOf(demo, root);
  if (!fs.existsSync(recordedFile)) {
    throw new Error(`recorded file not found: ${recordedFile} (record first with: pdg codegen ${demo})`);
  }
  const dryRun = opts.dryRun === true;

  const recorded = recordedStatements(fs.readFileSync(recordedFile, 'utf8'), recordedFile);
  const source = fs.readFileSync(spec, 'utf8');
  const items = outlineSource(source, spec).items;

  let mode: StitchMode | null = opts.mode ?? null;
  if (mode === null) {
    if (realStatementCount(items) === 0) {
      mode = { kind: 'append' };
    } else {
      const interactive = opts.interactive ?? process.stdin.isTTY === true;
      const choose = opts.choose ?? (interactive ? askWhere : null);
      if (choose === null) {
        throw new Error(
          'the spec already has statements; say where the recorded ones go: --append, --after <scene> or --replace <scene>',
        );
      }
      mode = await choose(stitchChoices(items));
      if (mode === null) {
        return {
          demo,
          cancelled: true,
          mode: null,
          inserted: 0,
          removed: 0,
          droppedGoto: false,
          recordedFile,
          backup: null,
          text: null,
          dryRun,
        };
      }
    }
  }

  const result = stitchSource(source, recorded, mode, spec);
  let backup: string | null = null;
  if (!dryRun) {
    const dir = buildDir(demo, root);
    fs.mkdirSync(dir, { recursive: true });
    backup = path.join(dir, 'spec.before-stitch.ts');
    fs.writeFileSync(backup, source);
    fs.writeFileSync(spec, result.text);
  }
  return {
    demo,
    cancelled: false,
    mode,
    inserted: result.inserted,
    removed: result.removed,
    droppedGoto: result.droppedGoto,
    recordedFile,
    backup,
    text: result.text,
    dryRun,
  };
}

export function formatStitch(result: StitchStageResult): string {
  if (result.cancelled || result.mode === null) return `${result.demo}: cancelled; nothing was changed`;
  const n = result.inserted;
  const removed = result.removed > 0 ? ` (removed ${result.removed})` : '';
  const goto = result.droppedGoto ? '; the recorded page.goto was left out because the spec already opens the page' : '';
  const lines = [`${result.demo}: inserted ${n} statement${n === 1 ? '' : 's'} ${describeMode(result.mode)}${removed}${goto}`];
  if (result.dryRun) {
    lines.push('(dry run: nothing was written)');
  } else {
    if (result.backup !== null) lines.push(`backup of the old spec: ${path.relative(process.cwd(), result.backup)}`);
    lines.push(`next: pdg propose ${result.demo} (scenes), then pdg narrate ${result.demo}`);
  }
  return lines.join('\n');
}
