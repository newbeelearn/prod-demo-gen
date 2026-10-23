import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from '../../src/demo-fixture';

const html =
  '<body style="margin:0;background:#fff"><style>@keyframes m{from{left:0}to{left:1100px}}' +
  '#b{position:absolute;top:300px;width:100px;height:40px;background:#06c;animation:m 2s linear infinite alternate}</style>' +
  '<div id="b"></div></body>';

test('calibration', async ({ page, demo }) => {
  await page.setContent(html);
  await demo.scene('settle');
  await demo.wait(1500);
  await demo.scene('flash');
  const flashMs = demo.elapsedMs();
  await page.evaluate(() => {
    document.body.style.background = '#f00';
  });
  await demo.wait(1000);
  await page.evaluate(() => {
    document.body.style.background = '#fff';
  });
  await demo.wait(500);
  await demo.scene('done');
  await demo.end();

  const dir = path.join(process.cwd(), '.build', 'calibration');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'flash.json'), JSON.stringify({ flashMs }));
});
