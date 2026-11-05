import * as fs from 'node:fs';
import * as path from 'node:path';
import { LEVELS, productWarning, type FactsResult, type Level } from '../ai/brief';
import {
  EvalFixtureSchema,
  renderEvalReport,
  runEval,
  summarizeEval,
  type EvalRecord,
  type EvalFixture,
  type LevelSummary,
} from '../ai/eval';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import type { FactsCache } from '../ai/narration';
import { loadDemoEvidence, type EvalScene } from '../ai/scenes';
import { loadConfig } from '../config-loader';
import { readJson } from '../io';
import type { Config } from '../schemas/index';
import type { LlmRole } from './llm-check';

export interface EvalNarrationOptions {
  root?: string;
  config?: Config;
  demo?: string;
  fixture?: string;
  levels?: Level[];
  runs?: number;
  role?: LlmRole;
  client?: LlmClient;
  visionClient?: LlmClient;
  loadImage?: (path: string) => string;
  log?: (line: string) => void;
}

export interface EvalOutcome {
  name: string;
  records: EvalRecord[];
  summaries: LevelSummary[];
  reportFile: string;
}

export function listFixtures(root: string = process.cwd()): string[] {
  const dir = path.join(root, 'evals', 'narration');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort();
}

function fixturePath(nameOrPath: string, root: string): string {
  const file =
    nameOrPath.endsWith('.json') || nameOrPath.includes(path.sep)
      ? path.resolve(root, nameOrPath)
      : path.join(root, 'evals', 'narration', `${nameOrPath}.json`);
  if (!fs.existsSync(file)) throw new Error(`fixture not found: ${file}`);
  return file;
}

function fixtureScenes(fixture: EvalFixture): EvalScene[] {
  return fixture.scenes.map((s) => ({
    id: s.id,
    steps: s.steps,
    ai: s.ai ?? null,
    textBefore: s.textBefore ?? null,
    textAfter: s.textAfter ?? null,
    images: null,
    reference: s.reference ?? null,
  }));
}

function withFixtureContext(config: Config, fixture: EvalFixture): Config {
  return {
    ...config,
    ai: {
      ...config.ai,
      title: fixture.title ?? config.ai.title,
      description: fixture.description ?? config.ai.description,
      context: fixture.context ?? config.ai.context,
    },
  };
}

function fileFactsCache(file: string): FactsCache {
  const store: Record<string, FactsResult> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return {
    get: (key) => store[key],
    set: (key, value) => {
      store[key] = value;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(store, null, 2));
    },
  };
}

export async function evalNarration(opts: EvalNarrationOptions): Promise<EvalOutcome> {
  const root = opts.root ?? process.cwd();
  const levels = opts.levels ?? ['steps', 'hint', 'text'];
  const runs = opts.runs ?? 2;
  const role = opts.role ?? 'narration';
  for (const level of levels) {
    if (!LEVELS.includes(level)) throw new Error(`unknown level "${level}" (use ${LEVELS.join(', ')})`);
  }

  let name: string;
  let scenes: EvalScene[];
  let config = opts.config ?? loadConfig(root, opts.demo);
  if (opts.demo !== undefined) {
    name = opts.demo;
    scenes = loadDemoEvidence(opts.demo, root);
  } else {
    if (opts.fixture === undefined) throw new Error('give a fixture or a demo');
    const fixture = readJson(fixturePath(opts.fixture, root), EvalFixtureSchema);
    name = fixture.name;
    scenes = fixtureScenes(fixture);
    config = withFixtureContext(config, fixture);
  }

  const settings = config.ai[role];
  const warning = productWarning(config);
  if (warning !== null) opts.log?.(`warning: ${warning}`);
  const client = opts.client ?? new OpenAiChatClient(settings);
  const needsVision = levels.includes('facts');
  const visionClient = needsVision ? (opts.visionClient ?? new OpenAiChatClient(config.ai.vision)) : undefined;
  const evalDir = path.join(root, '.build', 'eval');

  const records = await runEval({
    client,
    visionClient,
    config,
    scenes,
    levels,
    runs,
    retries: settings.retries,
    loadImage: opts.loadImage,
    factsCache: needsVision ? fileFactsCache(path.join(evalDir, 'facts-cache.json')) : undefined,
    modelKey: `${config.ai.vision.baseURL}|${config.ai.vision.model}`,
    onProgress: opts.log,
  });

  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  fs.mkdirSync(evalDir, { recursive: true });
  const reportFile = path.join(evalDir, `narration-${name}-${stamp}.md`);
  fs.writeFileSync(
    reportFile,
    renderEvalReport(
      {
        name,
        writer: `${settings.baseURL} model ${settings.model}`,
        vision: needsVision ? `${config.ai.vision.baseURL} model ${config.ai.vision.model}` : null,
        runs,
        date: new Date().toISOString(),
      },
      records,
    ),
  );
  return { name, records, summaries: summarizeEval(records), reportFile };
}
