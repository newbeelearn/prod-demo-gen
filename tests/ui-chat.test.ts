import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveConfig } from '../src/schemas/index';
import { chatSystemPrompt, createChatTools, parseToolArguments } from '../src/ui/chat-runner';
import { JobRunner } from '../src/ui/jobs';
import { createUiServer, type UiServer } from '../src/ui/server';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.', { padMs: 400 });",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await page.getByRole('link', { name: 'Pages' }).click();",
  "  await demo.scene('details', null, { ai: 'show the details' });",
  '  await demo.end();',
  '});',
  '',
].join('\n');

type Answer = { content?: string; calls?: { id: string; name: string; args: unknown }[] };

let root: string;
let ui: UiServer;
let port: number;
let llama: http.Server;
const answers: Answer[] = [];
const bodies: any[] = [];

function post(url: string, body: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port, path: url, method: 'POST', headers: { 'content-type': 'application/json' } },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

function eventsOf(text: string): { event: string; data: any }[] {
  return text
    .split('\n\n')
    .filter((block) => block.startsWith('event: '))
    .map((block) => {
      const [first, second] = block.split('\n');
      return { event: first.slice('event: '.length), data: JSON.parse(second.slice('data: '.length)) };
    });
}

beforeAll(async () => {
  llama = http.createServer((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      bodies.push(JSON.parse(text));
      const a = answers.shift() ?? { content: 'no more answers' };
      const tool_calls = (a.calls ?? []).map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: a.content ?? null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((resolve) => llama.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(llama.address() as AddressInfo).port}/v1`;

  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-chat-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
  fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { title: 'Shop', narration: { baseURL: url } } }));
  ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: path.join(root, 'no-ui'), watch: false });
  port = await ui.listen(0);
});

afterAll(async () => {
  await ui.close();
  await new Promise<void>((resolve) => llama.close(() => resolve()));
});

describe('chat tools on the server', () => {
  const tools = () =>
    createChatTools({ root, cli: { root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js') }, runner: new JobRunner({ root, cliPath: 'unused' }), demo: 'demo-a', headed: false });

  it('lists the scenes in the system prompt and shows the steps of a scene', async () => {
    const system = chatSystemPrompt(root, 'demo-a', resolveConfig({ ai: { title: 'Shop' } }));
    expect(system).toContain('Product: Shop');
    expect(system).toContain('- intro: "Open the app.", pause 400 ms');
    expect(system).toContain('- details: (silent), ai hint "show the details"');
    const shown = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"intro"}' }, () => undefined);
    expect(shown.split('\n').slice(1)).toEqual(['Recorded steps:', '  1. click button "Go"', '  2. click link "Pages"']);
    const last = await tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"details"}' }, () => undefined);
    expect(last.split('\n').slice(1)).toEqual(['Recorded steps:', '  (none)']);
    await expect(tools().run({ id: 'c', name: 'show_scene', arguments: '{"scene":"nope"}' }, () => undefined)).rejects.toThrow(
      'scene "nope" not found (scenes: intro, details)',
    );
  });

  it('sets a voice for one scene or for the demo, and shows the pipeline status', async () => {
    const run = (name: string, args: unknown) => tools().run({ id: 'c', name, arguments: JSON.stringify(args) }, () => undefined);
    expect(await run('set_voice', { scene: 'intro', voice: 'bf_emma' })).toContain('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    expect(await run('set_voice', { voice: 'am_adam' })).toContain('The voice of the demo is now am_adam');
    const configFile = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).tts).toEqual({ voice: 'am_adam' });
    await run('set_voice', { voice: 'default' });
    expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).tts).toBeUndefined();
    await run('set_voice', { scene: 'intro', voice: 'default' });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).not.toContain('voice:');
    expect((await run('pipeline_status', {})).split('\n')[0]).toBe('collect    not run  never run');
    expect(chatSystemPrompt(root, 'demo-a', resolveConfig({}))).toContain('Pipeline: collect not run, synthesize not run');
    expect(chatSystemPrompt(root, 'demo-a', resolveConfig({}))).toContain('offer reauthor_scene for that scene');
    expect(chatSystemPrompt(root, 'demo-a', resolveConfig({}))).not.toContain('may not fit');
    const out = path.join(root, '.build', 'demo-a', 'outputs');
    fs.mkdirSync(out, { recursive: true });
    const review = [
      { scene: 'intro', atMs: 1000, image: 'outputs/review/intro.jpg', narration: 'Open the app.', verdict: { fits: false, problem: 'the app is not open' }, key: 'k' },
    ];
    fs.writeFileSync(path.join(out, 'outputs.json'), JSON.stringify({ version: 1, from: 'demo.mp4', items: [], review, warnings: [] }));
    expect(chatSystemPrompt(root, 'demo-a', resolveConfig({}))).toContain('may not fit their narration (a guess of the vision model; the user decides):\n- intro: the app is not open');
    fs.rmSync(out, { recursive: true, force: true });
  });

  it('checks the arguments of a call', () => {
    expect(parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro","padMs":"800"}' })).toEqual({ scene: 'intro', padMs: 800 });
    expect(() => parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro"}' })).toThrow('set_pause: padMs:');
    expect(() => parseToolArguments({ id: 'c', name: 'fly', arguments: '{}' })).toThrow('unknown tool "fly"');
    expect(parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{"draft":false,"to":"synthesize"}' })).toEqual({ draft: false, to: 'synthesize' });
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{"draft":false,"to":"voice"}' })).toThrow('run_demo: to:');
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{draft' })).toThrow('are not JSON');
  });
});

describe('POST /api/chat', () => {
  it('edits a scene through a tool call and streams the new messages', async () => {
    answers.push({ calls: [{ id: 'c1', name: 'set_caption', args: { scene: 'intro', caption: 'Welcome' } }] }, { content: 'The caption of intro is now "Welcome".' });
    const res = await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'user', content: 'caption for intro: Welcome' }] });
    expect(res.status).toBe(200);
    const events = eventsOf(res.text);
    expect(events.map((e) => e.event)).toEqual(['message', 'tool', 'message', 'message', 'end']);
    expect(events[2].data.message.content).toContain('caption "Welcome"');
    expect(events[4].data).toEqual({ state: 'done', pending: [], error: null });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("{ caption: 'Welcome', padMs: 400 }");
    expect(bodies[bodies.length - 1].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(bodies[0].messages[0].content).toContain('You help the user improve the narrated product demo video "demo-a"');
  });

  it('asks before a long action and declines it when the user says no', async () => {
    answers.push({ content: 'Rendering a draft.', calls: [{ id: 'r1', name: 'run_demo', args: { draft: true } }] });
    const first = eventsOf((await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'user', content: 'draft please' }] })).text);
    const end = first[first.length - 1];
    expect(end.data).toEqual({ state: 'needs-approval', pending: [{ id: 'r1', name: 'run_demo', arguments: '{"draft":true}' }], error: null });
    const history = [{ role: 'user', content: 'draft please' }, first[0].data.message];

    const undecided = await post('/api/chat', { demo: 'demo-a', messages: history });
    expect(undecided.status).toBe(400);
    expect(JSON.parse(undecided.text).error).toContain('decide on the waiting actions first: run_demo (r1)');

    answers.push({ content: 'OK, no draft.' });
    const declined = eventsOf((await post('/api/chat', { demo: 'demo-a', messages: history, decisions: { r1: false } })).text);
    expect(declined.map((e) => e.event)).toEqual(['message', 'message', 'end']);
    expect(declined[0].data.message.content).toBe('Not run: the user declined this action.');
    expect(ui.runner.list()).toEqual([]);
  });

  it('refuses a bad body and says when there is nothing to cancel', async () => {
    const bad = await post('/api/chat', { demo: 'demo-a', messages: [{ role: 'system', content: 'x' }] });
    expect(bad.status).toBe(400);
    expect((await post('/api/chat', { demo: 'nope', messages: [{ role: 'user', content: 'x' }] })).status).toBe(404);
    expect(JSON.parse((await post('/api/chat/cancel', {})).text)).toEqual({ cancelled: false });
  });
});
