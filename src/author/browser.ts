import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';

const STABLE_POLL_MS = 500;
const STABLE_MAX_MS = 6000;

export async function openPlaywrightPage(url: string, opts: OpenPageOptions): Promise<ProbePage> {
  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    ...(opts.loadStorage !== undefined ? { storageState: opts.loadStorage } : {}),
  });
  const page = await context.newPage();
  const snapshot = (): Promise<string> => page.locator('body').ariaSnapshot({ mode: 'ai', boxes: true });

  // wait the minimum time, then until two snapshots in a row are the same (the page has stopped loading and moving)
  const settle = async (ms: number): Promise<void> => {
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await page.waitForTimeout(ms);
    let previous = await snapshot().catch(() => '');
    for (let waited = 0; waited < STABLE_MAX_MS; waited += STABLE_POLL_MS) {
      await page.waitForTimeout(STABLE_POLL_MS);
      const current = await snapshot().catch(() => '');
      if (current === previous) return;
      previous = current;
    }
  };

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await settle(opts.settleMs);
  return {
    url: () => page.url(),
    title: () => page.title(),
    viewport: () => ({ width: opts.width, height: opts.height }),
    snapshot,
    screenshot: async (): Promise<string> => {
      const buffer = await page.screenshot({ type: 'jpeg', quality: opts.imageQuality });
      return `data:image/jpeg;base64,${buffer.toString('base64')}`;
    },
    options: async (ref: string): Promise<string[] | null> => {
      try {
        const labels = await page
          .locator(`aria-ref=${ref}`)
          .evaluate('(el) => (el.options ? Array.from(el.options).map((o) => (o.label || o.text || o.value).trim()) : null)', undefined, { timeout: 2000 });
        return Array.isArray(labels) ? (labels as string[]) : null;
      } catch {
        return null;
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
    settle,
    close: async (): Promise<void> => {
      await browser.close();
    },
  };
}
