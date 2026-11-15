import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { Mark, OpenPageOptions, ProbePage } from './page';

// Plain strings: the TypeScript loader rewrites functions in a way that breaks page.evaluate.
const MARKS_SCRIPT = `(items) => {
  const layer = document.createElement('div');
  layer.id = '__pdg_marks';
  layer.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647';
  for (const m of items) {
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:' + m.x + 'px;top:' + m.y + 'px;width:' + m.width + 'px;height:' + m.height + 'px;outline:2px solid #e11d48';
    const label = document.createElement('span');
    label.textContent = String(m.n);
    label.style.cssText = 'position:absolute;left:0;top:0;transform:translateY(-100%);background:#e11d48;color:#fff;font:bold 12px/14px sans-serif;padding:0 3px';
    box.appendChild(label);
    layer.appendChild(box);
  }
  document.documentElement.appendChild(layer);
}`;
const REMOVE_MARKS_SCRIPT = `(() => { const layer = document.getElementById('__pdg_marks'); if (layer) layer.remove(); })()`;

export async function openPlaywrightPage(url: string, opts: OpenPageOptions): Promise<ProbePage> {
  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    ...(opts.loadStorage !== undefined ? { storageState: opts.loadStorage } : {}),
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(opts.settleMs);
  return {
    url: () => page.url(),
    title: () => page.title(),
    viewport: () => ({ width: opts.width, height: opts.height }),
    snapshot: () => page.locator('body').ariaSnapshot({ mode: 'ai', boxes: true }),
    screenshot: async (marks: Mark[]): Promise<string> => {
      if (marks.length > 0) await page.evaluate(MARKS_SCRIPT, marks);
      try {
        const buffer = await page.screenshot({ type: 'jpeg', quality: opts.imageQuality });
        return `data:image/jpeg;base64,${buffer.toString('base64')}`;
      } finally {
        if (marks.length > 0) await page.evaluate(REMOVE_MARKS_SCRIPT);
      }
    },
    act: async (choice: ActionChoice): Promise<void> => {
      const locator = page.locator(`aria-ref=${choice.ref}`);
      if (choice.action === 'click') await locator.click({ timeout: 5000 });
      else if (choice.action === 'fill') await locator.fill(choice.value, { timeout: 5000 });
      else if (choice.action === 'press') await locator.press(choice.value, { timeout: 5000 });
      else if (choice.action === 'select') await locator.selectOption(choice.value, { timeout: 5000 });
      else await locator.check({ timeout: 5000 });
    },
    settle: async (ms: number): Promise<void> => {
      await page.waitForLoadState('domcontentloaded').catch(() => undefined);
      await page.waitForTimeout(ms);
    },
    close: async (): Promise<void> => {
      await browser.close();
    },
  };
}
