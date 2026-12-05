import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createUiServer, type UiServer } from '../src/ui/server';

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

describe.skipIf(!built)('the web interface', () => {
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-browser-'));
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/#/demo-a`);
  });

  afterAll(async () => {
    await browser?.close();
    await ui?.close();
  });

  it('shows the demo and its scenes', async () => {
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Open the app.');
    expect(await page.getByRole('button', { name: 'demo-a' }).count()).toBe(1);
  });

  it('saves a scene into the spec', async () => {
    const card = page.locator('article#scene-intro');
    await card.locator('textarea').fill('Start the app.');
    await card.getByLabel('Pause after, ms').fill('500');
    await card.getByRole('button', { name: 'Save' }).click();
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

  it('follows changes made outside the interface', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Start the app.', 'Changed in the editor.'));
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });
});
