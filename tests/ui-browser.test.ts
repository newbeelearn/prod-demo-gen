import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createUiServer, type UiServer } from '../src/ui/server';
import { parseChatExport } from '../ui/src/lib/chat';

// Drives the built interface (ui/dist) in Chromium against a real server and a temporary project.
// Build it first: npm run ui:build. Without ui/dist the test is skipped.
const dist = path.join(process.cwd(), 'ui', 'dist');
const built = fs.existsSync(path.join(dist, 'index.html'));

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

let root: string;
let ui: UiServer;
let browser: Browser;
let page: Page;
let llama: http.Server;
// the answers of the fake llama.cpp server, in order: text, tool calls or both
const answers: { content?: string; calls?: { name: string; args: unknown }[] }[] = [];
const llamaBodies: any[] = [];

async function startLlama(): Promise<string> {
  llama = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/audio/voices') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ voices: ['am_michael', 'bf_emma'] }));
      return;
    }
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      llamaBodies.push(JSON.parse(text));
      const a = answers.shift() ?? { content: 'no more answers' };
      const tool_calls = (a.calls ?? []).map((c, i) => ({ id: `call-${llamaBodies.length}-${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: a.content ?? null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((resolve) => llama.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(llama.address() as AddressInfo).port}/v1`;
}

describe.skipIf(!built)('the web interface', () => {
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-browser-'));
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    const fake = await startLlama();
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: fake } }, tts: { baseURL: fake } }));
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/#/demo-a`);
  });

  afterAll(async () => {
    await browser?.close();
    await ui?.close();
    await new Promise<void>((resolve) => (llama === undefined ? resolve() : llama.close(() => resolve())));
  });

  it('shows the demo and its scenes', async () => {
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Open the app.');
    expect(await page.getByRole('button', { name: 'demo-a' }).count()).toBe(1);
  });

  it('saves a scene into the spec', async () => {
    const card = page.locator('article#scene-intro');
    await card.locator('textarea').fill('Start the app.');
    await card.getByLabel('Pause after, ms').fill('500');
    await card.getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(() => fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8'), { timeout: 10000 })
      .toContain("await demo.scene('intro', 'Start the app.', { padMs: 500 });");
  });

  it('saves a setting into the demo config', async () => {
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.locator('#setting-padMs').fill('650');
    await page.getByRole('button', { name: 'Save' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    await expect.poll(() => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).padMs : null), { timeout: 10000 }).toBe(650);
  });

  it('runs a job and shows its output', async () => {
    await page.getByRole('tab', { name: 'Run & preview' }).click();
    await page.getByRole('button', { name: 'Lint' }).click();
    await expect.poll(() => page.locator('.joblog-body pre').first().textContent(), { timeout: 30000 }).toContain('narration.json not found');
    await expect.poll(() => page.locator('.notice.error').textContent(), { timeout: 10000 }).toContain('lint failed');
  });

  it('shows which pipeline stages are out of date', async () => {
    await expect.poll(() => page.locator('table.status tr').count(), { timeout: 10000 }).toBe(6);
    expect(await page.locator('table.status tr').first().textContent()).toContain('collectnot runnever run');
    expect(await page.getByRole('button', { name: 'Run up to synthesize' }).count()).toBe(1);
  });

  it('follows changes made outside the interface', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Start the app.', 'Changed in the editor.'));
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });

  it('chats with the model, and its change lands in the spec', async () => {
    answers.push({ calls: [{ name: 'set_caption', args: { scene: 'intro', caption: 'Hello there' } }] }, { content: 'The caption of intro is now "Hello there".' });
    await page.getByRole('button', { name: '« Chat' }).click();
    await page.getByLabel('Message').fill('caption of intro: Hello there');
    await page.getByLabel('Message').press('Enter');
    await expect.poll(() => page.locator('.chat-msg.assistant .chat-text').last().textContent(), { timeout: 30000 }).toBe('The caption of intro is now "Hello there".');
    expect(await page.locator('.chat-call').first().textContent()).toContain('Set the caption of intro: "Hello there"');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("caption: 'Hello there'");
    expect(llamaBodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('asks before rendering, and keeps the chat after a reload', async () => {
    answers.push({ content: 'I can render a draft.', calls: [{ name: 'run_demo', args: { draft: true } }] }, { content: 'OK, no draft then.' });
    await page.getByLabel('Message').fill('render a draft');
    await page.getByLabel('Message').press('Enter');
    const approval = page.getByRole('group', { name: 'Waiting for your approval' });
    await expect.poll(() => approval.textContent(), { timeout: 10000 }).toContain('Render a quick draft video');
    await approval.getByRole('button', { name: "Don't" }).click();
    await expect.poll(() => page.locator('.chat-msg.assistant .chat-text').last().textContent(), { timeout: 10000 }).toBe('OK, no draft then.');
    expect(ui.runner.list().filter((j) => j.command === 'run')).toEqual([]);

    await page.reload();
    await expect.poll(() => page.locator('.chat-msg.user').count(), { timeout: 10000 }).toBe(2);
    expect(await page.locator('.chat-call.failed').textContent()).toContain('Render a quick draft video');
  });

  it('exports the chat and imports a chat file', async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export' }).click();
    const file = await (await download).path();
    const exported = parseChatExport(fs.readFileSync(file, 'utf8'));
    expect(exported.demo).toBe('demo-a');
    expect(exported.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['caption of intro: Hello there', 'render a draft']);

    const other = path.join(root, 'other-chat.json');
    fs.writeFileSync(other, JSON.stringify({ ...exported, messages: [{ role: 'user', content: 'from another machine' }] }));
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByLabel('Import a chat file').setInputFiles(other);
    await expect.poll(() => page.locator('.chat-msg.user').allTextContents(), { timeout: 10000 }).toEqual(['from another machine']);
  });

  it('suggests voices, shows the voice of a scene and remakes its audio from the scene card', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
    await expect.poll(() => page.locator('#pdg-voices option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)), { timeout: 10000 }).toEqual([
      'am_michael',
      'bf_emma',
    ]);
    const card = page.locator('article#scene-intro');
    await card.getByLabel('Voice').fill('bf_emma');
    expect(await card.getByRole('button', { name: 'Rewrite narration…' }).isDisabled()).toBe(true);
    expect(await card.getByRole('button', { name: 'Save', exact: true }).isEnabled()).toBe(true);
    await card.getByRole('button', { name: 'Save and redo audio' }).click();
    await expect.poll(() => page.locator('article#scene-intro .badge').textContent(), { timeout: 10000 }).toBe('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    await expect
      .poll(() => ui.runner.list().find((j) => j.command === 'run')?.argv, { timeout: 10000 })
      .toEqual(['run', 'demo-a', '--to=synthesize', '--redo-audio=intro']);
  });
});
