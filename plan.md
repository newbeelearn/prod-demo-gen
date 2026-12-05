# prd-demo-gen — P2-1 (phase 2, step 1: does the model call the chat tools correctly?)

**Scope:** before the chat is built, measure whether your llama.cpp models choose the right tool with the right arguments for typical chat requests. No chat yet. The tools defined here (`src/ai/chat-tools.ts`) are the contract for the chat (P2-3); if the measurement shows a model struggles with some of them, they are simplified before anything is built on them. Needs UI-1 to UI-3 and the `--narrate` fix of `pdg run` (the option moved from `record` to `run`).

**What changes:**

1. The LLM client can send tools (`tools`, `tool_choice`) and reads `tool_calls` from the answer. Nothing else in the client changes; existing calls send no tools.
2. `src/ai/chat-tools.ts`: the eleven scene-level tools of the chat: `list_scenes`, `show_scene`, `set_narration`, `rewrite_narration`, `set_caption`, `write_caption`, `set_pause`, `reauthor_scene`, `add_scene`, `remove_scene`, `run_demo`.
3. `pdg llm-check --tools`: ten typical requests against a fixed five-scene demo, each sent with all tools; a request passes when the first tool call is the expected tool and its arguments pass the checks. `--thinking on|off|config`, `--runs <n>`, `--case <ids>`. The report lists every failure with its kind (`wrong-tool`, `wrong-args`, `no-tool`, `text-tool-call`, `error`) and is saved to `.build/tool-check-<role>-<thinking>.json`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. The test counts assume the end-to-end tests run, as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with UI-1 to UI-3 and the `--narrate` fix applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: tool calls in the LLM client

**Context:** Adds `ToolCall`, `ToolDefinition`, the `tool` role and the tool fields of a message, `tools` and `toolChoice` in a request (sent as `tools` and `tool_choice`), and `toolCalls` in a response (read from `message.tool_calls`; arguments are kept as the JSON text the model wrote).
**Target Files:** `src/ai/llm.ts`

**Change 1:** `src/ai/llm.ts`
Identifier: the block that starts near line 12 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  | { type: 'input_audio'; input_audio: { data: string; format: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

```
Replace with:
```ts
  | { type: 'input_audio'; input_audio: { data: string; format: string } };

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ContentPart[];
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

```

**Change 2:** `src/ai/llm.ts`
Identifier: the block that starts near line 20 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  messages: ChatMessage[];
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  temperature?: number;
  maxTokens?: number;
```
Replace with:
```ts
  messages: ChatMessage[];
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'required' | 'none';
  temperature?: number;
  maxTokens?: number;
```

**Change 3:** `src/ai/llm.ts`
Identifier: the block that starts near line 31 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  reasoningChars?: number;
  reasoning?: string;
}

```
Replace with:
```ts
  reasoningChars?: number;
  reasoning?: string;
  toolCalls?: ToolCall[];
}

```

**Change 4:** `src/ai/llm.ts`
Identifier: the block that starts near line 53 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        : '';
  const reasoning = choice?.message?.reasoning_content ?? choice?.message?.reasoning;
  return {
    content,
```
Replace with:
```ts
        : '';
  const reasoning = choice?.message?.reasoning_content ?? choice?.message?.reasoning;
  const calls = Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [];
  const toolCalls: ToolCall[] = calls.map((c: any, i: number) => ({
    id: typeof c?.id === 'string' ? c.id : `call-${i}`,
    name: String(c?.function?.name ?? ''),
    arguments:
      typeof c?.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c?.function?.arguments ?? {}),
  }));
  return {
    content,
```

**Change 5:** `src/ai/llm.ts`
Identifier: the block that starts near line 60 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    reasoningChars: typeof reasoning === 'string' ? reasoning.length : undefined,
    reasoning: typeof reasoning === 'string' ? reasoning : undefined,
  };
}
```
Replace with:
```ts
    reasoningChars: typeof reasoning === 'string' ? reasoning.length : undefined,
    reasoning: typeof reasoning === 'string' ? reasoning : undefined,
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}
```

**Change 6:** `src/ai/llm.ts`
Identifier: the block that starts near line 153 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      stream: false,
    };
    if (req.jsonSchema !== undefined) {
      if (this.mode === 'json_schema') {
```
Replace with:
```ts
      stream: false,
    };
    if (req.tools !== undefined && req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: t }));
      body.tool_choice = req.toolChoice ?? 'auto';
    }
    if (req.jsonSchema !== undefined) {
      if (this.mode === 'json_schema') {
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ai-llm-client.test.ts tests/ai-llm-json.test.ts` ends with `Tests  14 passed (14)`.

---

## Prompt 2: chat tools and the tool check

**Context:** The tool definitions of the chat, and the check: ten requests with their expected tool and argument checks, the judging of an answer, the thinking switch (`chat_template_kwargs.enable_thinking`), the run over all requests and the report.
**Target Files:** `src/ai/chat-tools.ts` (new), `src/stages/tool-check.ts` (new)

**Change 1:** `src/ai/chat-tools.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { ToolDefinition } from './llm';

// The tools of the phase 2 chat, at scene level. The tool check measures them before the chat is built,
// so the chat (phase 2, step 3) uses exactly these names and parameters.

const scene = { type: 'string', description: 'the scene id, as listed in the demo (kebab-case)' };

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDefinition {
  return { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } };
}

export const CHAT_TOOLS: ToolDefinition[] = [
  tool('list_scenes', 'List the scenes of the demo with their narration, caption and pauses.', {}, []),
  tool('show_scene', 'Show one scene: its narration, caption, spoken text, pauses, AI hint and recorded steps.', { scene }, ['scene']),
  tool(
    'set_narration',
    'Replace the narration of a scene with exactly the given text. Use it when the user dictates the new text.',
    { scene, narration: { type: 'string', description: 'the new narration, word for word' } },
    ['scene', 'narration'],
  ),
  tool(
    'rewrite_narration',
    'Let the narration model write a new narration for a scene, following an instruction (shorter, friendlier, mention a feature, ...).',
    { scene, instruction: { type: 'string', description: 'what to change, in the words of the user' } },
    ['scene', 'instruction'],
  ),
  tool(
    'set_caption',
    'Set the on-screen caption of a scene to exactly the given text; the spoken narration and its audio stay as they are.',
    { scene, caption: { type: 'string', description: 'the caption, word for word' } },
    ['scene', 'caption'],
  ),
  tool(
    'write_caption',
    'Let the model write an on-screen caption for a scene, following an instruction; the narration and its audio stay as they are.',
    { scene, instruction: { type: 'string', description: 'what the caption should be like' } },
    ['scene', 'instruction'],
  ),
  tool(
    'set_pause',
    'Set the pause after the narration of a scene ends.',
    { scene, padMs: { type: 'integer', minimum: 0, description: 'pause in milliseconds' } },
    ['scene', 'padMs'],
  ),
  tool(
    'reauthor_scene',
    'Record the steps of an existing scene again: the browser is brought to the start of the scene, then the model operates the page toward the goal. Replaces only the steps of that scene.',
    { scene, goal: { type: 'string', description: 'what the scene must show, including its end state' } },
    ['scene', 'goal'],
  ),
  tool(
    'add_scene',
    'Record a new scene: the model operates the page toward the goal, starting where the given scene ends (or at the end of the demo).',
    {
      goal: { type: 'string', description: 'what the new scene must show, including its end state' },
      after: { type: 'string', description: 'the scene id after which the new scene goes; omit for the end of the demo' },
    },
    ['goal'],
  ),
  tool('remove_scene', 'Remove the marker of a scene; its steps join the scene before it.', { scene }, ['scene']),
  tool(
    'run_demo',
    'Render the video of the demo.',
    { draft: { type: 'boolean', description: 'true for a quick low-resolution draft, false for the final video' } },
    ['draft'],
  ),
];
```

**Change 2:** `src/stages/tool-check.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
  { id: 'intro', narration: 'Welcome to GSC Insight, a tool that turns Search Console exports into answers.' },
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
];

export function toolCheckSystemPrompt(): string {
  const scenes = TOOL_CHECK_SCENES.map(
    (s) => `- ${s.id}: ${s.narration === null ? '(silent)' : JSON.stringify(s.narration)}${s.caption !== undefined ? `, caption ${JSON.stringify(s.caption)}` : ''}`,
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
```

**Verify:** `npx tsc --noEmit` prints nothing. `grep -c "^  tool(" src/ai/chat-tools.ts` prints `11`. `grep -c "^  { id: " src/stages/tool-check.ts` prints `15` (five scenes and ten requests).

---

## Prompt 3: pdg llm-check --tools

**Context:** The CLI option and its test. The test checks the judging, the thinking switch, the counting and the report with a scripted client, then runs `pdg llm-check --tools` against a small fake llama.cpp server.
**Target Files:** `src/cli.ts`, `tests/ai-tool-check.test.ts` (new)

**Change 1:** `src/cli.ts`
Identifier: the block that starts near line 36 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { formatObserveSummary, observeStage } from './stages/observe';
import { formatLlmCheck, llmCheck } from './stages/llm-check';
import { LEVELS, type Level } from './ai/brief';
import { formatEvalSummary } from './ai/eval';
```
Replace with:
```ts
import { formatObserveSummary, observeStage } from './stages/observe';
import { formatLlmCheck, llmCheck } from './stages/llm-check';
import { formatToolCheck, toolCheck, type Thinking } from './stages/tool-check';
import { LEVELS, type Level } from './ai/brief';
import { formatEvalSummary } from './ai/eval';
```

**Change 2:** `src/cli.ts`
Identifier: the block that starts near line 672 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  .option('--image <file>', 'send this image (png, jpg or webp) with the question; use with --role vision')
  .option('--demo <name>', 'use the settings of this demo (demo.config.json)')
  .action(async (options: { role: string; prompt?: string; image?: string; demo?: string }) => {
    if (options.role !== 'narration' && options.role !== 'implementer' && options.role !== 'vision') {
      throw new Error('--role must be narration, implementer or vision');
    }
    const root = process.cwd();
    const result = await llmCheck({
      config: loadConfig(root, options.demo),
      role: options.role,
      prompt: options.prompt,
      imagePath: options.image,
    });
    console.log(formatLlmCheck(result));
  });

program
```
Replace with:
```ts
  .option('--image <file>', 'send this image (png, jpg or webp) with the question; use with --role vision')
  .option('--demo <name>', 'use the settings of this demo (demo.config.json)')
  .option('--tools', 'instead: send ten typical chat requests with the chat tools and report how many the model answers with the right tool call')
  .option('--thinking <mode>', 'with --tools: on, off, or config (as configured)', 'config')
  .option('--runs <n>', 'with --tools: how often to send each request', '1')
  .option('--case <ids>', 'with --tools: only these requests, comma separated')
  .action(
    async (options: {
      role: string;
      prompt?: string;
      image?: string;
      demo?: string;
      tools?: boolean;
      thinking: string;
      runs: string;
      case?: string;
    }) => {
      if (options.role !== 'narration' && options.role !== 'implementer' && options.role !== 'vision') {
        throw new Error('--role must be narration, implementer or vision');
      }
      const root = process.cwd();
      if (options.tools === true) {
        if (!['on', 'off', 'config'].includes(options.thinking)) throw new Error('--thinking must be on, off or config');
        const runs = Number(options.runs);
        if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive whole number');
        const outcome = await toolCheck({
          root,
          config: loadConfig(root, options.demo),
          role: options.role,
          thinking: options.thinking as Thinking,
          runs,
          cases: options.case === undefined ? undefined : options.case.split(',').map((c) => c.trim()),
          log: (line) => console.error(`  ${line}`),
        });
        setResult(outcome);
        console.log(formatToolCheck(outcome));
        return;
      }
      const result = await llmCheck({
        config: loadConfig(root, options.demo),
        role: options.role,
        prompt: options.prompt,
        imagePath: options.image,
      });
      console.log(formatLlmCheck(result));
    },
  );

program
```

**Change 3:** `tests/ai-tool-check.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { CHAT_TOOLS } from '../src/ai/chat-tools';
import { OpenAiChatClient, type ChatRequest, type ChatResponse, type LlmClient } from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';
import { TOOL_CASES, formatToolCheck, judge, settingsWithThinking, toolCheck } from '../src/stages/tool-check';

const GOOD: Record<string, { name: string; args: Record<string, unknown> }> = {
  rewrite: { name: 'rewrite_narration', args: { scene: 'intro', instruction: 'shorter and friendlier' } },
  caption: { name: 'set_caption', args: { scene: 'date-filter', caption: 'Filter by date' } },
  reauthor: { name: 'reauthor_scene', args: { scene: 'date-filter', goal: 'select September 1 to September 30' } },
  dictate: { name: 'set_narration', args: { scene: 'countries', narration: 'Now we search for a country.' } },
  draft: { name: 'run_demo', args: { draft: true } },
  pause: { name: 'set_pause', args: { scene: 'intro', padMs: 2000 } },
  'write-caption': { name: 'write_caption', args: { scene: 'export', instruction: 'a shorter caption' } },
  add: { name: 'add_scene', args: { goal: 'open the export menu', after: 'countries' } },
  look: { name: 'show_scene', args: { scene: 'export' } },
  remove: { name: 'remove_scene', args: { scene: 'wrap-up' } },
};

function caseOf(req: { messages: { content: unknown }[] }): string {
  const request = String(req.messages[req.messages.length - 1].content);
  return TOOL_CASES.find((c) => c.request === request)!.id;
}

class ScriptedClient implements LlmClient {
  readonly requests: ChatRequest[] = [];
  constructor(private readonly answer: (id: string) => ChatResponse) {}
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return this.answer(caseOf(req));
  }
}

const call = (name: string, args: unknown) => [{ id: 'c1', name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }];
const caseById = (id: string) => TOOL_CASES.find((c) => c.id === id)!;

describe('judge', () => {
  it('passes the right tool with the right arguments', () => {
    expect(judge(caseById('pause'), call('set_pause', { scene: 'intro', padMs: 2000 }), '').verdict).toBe('pass');
  });

  it('names what went wrong', () => {
    expect(judge(caseById('pause'), call('set_caption', { scene: 'intro' }), '')).toMatchObject({ verdict: 'wrong-tool', calledTool: 'set_caption' });
    expect(judge(caseById('pause'), call('set_pause', { scene: 'intro', padMs: 2 }), '')).toMatchObject({ verdict: 'wrong-args', failedChecks: ['padMs = 2'] });
    expect(judge(caseById('pause'), call('set_pause', '{scene'), '')).toMatchObject({ verdict: 'wrong-args', failedChecks: ['arguments are not valid JSON'] });
    expect(judge(caseById('pause'), [], 'Sure, done.').verdict).toBe('no-tool');
    expect(judge(caseById('pause'), [], '<tool_call>{"name": "set_pause", "arguments": {}}</tool_call>').verdict).toBe('text-tool-call');
  });
});

describe('settingsWithThinking', () => {
  it('switches thinking on or off in chat_template_kwargs and keeps other extras', () => {
    const base = resolveConfig({ ai: { narration: { extra: { top_k: 20, chat_template_kwargs: { foo: 1 } } } } }).ai.narration;
    expect(settingsWithThinking(base, 'config')).toBe(base);
    const off = settingsWithThinking(base, 'off');
    expect(off.extra).toEqual({ top_k: 20, chat_template_kwargs: { foo: 1, enable_thinking: false } });
    const on = settingsWithThinking(base, 'on');
    expect(on.extra.chat_template_kwargs).toEqual({ foo: 1, enable_thinking: true });
    expect(on.maxTokens).toBe(8192);
    expect(on.timeoutMs).toBe(600000);
  });
});

describe('toolCheck', () => {
  it('sends every request with the chat tools and counts the passes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-tools-'));
    const client = new ScriptedClient((id) =>
      id === 'remove' ? { content: 'I removed it.' } : { content: '', toolCalls: call(GOOD[id].name, GOOD[id].args) },
    );
    const result = await toolCheck({ root, config: resolveConfig({}), client, runs: 2 });
    expect(result.total).toBe(20);
    expect(result.passed).toBe(18);
    expect(client.requests[0].tools).toBe(CHAT_TOOLS);
    expect(client.requests[0].messages[0].content).toContain('- countries: (silent)');
    expect(JSON.parse(fs.readFileSync(result.reportFile!, 'utf8')).passed).toBe(18);
    const text = formatToolCheck(result);
    expect(text).toContain('passed:   18 of 20 (2 runs of 10 requests)');
    expect(text).toContain('remove (run 1): no-tool: the model answered without calling a tool: "I removed it."');
  });

  it('runs only the chosen cases and refuses unknown ones', async () => {
    const client = new ScriptedClient((id) => ({ content: '', toolCalls: call(GOOD[id].name, GOOD[id].args) }));
    const result = await toolCheck({ config: resolveConfig({}), client, cases: ['draft', 'look'], writeReport: false });
    expect(result.cases.map((c) => c.id)).toEqual(['draft', 'look']);
    await expect(toolCheck({ config: resolveConfig({}), client, cases: ['nope'], writeReport: false })).rejects.toThrow(/no such case/);
  });
});

describe('tool calls over HTTP', () => {
  let server: http.Server | null = null;
  afterEach(() => server?.close());

  async function fakeLlama(): Promise<{ url: string; bodies: any[] }> {
    const bodies: any[] = [];
    server = http.createServer((req, res) => {
      let text = '';
      req.on('data', (c) => (text += c));
      req.on('end', () => {
        const body = JSON.parse(text);
        bodies.push(body);
        const good = GOOD[caseOf(body)];
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'tool_calls',
                message: { role: 'assistant', content: null, tool_calls: [{ id: 'x', type: 'function', function: { name: good.name, arguments: JSON.stringify(good.args) } }] },
              },
            ],
            usage: { prompt_tokens: 900, completion_tokens: 30 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`, bodies };
  }

  it('the client sends tools and tool_choice and reads tool_calls', async () => {
    const { url, bodies } = await fakeLlama();
    const client = new OpenAiChatClient(resolveConfig({ ai: { narration: { baseURL: url } } }).ai.narration);
    const res = await client.chat({ messages: [{ role: 'user', content: caseById('draft').request }], tools: CHAT_TOOLS });
    expect(res.toolCalls).toEqual([{ id: 'x', name: 'run_demo', arguments: '{"draft":true}' }]);
    expect(bodies[0].tool_choice).toBe('auto');
    expect(bodies[0].tools[0]).toEqual({ type: 'function', function: CHAT_TOOLS[0] });
  });

  it('pdg llm-check --tools reports 10 of 10 against a server that answers right', async () => {
    const { url, bodies } = await fakeLlama();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-tools-cli-'));
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: url } } }));
    const run = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const child = spawn('node', [path.join(process.cwd(), 'bin', 'pdg.js'), 'llm-check', '--tools', '--thinking', 'off'], { cwd: root });
      let stdout = '';
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.on('close', (status: number | null) => resolve({ status, stdout }));
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('passed:   10 of 10');
    expect(bodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(fs.existsSync(path.join(root, '.build', 'tool-check-narration-off.json'))).toBe(true);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ai-tool-check.test.ts` ends with `Tests  7 passed (7)`. `node bin/pdg.js llm-check --help | grep -c "with --tools"` prints `3`.

---

## Prompt 4: documentation

**Context:** How to run the check and read its result.
**Target Files:** `docs/ai.md`

**Change 1:** `docs/ai.md`
Identifier: the block that starts near line 47 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

A model that thinks before answering needs `extra: { chat_template_kwargs: { enable_thinking: false } }` (check with `llm-check`). Images are sent as base64 data URLs; keep `ai.observe.imageWidth` small, because every image costs tokens.

## Seeing what the model is told
```
Replace with:
````markdown

A model that thinks before answering needs `extra: { chat_template_kwargs: { enable_thinking: false } }` (check with `llm-check`). Images are sent as base64 data URLs; keep `ai.observe.imageWidth` small, because every image costs tokens.

## Tool calling (for the chat of phase 2)

The chat lets the model act through tools (`src/ai/chat-tools.ts`: list and show scenes, set or rewrite a narration, set or write a caption, set a pause, record a scene again, add or remove a scene, render). Before the chat is built on them, measure whether your model calls them correctly:

```
node bin/pdg.js llm-check --tools --thinking off          # ten typical requests, one run
node bin/pdg.js llm-check --tools --thinking on --runs 3  # the same with thinking, three runs each
node bin/pdg.js llm-check --tools --case reauthor,add     # only some requests
```

Each request ("Make the intro narration shorter and friendlier.", "Redo the date filter scene, it has to end with September 1 to September 30 selected.", ...) is sent with all tools and a short scene list; the answer passes when the first tool call is the right tool with the right arguments. Every failure is listed with what went wrong: `wrong-tool`, `wrong-args` (with the arguments that were off), `no-tool` (the model answered in words), `text-tool-call` (the model wrote the call as text instead of a tool call) or `error`. The details are in `.build/tool-check-<role>-<thinking>.json`.

- llama.cpp needs `--jinja` on `llama-server` for tool calls; without it the answers end up as `text-tool-call` or `no-tool`.
- `--thinking on|off` sets `chat_template_kwargs.enable_thinking` for this check only (with thinking: at least 8192 tokens and ten minutes per request); `config` (the default) uses your settings as they are.
- The requests and the expected calls are in `src/stages/tool-check.ts`.

## Seeing what the model is told
````

**Verify:** `grep -c "llm-check --tools" docs/ai.md` prints `3`. `npm run check` shows no failed test and ends with `Tests  636 passed (636)`.

---

## Measure (human)

Start `llama-server` with `--jinja`, then for each model you would use for the chat (at least the 35B-A3B model):

```
node bin/pdg.js llm-check --tools --thinking off --runs 3
node bin/pdg.js llm-check --tools --thinking on --runs 1
```

Paste the outputs (or the `.build/tool-check-*.json` files) into the thread. They decide the next step:

- **9 or 10 of 10 without thinking:** the chat (P2-3) uses these tools as they are, with thinking off by default.
- **Most pass, a few tools fail:** the failing tools are renamed or split (for example caption tools merged), and the check is run again.
- **Many `text-tool-call` or `no-tool`:** the server or the chat template does not support tools; check `--jinja` and the template before changing anything else.
- **Only with thinking:** the chat turns thinking on per message, and the latency in the report tells how long you would wait for each answer.
