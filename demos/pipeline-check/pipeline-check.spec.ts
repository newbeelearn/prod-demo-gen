import { test, expect } from '../../src/demo-fixture';

test('pipeline-check', async ({ page, demo }) => {
  await page.setContent('<button id="b" onclick="this.textContent=\'Done\'">Start</button>');
  await demo.scene('first', 'This is the first step.');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  await demo.scene('second', 'And this is the second step.');
  await demo.wait(300);
  await demo.end();
});
