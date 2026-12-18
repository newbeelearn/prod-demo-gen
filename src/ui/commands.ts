import { z } from 'zod';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { LEVELS } from '../ai/brief';
import { STAGE_NAMES } from '../pipeline/orchestrator';

const Name = z.string().regex(SCENE_ID_PATTERN, 'must be kebab-case');
const Text = z.string().trim().min(1);
const Url = z.string().regex(/^(https?|file):\/\/\S+$/, 'must start with http://, https:// or file://');
const Stage = z.enum(STAGE_NAMES);
const Count = z.number().int().min(1);

const Placement = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('append') }).strict(),
  z.object({ kind: z.literal('after'), scene: Name }).strict(),
  z.object({ kind: z.literal('replace'), scene: Name }).strict(),
]);

const Jobs = {
  new: z.object({ demo: Name, url: Url }).strict(),
  run: z
    .object({
      demo: Name,
      from: Stage.optional(),
      to: Stage.optional(),
      force: z.boolean().optional(),
      mock: z.boolean().optional(),
      draft: z.boolean().optional(),
      headed: z.boolean().optional(),
      redoAudio: z.array(Name).optional(),
      narrate: z.boolean().optional(),
    })
    .strict(),
  lint: z.object({ demo: Name }).strict(),
  preview: z.object({ demo: Name }).strict(),
  propose: z.object({ demo: Name, apply: z.boolean().optional(), dryRun: z.boolean().optional() }).strict(),
  narrate: z
    .object({
      demo: Name,
      level: z.enum(LEVELS).optional(),
      dryRun: z.boolean().optional(),
      samples: Count.optional(),
      regenerate: z.array(Name).optional(),
      rewrite: z.boolean().optional(),
      instruction: Text.optional(),
      caption: z.boolean().optional(),
    })
    .strict(),
  stitch: z.object({ demo: Name, placement: Placement.optional(), dryRun: z.boolean().optional() }).strict(),
  codegen: z
    .object({
      demo: Name,
      url: Url.optional(),
      placement: Placement.optional(),
      noStitch: z.boolean().optional(),
      dryRun: z.boolean().optional(),
      loadStorage: Text.optional(),
      saveStorage: Text.optional(),
    })
    .strict(),
  author: z
    .object({
      demo: Name,
      url: Url.optional(),
      goals: z.array(Text).min(1),
      steps: Count.optional(),
      vision: z.enum(['off', 'screenshot']).optional(),
      headed: z.boolean().optional(),
      loadStorage: Text.optional(),
      placement: Placement.optional(),
      fresh: z.boolean().optional(),
      dryRun: z.boolean().optional(),
      narrate: z.boolean().optional(),
    })
    .strict(),
} as const;

export type JobCommand = keyof typeof Jobs;
export const JOB_COMMANDS = Object.keys(Jobs) as JobCommand[];

export interface JobRequest {
  command: JobCommand;
  demo: string;
  argv: string[];
}

function issuesOf(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.map(String).join('.') || '(options)'}: ${i.message}`).join('; ');
}

function placementFlags(p: z.infer<typeof Placement> | undefined): string[] {
  if (p === undefined) return [];
  if (p.kind === 'append') return ['--append'];
  return value(p.scene, `--${p.kind}`);
}

function flag(on: boolean | undefined, name: string): string[] {
  return on === true ? [name] : [];
}

// --name=value keeps a value that starts with "-" from being read as an option
function value(v: string | number | undefined, name: string): string[] {
  return v === undefined ? [] : [`${name}=${String(v)}`];
}

export function jobRequest(command: string, options: unknown): JobRequest {
  if (!(JOB_COMMANDS as string[]).includes(command)) {
    throw new Error(`unknown command "${command}" (use ${JOB_COMMANDS.join(', ')})`);
  }
  const parsed = Jobs[command as JobCommand].safeParse(options ?? {});
  if (!parsed.success) throw new Error(`${command}: ${issuesOf(parsed.error)}`);
  const o = parsed.data as Record<string, any>;
  const demo = o.demo as string;
  let argv: string[];
  switch (command as JobCommand) {
    case 'new':
      argv = ['new', demo, ...value(o.url, '--url')];
      break;
    case 'run':
      argv = ['run', demo, ...value(o.from, '--from'), ...value(o.to, '--to'), ...flag(o.force, '--force'), ...flag(o.mock, '--mock'), ...flag(o.draft, '--draft'), ...flag(o.headed, '--headed'), ...(o.redoAudio !== undefined && o.redoAudio.length > 0 ? value(o.redoAudio.join(','), '--redo-audio') : []), ...flag(o.narrate, '--narrate')];
      break;
    case 'lint':
    case 'preview':
      argv = [command, demo];
      break;
    case 'propose':
      argv = ['propose', demo, ...flag(o.apply, '--apply'), ...flag(o.dryRun, '--dry-run')];
      break;
    case 'narrate':
      argv = ['narrate', demo, ...value(o.level, '--level'), ...flag(o.dryRun, '--dry-run'), ...value(o.samples, '--samples'), ...(o.regenerate !== undefined && o.regenerate.length > 0 ? value(o.regenerate.join(','), '--regenerate') : []), ...flag(o.rewrite, '--rewrite'), ...value(o.instruction, '--instruction'), ...flag(o.caption, '--caption')];
      break;
    case 'stitch':
      argv = ['stitch', demo, ...placementFlags(o.placement), ...flag(o.dryRun, '--dry-run')];
      break;
    case 'codegen':
      argv = ['codegen', demo, ...value(o.url, '--url'), ...placementFlags(o.placement), ...flag(o.noStitch, '--no-stitch'), ...flag(o.dryRun, '--dry-run'), ...value(o.loadStorage, '--load-storage'), ...value(o.saveStorage, '--save-storage')];
      break;
    case 'author':
      argv = ['author', demo, ...value(o.url, '--url'), ...(o.goals as string[]).flatMap((g) => value(g, '--goal')), ...value(o.steps, '--steps'), ...value(o.vision, '--vision'), ...flag(o.headed, '--headed'), ...value(o.loadStorage, '--load-storage'), ...placementFlags(o.placement), ...flag(o.fresh, '--fresh'), ...flag(o.dryRun, '--dry-run'), ...flag(o.narrate, '--narrate')];
      break;
  }
  return { command: command as JobCommand, demo, argv };
}

const SceneEdit = z
  .object({
    narration: Text.optional(),
    silent: z.boolean().optional(),
    caption: Text.optional(),
    tts: Text.optional(),
    voice: Text.optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
    ai: Text.optional(),
    zoom: z.enum(['on', 'off']).optional(),
    clear: z.array(z.enum(['caption', 'tts', 'voice', 'padMs', 'offsetMs', 'ai', 'zoom'])).optional(),
    rename: Name.optional(),
    remove: z.boolean().optional(),
  })
  .strict();

export function sceneArgv(demo: string, id: string, options: unknown): string[] {
  const parsed = SceneEdit.safeParse(options ?? {});
  if (!parsed.success) throw new Error(`scene: ${issuesOf(parsed.error)}`);
  const o = parsed.data;
  if (o.remove === true) return ['scene', demo, id, '--remove'];
  return [
    'scene',
    demo,
    id,
    ...value(o.narration, '--narration'),
    ...flag(o.silent, '--silent'),
    ...value(o.caption, '--caption'),
    ...value(o.tts, '--tts'),
    ...value(o.voice, '--voice'),
    ...value(o.padMs, '--pad-ms'),
    ...value(o.offsetMs, '--offset-ms'),
    ...value(o.ai, '--ai'),
    ...value(o.zoom, '--zoom'),
    ...(o.clear !== undefined && o.clear.length > 0 ? value(o.clear.join(','), '--clear') : []),
    ...value(o.rename, '--rename'),
  ];
}
