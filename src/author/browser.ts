import { chromium, expect } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';

const STABLE_POLL_MS = 500;
const STABLE_MAX_MS = 6000;

export async function openPlaywrightPage(url: string, opts: OpenPageOptions): Promise<ProbePage> {
  const browser = await chromium.launch({
    headless: !opts.headed,
    ...(opts.channel !== undefined ? { channel: opts.channel } : {}),
  });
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
    options: async (ref: string): Promise<{ labels: string[] | null; info: string }> => {
      const target = page.locator(`aria-ref=${ref}`);
      let tag = 'unknown element';
      try {
        tag = String(await target.evaluate('(el) => el.tagName', undefined, { timeout: 2000 }));
      } catch (e) {
        return { labels: null, info: `could not read the element: ${String((e as Error).message).split('\n')[0].slice(0, 120)}` };
      }
      try {
        const labels = (await target.locator('option').allTextContents()).map((t) => t.trim()).filter((t) => t !== '');
        return { labels: labels.length > 0 ? labels : null, info: `${tag}, ${labels.length} options` };
      } catch (e) {
        return { labels: null, info: `${tag}, options not readable: ${String((e as Error).message).split('\n')[0].slice(0, 120)}` };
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
    run: async (code: string): Promise<void> => {
      const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (
        ...args: string[]
      ) => (...values: unknown[]) => Promise<void>;
      const demo = {
        scene: async (): Promise<void> => undefined,
        wait: async (): Promise<void> => undefined,
        end: async (): Promise<void> => undefined,
        focus: async (): Promise<void> => undefined,
      };
      await new AsyncFunction('page', 'expect', 'demo', code)(page, expect, demo);
      await settle(opts.settleMs);
    },
    close: async (): Promise<void> => {
      await browser.close();
    },
  };
}
