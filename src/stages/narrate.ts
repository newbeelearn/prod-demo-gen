import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LEVELS, assembleBrief, configWarnings, type Brief, type Level } from '../ai/brief';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { generateNarration, observeFacts } from '../ai/narration';
import { buildNarrationMessages } from '../ai/prompt';
import { loadDemoEvidence } from '../ai/scenes';
import { setNarrations } from '../ast/narration-edit';
import { updateScene } from '../ast/scene-edit';
import { loadConfig } from '../config-loader';
import { buildDir, readJson } from '../io';
import { specFile } from '../project';
import { ObserveFileSchema, type Config } from '../schemas/index';
import { DEFAULT_STYLES } from '../schemas/prompt-defaults';
import { specHashOf } from '../spec-hash';
import { observeStage } from './observe';

export interface NarrateOptions {
  root?: string;
  config?: Config;
  level?: Level;
  dryRun?: boolean;
  samples?: number;
  regenerate?: string[];
  rewrite?: boolean;
  instruction?: string;
  caption?: boolean;
  thinking?: number;
  client?: LlmClient;
  visionClient?: LlmClient;
  loadImage?: (path: string) => string;
  observe?: (demo: string, root: string) => void;
  log?: (line: string) => void;
}

export interface NarrateRow {
  id: string;
  status: 'written' | 'dry-run' | 'sampled' | 'skipped' | 'failed';
  reason: string;
  samples: string[];
  attempts: number;
  soft: string[];
  error: string | null;
  reasoning?: string[];
}

export interface NarrateResult {
  rows: NarrateRow[];
  caption: boolean;
  observed: boolean;
  warnings: string[];
}

export function thinkingSettings(settings: Config['ai']['narration'], tokens: number): Config['ai']['narration'] {
  const extra = settings.extra as Record<string, unknown>;
  const kwargs = (
    typeof extra.chat_template_kwargs === 'object' && extra.chat_template_kwargs !== null ? extra.chat_template_kwargs : {}
  ) as Record<string, unknown>;
  return {
    ...settings,
    maxTokens: tokens,
    timeoutMs: Math.max(settings.timeoutMs, 600_000),
    extra: { ...extra, chat_template_kwargs: { ...kwargs, enable_thinking: true } },
  };
}

// The brief for one regenerated scene: the instruction and, for a caption, the caption style and length.
export function steerBrief(
  config: Config,
  brief: Brief,
  current: string | null,
  opts: { instruction?: string; caption?: boolean },
): Brief {
  const extra: string[] = [];
  const instructions = brief.ai?.instructions;
  if (instructions !== undefined) extra.push(instructions);
  if (opts.caption === true) {
    extra.push('Write the on-screen caption for this scene, not the spoken narration.');
    if (current !== null) extra.push(`The spoken narration is: "${current}".`);
  } else if (opts.instruction !== undefined && current !== null) {
    extra.push(`The current narration is: "${current}".`);
  }
  if (opts.instruction !== undefined) extra.push(opts.instruction.trim());
  const next: Brief = { ...brief, ai: { ...(brief.ai ?? {}), instructions: extra.join(' ') } };
  if (opts.caption === true) {
    const entry = config.ai.styles.caption;
    next.style = typeof entry === 'string' ? entry : entry !== undefined ? entry.text : DEFAULT_STYLES.caption;
    next.minChars = 10;
    next.maxChars = config.captions.maxCharsPerLine * config.captions.maxLines;
  }
  return next;
}

function observationIsCurrent(dir: string, spec: string): boolean {
  const file = path.join(dir, 'observe.json');
  if (!fs.existsSync(file)) return false;
  try {
    return readJson(file, ObserveFileSchema).specHash === specHashOf(spec);
  } catch {
    return false;
  }
}

export async function narrateDemo(demo: string, opts: NarrateOptions = {}): Promise<NarrateResult> {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const level = opts.level ?? config.ai.level;
  if (!LEVELS.includes(level)) throw new Error(`unknown level "${level}" (use ${LEVELS.join(', ')})`);
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const caption = opts.caption === true;
  const steered = caption || opts.instruction !== undefined;
  if (steered && (opts.regenerate ?? []).length === 0) {
    throw new Error('--instruction and --caption need --regenerate <ids> (the scenes to write)');
  }
  if (opts.instruction !== undefined && opts.instruction.trim() === '') throw new Error('--instruction is empty');
  if (opts.instruction !== undefined && level === 'steps') {
    throw new Error('--instruction is not used at level steps; use --level hint or higher');
  }
  const samples = opts.samples ?? 1;
  const dryRun = opts.dryRun === true || samples > 1;
  const log = opts.log ?? ((): void => {});

  let observed = false;
  if (!observationIsCurrent(dir, spec)) {
    log('observing the demo first (the spec changed or was never observed) ...');
    (
      opts.observe ??
      ((d: string, r: string): void => {
        observeStage(d, { root: r, config });
      })
    )(demo, root);
    observed = true;
  }

  const scenes = loadDemoEvidence(demo, root);
  const regenerate = new Set(opts.regenerate ?? []);
  for (const id of regenerate) {
    if (!scenes.some((s) => s.id === id)) {
      throw new Error(`--regenerate: scene "${id}" not found (scenes: ${scenes.map((s) => s.id).join(', ')})`);
    }
  }

  const settings = opts.thinking !== undefined ? thinkingSettings(config.ai.narration, opts.thinking) : config.ai.narration;
  const client = opts.client ?? new OpenAiChatClient(settings);
  const visionClient = level === 'facts' ? (opts.visionClient ?? new OpenAiChatClient(config.ai.vision)) : undefined;
  fs.mkdirSync(dir, { recursive: true });
  const historyFile = path.join(dir, 'ai-history.jsonl');

  const rows: NarrateRow[] = [];
  const toWrite: { id: string; narration: string }[] = [];
  const captions: { id: string; caption: string }[] = [];
  const previous: { id: string; narration: string }[] = [];

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const existing = scene.reference;
    const empty = existing === null || /^todo\b/i.test(existing);
    const forced = regenerate.has(scene.id);
    const rewrite = opts.rewrite === true && !empty && !steered;
    if (!forced && (steered || (!rewrite && !(scene.ai !== null && empty)))) {
      if (!empty && existing !== null) previous.push({ id: scene.id, narration: existing });
      rows.push({
        id: scene.id,
        status: 'skipped',
        reason: steered ? 'not in --regenerate' : scene.ai === null ? 'no ai option' : 'already has narration',
        samples: [],
        attempts: 0,
        soft: [],
        error: null,
      });
      continue;
    }
    const reason = caption ? 'caption' : forced ? 'regenerate' : rewrite ? 'rewrite' : 'no narration yet';

    try {
      const evidence =
        rewrite && scene.ai === null && existing !== null ? { ...scene, ai: { hint: existing } } : scene;
      const assembled = assembleBrief(config, evidence, i, scenes.length, previous);
      const brief = forced && steered ? steerBrief(config, assembled, empty ? null : existing, opts) : assembled;
      if (level === 'images' && scene.images === null) throw new Error('no screenshots for this scene');
      if (level === 'facts') {
        if (scene.images === null) throw new Error('no screenshots for this scene');
        brief.facts = await observeFacts(visionClient as LlmClient, brief, {
          retries: config.ai.vision.retries,
          loadImage: opts.loadImage,
          modelKey: `${config.ai.vision.baseURL}|${config.ai.vision.model}`,
        });
      }
      const results = [];
      for (let k = 0; k < samples; k++) {
        results.push(
          await generateNarration(client, brief, level, {
            retries: settings.retries,
            loadImage: opts.loadImage,
            settingsPath: 'ai.narration',
          }),
        );
      }
      const first = results[0];
      const promptHash = createHash('sha256')
        .update(JSON.stringify(buildNarrationMessages(brief, level, () => 'image')))
        .digest('hex')
        .slice(0, 8);
      results.forEach((r, k) => {
        fs.appendFileSync(
          historyFile,
          JSON.stringify({
            time: new Date().toISOString(),
            demo,
            scene: scene.id,
            level,
            baseURL: settings.baseURL,
            model: settings.model,
            promptHash,
            narration: r.narration,
            target: caption ? 'caption' : 'narration',
            instruction: opts.instruction ?? null,
            attempts: r.attempts,
            soft: r.soft,
            thinking: opts.thinking !== undefined,
            reasoning: r.reasoning.slice(0, 4000),
            written: !dryRun && k === 0,
          }) + '\n',
        );
      });
      if (caption) {
        if (!empty && existing !== null) previous.push({ id: scene.id, narration: existing });
        if (!dryRun) captions.push({ id: scene.id, caption: first.narration });
      } else {
        previous.push({ id: scene.id, narration: first.narration });
        if (!dryRun) toWrite.push({ id: scene.id, narration: first.narration });
      }
      rows.push({
        id: scene.id,
        status: samples > 1 ? 'sampled' : dryRun ? 'dry-run' : 'written',
        reason,
        samples: results.map((r) => r.narration),
        attempts: first.attempts,
        soft: first.soft,
        error: null,
        reasoning: results.map((r) => r.reasoning),
      });
    } catch (e) {
      rows.push({
        id: scene.id,
        status: 'failed',
        reason,
        samples: [],
        attempts: 0,
        soft: [],
        error: (e as Error).message,
      });
    }
  }

  if (toWrite.length > 0) setNarrations(spec, toWrite);
  for (const c of captions) updateScene(spec, c.id, { caption: c.caption });
  return { rows, caption, observed, warnings: configWarnings(config) };
}

export function formatNarrate(result: NarrateResult, opts: { showReasoning?: boolean } = {}): string {
  const lines: string[] = result.warnings.map((w) => `warning: ${w}`);
  if (result.observed) lines.push('(the demo was observed first)');
  const width = Math.max(5, ...result.rows.map((r) => r.id.length));
  for (const r of result.rows) {
    const head = `${r.id.padEnd(width)}  ${r.status.padEnd(8)}`;
    if (r.status === 'skipped') {
      lines.push(`${head}  (${r.reason})`);
    } else if (r.status === 'failed') {
      lines.push(`${head}  ${r.error}`);
    } else if (r.samples.length > 1) {
      lines.push(head);
      r.samples.forEach((sample, i) => lines.push(`    ${i + 1}. ${sample}`));
    } else {
      lines.push(`${head}  ${r.samples[0]}`);
    }
    for (const soft of r.soft) lines.push(`    soft: ${soft}`);
    if (opts.showReasoning === true && r.reasoning !== undefined) {
      r.reasoning.forEach((text, i) => {
        if (text === '') return;
        const label = r.reasoning !== undefined && r.reasoning.length > 1 ? `thinking ${i + 1}` : 'thinking';
        lines.push(`    ${label}: ${text.split('\n').join('\n      ')}`);
      });
    }
  }
  const written = result.rows.filter((r) => r.status === 'written').length;
  if (written > 0) {
    const what = result.caption ? 'caption' : 'narration';
    lines.push('', `${written} ${what}${written === 1 ? '' : 's'} written into the spec; review with git diff.`);
  }
  return lines.join('\n');
}
