import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';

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
    snapshot: () => page.locator('body').ariaSnapshot({ mode: 'ai' }),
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
