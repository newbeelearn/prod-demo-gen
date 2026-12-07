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
  status: { name: 'pipeline_status', args: {} },
  voice: { name: 'set_voice', args: { scene: 'intro', voice: 'af_heart' } },
  regen: { name: 'regenerate_audio', args: { scene: 'intro' } },
  'from-to': { name: 'run_demo', args: { draft: false, from: 'synthesize', to: 'record' } },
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
    expect(result.total).toBe(28);
    expect(result.passed).toBe(26);
    expect(client.requests[0].tools).toBe(CHAT_TOOLS);
    expect(client.requests[0].messages[0].content).toContain('- countries: (silent)');
    expect(JSON.parse(fs.readFileSync(result.reportFile!, 'utf8')).passed).toBe(26);
    const text = formatToolCheck(result);
    expect(text).toContain('passed:   26 of 28 (2 runs of 14 requests)');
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
    expect(run.stdout).toContain('passed:   14 of 14');
    expect(bodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(fs.existsSync(path.join(root, '.build', 'tool-check-narration-off.json'))).toBe(true);
  });
});
