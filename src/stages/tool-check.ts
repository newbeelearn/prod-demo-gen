import * as fs from 'node:fs';
import * as path from 'node:path';
import { CHAT_TOOLS } from '../ai/chat-tools';
import { OpenAiChatClient, type ChatMessage, type LlmClient, type ToolCall } from '../ai/llm';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';
import type { LlmRole } from './llm-check';

export type Thinking = 'config' | 'on' | 'off';

type Check = (value: unknown) => boolean;

export interface ToolCase {
  id: string;
  request: string;
  tool: string;
  checks: Record<string, Check>;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.toLowerCase() : '');
const is = (expected: unknown): Check => (value) => value === expected;
const has = (...words: string[]): Check => (value) => words.some((w) => text(value).includes(w));

export const TOOL_CHECK_SCENES = [
  { id: 'intro', narration: 'Welcome to GSC Insight, a tool that turns Search Console exports into answers.', voice: 'af_heart' },
  { id: 'date-filter', narration: 'First, we pick the date range for September.' },
  { id: 'countries', narration: null },
  { id: 'export', narration: 'Finally, we export the filtered pages as a CSV file.', caption: 'Export as CSV' },
  { id: 'wrap-up', narration: 'That is all it takes.' },
];

export const TOOL_CASES: ToolCase[] = [
  { id: 'rewrite', request: 'Make the intro narration shorter and friendlier.', tool: 'rewrite_narration', checks: { scene: is('intro'), instruction: has('short') } },
  { id: 'caption', request: "Change the caption of the date filter scene to 'Filter by date'.", tool: 'set_caption', checks: { scene: is('date-filter'), caption: is('Filter by date') } },
  { id: 'reauthor', request: 'Redo the date filter scene, it has to end with September 1 to September 30 selected.', tool: 'reauthor_scene', checks: { scene: is('date-filter'), goal: has('30') } },
  { id: 'dictate', request: 'Set the narration of the countries scene to: Now we search for a country.', tool: 'set_narration', checks: { scene: is('countries'), narration: is('Now we search for a country.') } },
  { id: 'draft', request: 'Render a quick draft so I can watch it.', tool: 'run_demo', checks: { draft: is(true) } },
  { id: 'pause', request: 'Pause about two seconds after the intro.', tool: 'set_pause', checks: { scene: is('intro'), padMs: is(2000) } },
  { id: 'write-caption', request: 'Write a shorter caption for the export scene, but keep the audio as it is.', tool: 'write_caption', checks: { scene: is('export'), instruction: has('short') } },
  { id: 'add', request: 'Add a scene after countries that opens the export menu.', tool: 'add_scene', checks: { after: is('countries'), goal: has('export') } },
  { id: 'look', request: 'What does the export scene say right now?', tool: 'show_scene', checks: { scene: is('export') } },
  { id: 'remove', request: 'Remove the wrap-up scene.', tool: 'remove_scene', checks: { scene: is('wrap-up') } },
  { id: 'status', request: 'Which stages would run again?', tool: 'pipeline_status', checks: {} },
  { id: 'voice', request: 'Change the voice of the intro to af_heart.', tool: 'set_voice', checks: { scene: is('intro'), voice: is('af_heart') } },
  { id: 'regen', request: 'Make the audio of the intro again, even though nothing changed.', tool: 'regenerate_audio', checks: { scene: is('intro') } },
  { id: 'from-to', request: 'Run the pipeline from synthesize to record.', tool: 'run_demo', checks: { draft: is(false), from: is('synthesize'), to: is('record') } },
];

export function toolCheckSystemPrompt(): string {
  const scenes = TOOL_CHECK_SCENES.map(
    (s) => `- ${s.id}: ${s.narration === null ? '(silent)' : JSON.stringify(s.narration)}${s.voice !== undefined ? `, voice ${JSON.stringify(s.voice)}` : ''}${s.caption !== undefined ? `, caption ${JSON.stringify(s.caption)}` : ''}`,
  );
  return [
    'You help the user improve a narrated product demo video, scene by scene.',
    'Act by calling exactly one of the tools. Use the scene ids exactly as listed.',
    'The demo "gsc-demo" has these scenes, in order:',
    ...scenes,
  ].join('\n');
}

export type CaseVerdict = 'pass' | 'wrong-args' | 'wrong-tool' | 'no-tool' | 'text-tool-call' | 'error';

export interface CaseResult {
  id: string;
  run: number;
  verdict: CaseVerdict;
  expectedTool: string;
  calledTool: string | null;
  arguments: unknown;
  failedChecks: string[];
  content: string;
  latencyMs: number;
  completionTokens: number;
  reasoningChars: number;
  error: string | null;
}

export interface ToolCheckResult {
  role: LlmRole;
  baseURL: string;
  model: string;
  thinking: Thinking;
  runs: number;
  passed: number;
  total: number;
  meanLatencyMs: number;
  cases: CaseResult[];
  reportFile: string | null;
}

export function settingsWithThinking(settings: Config['ai']['narration'], thinking: Thinking): Config['ai']['narration'] {
  if (thinking === 'config') return settings;
  const extra = settings.extra as Record<string, unknown>;
  const kwargs = (typeof extra.chat_template_kwargs === 'object' && extra.chat_template_kwargs !== null ? extra.chat_template_kwargs : {}) as Record<string, unknown>;
  return {
    ...settings,
    maxTokens: thinking === 'on' ? Math.max(settings.maxTokens, 8192) : settings.maxTokens,
    timeoutMs: thinking === 'on' ? Math.max(settings.timeoutMs, 600_000) : settings.timeoutMs,
    extra: { ...extra, chat_template_kwargs: { ...kwargs, enable_thinking: thinking === 'on' } },
  };
}

function looksLikeTextToolCall(content: string): boolean {
  return /<tool_call>|"name"\s*:\s*"[a-z_]+"\s*,\s*"(arguments|parameters)"/.test(content);
}

export function judge(c: ToolCase, calls: ToolCall[], content: string): Pick<CaseResult, 'verdict' | 'calledTool' | 'arguments' | 'failedChecks'> {
  const call = calls[0];
  if (call === undefined) {
    return { verdict: looksLikeTextToolCall(content) ? 'text-tool-call' : 'no-tool', calledTool: null, arguments: null, failedChecks: [] };
  }
  let args: unknown;
  try {
    args = JSON.parse(call.arguments === '' ? '{}' : call.arguments);
  } catch {
    return { verdict: 'wrong-args', calledTool: call.name, arguments: call.arguments, failedChecks: ['arguments are not valid JSON'] };
  }
  if (call.name !== c.tool) return { verdict: 'wrong-tool', calledTool: call.name, arguments: args, failedChecks: [] };
  const record = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const failed = Object.entries(c.checks)
    .filter(([key, check]) => !check(record[key]))
    .map(([key]) => `${key} = ${JSON.stringify(record[key])}`);
  return { verdict: failed.length === 0 ? 'pass' : 'wrong-args', calledTool: call.name, arguments: args, failedChecks: failed };
}

export interface ToolCheckOptions {
  root?: string;
  config?: Config;
  role?: LlmRole;
  thinking?: Thinking;
  runs?: number;
  cases?: string[];
  client?: LlmClient;
  log?: (line: string) => void;
  writeReport?: boolean;
}

export async function toolCheck(opts: ToolCheckOptions = {}): Promise<ToolCheckResult> {
  const root = opts.root ?? process.cwd();
  const role = opts.role ?? 'narration';
  const thinking = opts.thinking ?? 'config';
  const runs = opts.runs ?? 1;
  const config = opts.config ?? loadConfig(root);
  const settings = settingsWithThinking(config.ai[role], thinking);
  const client = opts.client ?? new OpenAiChatClient(settings);
  const cases = opts.cases === undefined ? TOOL_CASES : TOOL_CASES.filter((c) => opts.cases!.includes(c.id));
  if (cases.length === 0) throw new Error(`no such case; use ${TOOL_CASES.map((c) => c.id).join(', ')}`);

  const results: CaseResult[] = [];
  for (let run = 1; run <= runs; run++) {
    for (const c of cases) {
      const messages: ChatMessage[] = [
        { role: 'system', content: toolCheckSystemPrompt() },
        { role: 'user', content: c.request },
      ];
      const started = Date.now();
      try {
        const res = await client.chat({ messages, tools: CHAT_TOOLS, toolChoice: 'auto', temperature: 0 });
        const latencyMs = Date.now() - started;
        const verdict = judge(c, res.toolCalls ?? [], res.content);
        results.push({
          id: c.id,
          run,
          ...verdict,
          expectedTool: c.tool,
          content: res.content,
          latencyMs,
          completionTokens: res.completionTokens ?? 0,
          reasoningChars: res.reasoningChars ?? 0,
          error: null,
        });
      } catch (e) {
        results.push({
          id: c.id,
          run,
          verdict: 'error',
          expectedTool: c.tool,
          calledTool: null,
          arguments: null,
          failedChecks: [],
          content: '',
          latencyMs: Date.now() - started,
          completionTokens: 0,
          reasoningChars: 0,
          error: (e as Error).message,
        });
      }
      const last = results[results.length - 1];
      opts.log?.(`${c.id} (run ${run}): ${last.verdict} in ${(last.latencyMs / 1000).toFixed(1)} s`);
    }
  }

  const passed = results.filter((r) => r.verdict === 'pass').length;
  const result: ToolCheckResult = {
    role,
    baseURL: settings.baseURL,
    model: settings.model,
    thinking,
    runs,
    passed,
    total: results.length,
    meanLatencyMs: results.length === 0 ? 0 : Math.round(results.reduce((sum, r) => sum + r.latencyMs, 0) / results.length),
    cases: results,
    reportFile: null,
  };
  if (opts.writeReport !== false) {
    const dir = path.join(root, '.build');
    fs.mkdirSync(dir, { recursive: true });
    result.reportFile = path.join(dir, `tool-check-${role}-${thinking}.json`);
    fs.writeFileSync(result.reportFile, JSON.stringify(result, null, 2) + '\n');
  }
  return result;
}

const HINTS: Partial<Record<CaseVerdict, string>> = {
  'text-tool-call': 'the model wrote the tool call as text: start llama-server with --jinja (and a chat template that supports tools)',
  'no-tool': 'the model answered without calling a tool',
  error: 'the request failed; see the error',
};

export function formatToolCheck(r: ToolCheckResult): string {
  const lines = [
    `tool check (${r.role}, thinking ${r.thinking})`,
    `  server:   ${r.baseURL}  model ${r.model}`,
    `  passed:   ${r.passed} of ${r.total} (${r.runs} run${r.runs > 1 ? 's' : ''} of ${r.total / r.runs} requests)`,
    `  latency:  ${(r.meanLatencyMs / 1000).toFixed(1)} s on average`,
  ];
  const failures = r.cases.filter((c) => c.verdict !== 'pass');
  if (failures.length > 0) lines.push('  failures:');
  for (const f of failures) {
    const what =
      f.verdict === 'wrong-tool'
        ? `called ${f.calledTool} instead of ${f.expectedTool}`
        : f.verdict === 'wrong-args'
          ? `${f.calledTool}: ${f.failedChecks.join(', ')}`
          : f.verdict === 'error'
            ? (f.error ?? '')
            : `${HINTS[f.verdict]}${f.content !== '' ? `: ${JSON.stringify(f.content.slice(0, 120))}` : ''}`;
    lines.push(`    ${f.id} (run ${f.run}): ${f.verdict}: ${what}`);
  }
  const hints = [...new Set(failures.map((f) => f.verdict))].filter((v) => v === 'text-tool-call');
  for (const v of hints) lines.push(`  hint: ${HINTS[v]}`);
  if (r.reportFile !== null) lines.push(`  report:   ${r.reportFile}`);
  return lines.join('\n');
}
