import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '../../src/demo-fixture';

const pageUrl = pathToFileURL(path.join(__dirname, '../../site/page.html')).href;

test('sample-site', async ({ page, demo }) => {
  await page.goto(pageUrl);
  await demo.scene('open-page', 'First, we open the sample page and press the main button.');
  await page.getByRole('button', { name: 'Increment' }).click();
  await expect(page.locator('#count')).toHaveText('Count: 1');

  await demo.scene('framed-widget', 'Next, the same works inside an embedded frame.', {
    caption: 'Works inside an iframe too.',
  });
  const widget = page.frameLocator('iframe[title="Sample Widget"]');
  await widget.getByRole('button', { name: 'Add item' }).click();
  await expect(widget.locator('#items li')).toHaveCount(1);
  await demo.wait(500);

  await demo.scene('wrap-up');
  await demo.end();
});