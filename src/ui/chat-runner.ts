import * as fs from 'node:fs';
import { z } from 'zod';
import type { ChatToolRunner, PendingCall } from '../ai/chat';
import { outlineSource } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { demoConfigFile, loadConfig, readConfigFile, writeConfigFile } from '../config-loader';
import { STAGE_NAMES } from '../pipeline/orchestrator';
import { specFile } from '../project';
import type { Config } from '../schemas/index';
import { readOutputs } from '../stages/outputs';
import { formatStatus, statusStage } from '../stages/status';
import { jobRequest, sceneArgv } from './commands';
import { BusyError, runCli, type CliOptions, type JobInfo, type JobRunner } from './jobs';

// The chat tools on the server: reads in process, scene edits through `pdg scene`,
// and the slow tools (narrate, author, run) as jobs, so they show in the Run tab and can be cancelled.

export const APPROVAL_TOOLS = new Set(['reauthor_scene', 'add_scene', 'run_demo', 'regenerate_audio']);

export interface ChatRunnerOptions {
  root: string;
  cli: CliOptions;
  runner: JobRunner;
  demo: string;
  headed: boolean;
}

const Scene = z.string().min(1);
const Text = z.string().trim().min(1);
const Stage = z.enum(STAGE_NAMES);
const ARGS: Record<string, z.ZodType> = {
  list_scenes: z.object({}),
  show_scene: z.object({ scene: Scene }),
  set_narration: z.object({ scene: Scene, narration: Text }),
  rewrite_narration: z.object({ scene: Scene, instruction: Text }),
  set_caption: z.object({ scene: Scene, caption: Text }),
  write_caption: z.object({ scene: Scene, instruction: Text }),
  set_pause: z.object({ scene: Scene, padMs: z.coerce.number().int().min(0) }),
  reauthor_scene: z.object({ scene: Scene, goal: Text }),
  add_scene: z.object({ goal: Text, after: Scene.optional() }),
  remove_scene: z.object({ scene: Scene }),
  run_demo: z.object({ draft: z.boolean(), from: Stage.optional(), to: Stage.optional() }),
  pipeline_status: z.object({}),
  set_voice: z.object({ voice: Text, scene: Scene.optional() }),
  regenerate_audio: z.object({ scene: Scene.optional() }),
};

const TAIL_LINES = 20;

export function parseToolArguments(call: PendingCall): Record<string, any> {
  const schema = ARGS[call.name];
  if (schema === undefined) throw new Error(`unknown tool "${call.name}"; use one of: ${Object.keys(ARGS).join(', ')}`);
  let raw: unknown;
  try {
    raw = call.arguments.trim() === '' ? {} : JSON.parse(call.arguments);
  } catch {
    throw new Error(`the arguments of ${call.name} are not JSON: ${call.arguments.slice(0, 200)}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${call.name}: ${parsed.error.issues.map((i) => `${i.path.map(String).join('.') || '(arguments)'}: ${i.message}`).join('; ')}`);
  }
  return parsed.data as Record<string, any>;
}

export function describeScene(s: SceneEntry): string {
  if (s.fields === null) return `- ${s.id}: (written as code, change it in the spec: ${s.reason ?? 'not a plain marker'})`;
  const f = s.fields;
  const parts = [f.narration === null ? '(silent)' : JSON.stringify(f.narration)];
  if (f.caption !== undefined) parts.push(`caption ${JSON.stringify(f.caption)}`);
  if (f.tts !== undefined) parts.push(`spoken as ${JSON.stringify(f.tts)}`);
  if (f.voice !== undefined) parts.push(`voice ${f.voice}`);
  if (f.padMs !== undefined) parts.push(`pause ${f.padMs} ms`);
  if (f.offsetMs !== undefined) parts.push(`starts ${f.offsetMs} ms late`);
  if (f.ai !== undefined) parts.push(`ai hint ${JSON.stringify(f.ai)}`);
  return `- ${s.id}: ${parts.join(', ')}`;
}

function readScenes(root: string, demo: string): { source: string; file: string; scenes: SceneEntry[] } {
  const file = specFile(demo, root);
  const source = fs.readFileSync(file, 'utf8');
  return { source, file, scenes: sceneListOf(source, file) };
}

export function chatSystemPrompt(root: string, demo: string, config: Config): string {
  const lines = [`You help the user improve the narrated product demo video "${demo}", scene by scene.`];
  if (config.ai.title) lines.push(`Product: ${config.ai.title}`);
  if (config.ai.description) lines.push(`About: ${config.ai.description}`);
  lines.push(
    'Use the tools to look at the demo and to change it. Use the scene ids exactly as listed.',
    'reauthor_scene, add_scene, run_demo and regenerate_audio take minutes; the user approves them before they run.',
    'When a run fails in the test, its error names the scene, the statement, the reason and what covered the element; explain that in plain words and, when the page has changed, offer reauthor_scene for that scene.',
    'After a change, tell the user in one or two sentences what changed and which stages are now out of date. Do not run the pipeline unless the user asks for it. When a request is unclear, ask instead of guessing.',
    `The voice of the demo is ${config.tts.voice}; a scene can have its own voice.`,
  );
  let scenes: string[];
  try {
    const list = readScenes(root, demo).scenes;
    scenes = list.length === 0 ? ['(no scenes yet)'] : list.map(describeScene);
  } catch (e) {
    scenes = [`(the spec cannot be read: ${(e as Error).message})`];
  }
  lines.push('The demo has these scenes, in order:', ...scenes);
  try {
    const stages = statusStage(demo, { root, config });
    lines.push(`Pipeline: ${stages.map((s) => `${s.stage} ${s.state === 'done' ? 'up to date' : s.state === 'stale' ? 'out of date' : 'not run'}`).join(', ')}.`);
  } catch {
    // no status line when the build files cannot be read
  }
  // what the vision check of the review sheet found: the scene may need other narration or other steps
  const misfits = (readOutputs(demo, root)?.review ?? []).filter((r) => r.verdict !== null && !r.verdict.fits);
  if (misfits.length > 0) {
    lines.push(
      'The review of the last render found pictures that may not fit their narration (a guess of the vision model; the user decides):',
      ...misfits.map((r) => `- ${r.scene}: ${r.verdict?.problem}`),
    );
  }
  return lines.join('\n');
}

export function createChatTools(opts: ChatRunnerOptions): ChatToolRunner {
  let current: string | null = null;

  const sceneOf = (id: string): SceneEntry => {
    const { scenes } = readScenes(opts.root, opts.demo);
    const scene = scenes.find((s) => s.id === id);
    if (scene === undefined) throw new Error(`scene "${id}" not found (scenes: ${scenes.map((s) => s.id).join(', ') || 'none'})`);
    return scene;
  };

  const edit = async (scene: string, change: Record<string, unknown>): Promise<string> => {
    sceneOf(scene);
    const outcome = await runCli(opts.cli, sceneArgv(opts.demo, scene, change));
    if (!outcome.ok) throw new Error(outcome.error ?? outcome.lines.join('\n'));
    const after = change.remove === true ? null : sceneOf(scene);
    return after === null ? `Done. The marker of scene "${scene}" was removed.` : `Done. The scene now:\n${describeScene(after)}`;
  };

  const job = (command: string, options: Record<string, unknown>, log: (line: string) => void): Promise<string> => {
    const request = jobRequest(command, { demo: opts.demo, ...options });
    let info: JobInfo;
    try {
      info = opts.runner.start(request.command, request.demo, request.argv);
    } catch (e) {
      if (e instanceof BusyError) throw new Error(`${e.message}; wait for it or cancel it in the Run tab`);
      throw e;
    }
    current = info.id;
    return new Promise((resolve, reject) => {
      const onLine = (id: string, line: string): void => {
        if (id === info.id) log(line);
      };
      const onEnd = (ended: JobInfo): void => {
        if (ended.id !== info.id) return;
        opts.runner.off('line', onLine);
        opts.runner.off('end', onEnd);
        current = null;
        const tail = opts.runner.lines(info.id).slice(-TAIL_LINES).join('\n');
        if (ended.state === 'done') resolve(`Done (pdg ${request.argv.join(' ')}). Last output:\n${tail}`);
        else reject(new Error(`pdg ${command} ${ended.state}${ended.error !== null ? `: ${ended.error}` : ''}\nLast output:\n${tail}`));
      };
      opts.runner.on('line', onLine);
      opts.runner.on('end', onEnd);
    });
  };

  return {
    needsApproval: (name: string): boolean => APPROVAL_TOOLS.has(name),
    cancel: (): void => {
      if (current !== null) opts.runner.cancel(current);
    },
    run: async (call: PendingCall, log: (line: string) => void): Promise<string> => {
      const a = parseToolArguments(call);
      switch (call.name) {
        case 'list_scenes': {
          const { scenes } = readScenes(opts.root, opts.demo);
          return scenes.length === 0 ? 'The demo has no scenes yet.' : scenes.map(describeScene).join('\n');
        }
        case 'show_scene': {
          const scene = sceneOf(a.scene);
          const { source, file } = readScenes(opts.root, opts.demo);
          const items = outlineSource(source, file).items;
          const start = items.findIndex((item) => item.markerId === a.scene);
          const steps: string[] = [];
          for (let i = start + 1; i < items.length && items[i].kind !== 'marker' && !/^await demo\.end\(/.test(items[i].text); i++) {
            steps.push(`  ${steps.length + 1}. ${items[i].summary}`);
          }
          return [describeScene(scene), 'Recorded steps:', ...(steps.length === 0 ? ['  (none)'] : steps)].join('\n');
        }
        case 'set_narration':
          return edit(a.scene, { narration: a.narration });
        case 'set_caption':
          return edit(a.scene, { caption: a.caption });
        case 'set_pause':
          return edit(a.scene, { padMs: a.padMs });
        case 'remove_scene':
          return edit(a.scene, { remove: true });
        case 'rewrite_narration':
          sceneOf(a.scene);
          return job('narrate', { regenerate: [a.scene], instruction: a.instruction }, log);
        case 'write_caption':
          sceneOf(a.scene);
          return job('narrate', { regenerate: [a.scene], instruction: a.instruction, caption: true }, log);
        case 'reauthor_scene':
          sceneOf(a.scene);
          return job('author', { goals: [a.goal], placement: { kind: 'replace', scene: a.scene }, headed: opts.headed }, log);
        case 'add_scene':
          if (a.after !== undefined) sceneOf(a.after);
          return job(
            'author',
            { goals: [a.goal], placement: a.after === undefined ? { kind: 'append' } : { kind: 'after', scene: a.after }, headed: opts.headed },
            log,
          );
        case 'run_demo':
          return job('run', { draft: a.draft, from: a.from, to: a.to, headed: opts.headed }, log);
        case 'pipeline_status':
          return formatStatus(opts.demo, statusStage(opts.demo, { root: opts.root }));
        case 'set_voice': {
          if (a.scene !== undefined) {
            return edit(a.scene, a.voice === 'default' ? { clear: ['voice'] } : { voice: a.voice });
          }
          const file = demoConfigFile(opts.demo, opts.root);
          const settings = readConfigFile(file);
          const tts = typeof settings.tts === 'object' && settings.tts !== null ? (settings.tts as Record<string, unknown>) : {};
          const { voice: _old, ...rest } = tts;
          const nextTts = a.voice === 'default' ? rest : { ...rest, voice: a.voice };
          const next: Record<string, unknown> = { ...settings, tts: nextTts };
          if (Object.keys(nextTts).length === 0) delete next.tts;
          writeConfigFile(file, 'demo', next);
          return `Done. The voice of the demo is now ${loadConfig(opts.root, opts.demo).tts.voice} (demos/${opts.demo}/demo.config.json). Scenes with their own voice keep it. The audio is made again by regenerate_audio or run_demo.`;
        }
        case 'regenerate_audio':
          if (a.scene !== undefined) sceneOf(a.scene);
          return job('run', { to: 'synthesize', redoAudio: a.scene === undefined ? undefined : [a.scene] }, log);
        default:
          throw new Error(`unknown tool "${call.name}"`);
      }
    },
  };
}
