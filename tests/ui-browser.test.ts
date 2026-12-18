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
    await expect.poll(() => page.locator('#scene-intro textarea.narration').inputValue(), { timeout: 10000 }).toBe('Open the app.');
    expect(await page.getByLabel('Demo', { exact: true }).inputValue()).toBe('demo-a');
    expect(await page.locator('.scene-item').count()).toBe(1);
  });

  it('saves a scene into the spec', async () => {
    const card = page.locator('#scene-intro');
    await card.locator('textarea.narration').fill('Start the app.');
    await card.getByRole('button', { name: 'Voice, timing and AI hint' }).click();
    await card.getByLabel('Pause after (ms)').fill('500');
    await page.getByRole('group', { name: 'Unsaved changes' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(() => fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8'), { timeout: 10000 })
      .toContain("await demo.scene('intro', 'Start the app.', { padMs: 500 });");
  });

  it('saves a setting into the demo config', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.locator('#setting-padMs').fill('650');
    await page.getByRole('group', { name: 'Unsaved settings' }).getByRole('button', { name: 'Save' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    await expect.poll(() => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).padMs : null), { timeout: 10000 }).toBe(650);
    await page.getByRole('button', { name: 'Back to demo-a' }).click();
  }, 30000);

  it('runs a job and shows its output', async () => {
    await page.getByRole('button', { name: 'Render options' }).click();
    await page.getByRole('button', { name: 'Lint' }).click();
    await expect.poll(() => page.locator('.job-output').textContent(), { timeout: 30000 }).toContain('narration.json not found');
    await expect.poll(() => page.locator('.toast.error').textContent(), { timeout: 10000 }).toContain('lint failed');
    await page.getByRole('region', { name: 'Jobs' }).getByRole('button', { name: 'Close' }).click();
  });

  it('shows which pipeline stages are out of date', async () => {
    const pipeline = page.getByRole('list', { name: 'Pipeline' });
    await expect.poll(() => pipeline.locator('li').count(), { timeout: 10000 }).toBe(7);
    expect(await pipeline.getByRole('button', { name: 'Run up to collect' }).getAttribute('title')).toContain('collect: not run (never run)');
    expect(await page.getByRole('button', { name: 'Run up to synthesize' }).count()).toBe(1);
  });

  it('follows changes made outside the interface', async () => {
    const file = path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Start the app.', 'Changed in the editor.'));
    await expect.poll(() => page.locator('#scene-intro textarea.narration').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });

  it('chats with the model, and its change lands in the spec', async () => {
    answers.push({ calls: [{ name: 'set_caption', args: { scene: 'intro', caption: 'Hello there' } }] }, { content: 'The caption of intro is now "Hello there".' });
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
    await page.getByRole('button', { name: 'Chat menu' }).click();
    await page.getByRole('menuitem', { name: 'Export' }).click();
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

  it('collapses the scene list and the assistant to rails, and keeps that and the theme after a reload', async () => {
    await page.getByRole('button', { name: 'Collapse the scene list' }).click();
    await page.getByRole('button', { name: 'Collapse the assistant' }).click();
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
    await page.reload();
    await expect.poll(() => page.getByRole('button', { name: 'Scene 1: intro' }).count(), { timeout: 10000 }).toBe(1);
    expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
    expect(await page.getByRole('button', { name: 'Show the assistant' }).count()).toBe(1);
    await page.getByRole('button', { name: 'Show the scene list' }).click();
    await page.getByRole('button', { name: 'Show the assistant' }).click();
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    expect(await page.locator('html').getAttribute('data-theme')).toBe('light');
  });

  it('suggests voices, shows the voice of a scene and remakes its audio from the scene editor', async () => {
    await expect.poll(() => page.locator('#pdg-voices option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)), { timeout: 10000 }).toEqual([
      'am_michael',
      'bf_emma',
    ]);
    const card = page.locator('#scene-intro');
    await card.getByRole('combobox', { name: /^Voice/ }).fill('bf_emma');
    expect(await card.getByRole('button', { name: 'Rewrite narration…' }).isDisabled()).toBe(true);
    expect(await page.getByRole('group', { name: 'Unsaved changes' }).getByRole('button', { name: 'Save', exact: true }).isEnabled()).toBe(true);
    await card.getByRole('button', { name: 'Save and redo audio' }).click();
    await expect.poll(() => page.locator('#scene-intro .audio .chip').textContent(), { timeout: 10000 }).toBe('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    await expect
      .poll(() => ui.runner.list().find((j) => j.command === 'run')?.argv, { timeout: 10000 })
      .toEqual(['run', 'demo-a', '--to=synthesize', '--redo-audio=intro']);
  }, 30000);

  it('redoes the steps of a scene and adds scenes after it from the scene editor', async () => {
    await expect.poll(() => ui.runner.list().every((j) => j.state !== 'running'), { timeout: 20000 }).toBe(true);
    const card = page.locator('#scene-intro');
    await card.getByRole('textbox', { name: /Caption/ }).fill('an unsaved caption');
    expect(await card.getByRole('button', { name: 'Redo steps…' }).isDisabled()).toBe(true);
    expect(await card.getByRole('button', { name: 'Add scene after…' }).getAttribute('title')).toBe('Save or undo your changes first');
    await card.getByRole('group', { name: 'Unsaved changes' }).getByRole('button', { name: 'Undo' }).click();
    await card.getByRole('button', { name: 'Redo steps…' }).click();
    let dialog = page.getByRole('dialog', { name: 'Add scenes' });
    await dialog.getByRole('textbox', { name: /What should happen/ }).fill('click Go and wait for the chart');
    await dialog.getByRole('button', { name: 'More options' }).click();
    await dialog.getByLabel('Show the browser while it works').uncheck();
    await dialog.getByRole('button', { name: 'Redo steps', exact: true }).click();
    await expect
      .poll(() => ui.runner.list().find((j) => j.command === 'author')?.argv, { timeout: 10000 })
      .toEqual(['author', 'demo-a', '--goal=click Go and wait for the chart', '--replace=intro']);
    await expect.poll(() => ui.runner.list().every((j) => j.state !== 'running'), { timeout: 20000 }).toBe(true);
    await page.locator('#scene-intro').getByRole('button', { name: 'Add scene after…' }).click();
    dialog = page.getByRole('dialog', { name: 'Add scenes' });
    await dialog.getByRole('textbox', { name: /What should happen/ }).fill('open the menu\nopen the settings');
    await dialog.getByRole('button', { name: 'More options' }).click();
    await dialog.getByLabel('Show the browser while it works').uncheck();
    await dialog.getByLabel('Write narration afterwards').check();
    await dialog.getByRole('button', { name: 'Author 2 goals' }).click();
    await expect
      .poll(() => ui.runner.list().filter((j) => j.command === 'author').map((j) => j.argv).find((a) => a.includes('--after=intro')), { timeout: 10000 })
      .toEqual(['author', 'demo-a', '--goal=open the menu', '--goal=open the settings', '--after=intro', '--narrate']);
  }, 60000);

  it('turns the automatic zoom of a scene off from the scene editor', async () => {
    await expect.poll(() => ui.runner.list().every((j) => j.state !== 'running'), { timeout: 30000 }).toBe(true);
    const card = page.locator('#scene-intro');
    const zoom = card.getByLabel('Zoom in on the actions of this scene');
    if (!(await zoom.isVisible())) await card.getByRole('button', { name: 'Voice, timing and AI hint' }).click();
    expect(await zoom.isChecked()).toBe(true);
    await zoom.uncheck();
    await card.getByRole('group', { name: 'Unsaved changes' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(() => fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8'), { timeout: 10000 })
      .toMatch(/await demo\.scene\('intro', .*zoom: false \}\);/);
  }, 60000);

  it('lists the outputs with the review sheet, and saves the choice of outputs into the demo config', async () => {
    const out = path.join(root, '.build', 'demo-a', 'outputs');
    fs.mkdirSync(path.join(out, 'review'), { recursive: true });
    fs.copyFileSync(path.join(process.cwd(), 'fixtures', 'media', 'sample-20s.webm'), path.join(out, 'vertical.mp4'));
    fs.writeFileSync(path.join(out, 'review', 'intro.jpg'), '');
    fs.writeFileSync(
      path.join(out, 'outputs.json'),
      JSON.stringify({
        version: 1,
        from: 'demo.mp4',
        items: [
          { kind: 'format', name: 'vertical', file: 'outputs/vertical.mp4', key: 'k', aspect: '9:16', mode: 'reframe' },
          { kind: 'review', name: 'review', file: 'outputs/review.html', key: 'k' },
        ],
        review: [{ scene: 'intro', atMs: 1200, image: 'outputs/review/intro.jpg', narration: 'Open the app.', verdict: { fits: false, problem: 'the app is not open' }, key: 'k' }],
        warnings: ['review: scene "intro": the app is not open'],
      }),
    );
    await page.reload();
    const card = page.getByRole('region', { name: 'Outputs' });
    await expect.poll(() => card.getByRole('list', { name: 'Made outputs' }).textContent(), { timeout: 10000 }).toContain('vertical (9:16, cut from the recording)');
    expect(await card.getByRole('link', { name: /vertical/ }).getAttribute('href')).toBe('/api/demos/demo-a/files/outputs/vertical.mp4');
    expect(await card.getByRole('group', { name: 'Review sheet' }).textContent()).toContain('the app is not open');
    expect(await card.getByRole('list', { name: 'Output warnings' }).textContent()).toContain('scene "intro"');

    await card.getByRole('button', { name: 'Choose outputs' }).click();
    const editor = card.getByRole('group', { name: 'Choose outputs' });
    await editor.getByRole('button', { name: 'Add a shape' }).click();
    const row = editor.locator('.format-row').first();
    await row.getByLabel('Shape', { exact: true }).selectOption('1:1');
    await row.getByLabel('Name', { exact: true }).fill('demo');
    expect(await editor.getByRole('list', { name: 'Problems' }).textContent()).toContain('taken by the main video');
    await row.getByLabel('Name', { exact: true }).fill('square');
    await row.getByLabel('How', { exact: true }).selectOption('record');
    await editor.getByLabel('Phone (touch, mobile layout)').check();
    await editor.getByLabel('GIF').check();
    await editor.getByRole('button', { name: 'Save' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    await expect
      .poll(() => JSON.parse(fs.readFileSync(file, 'utf8')).outputs, { timeout: 10000 })
      .toEqual({ formats: [{ name: 'square', aspect: '1:1', mode: 'record', mobile: true }], gif: { enabled: true }, poster: { enabled: false } });
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).padMs).toBe(650);
  }, 60000);
});

