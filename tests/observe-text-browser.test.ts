import { describe, it, expect } from 'vitest';
import { chromium } from 'playwright-core';
import { VISIBLE_TEXT_SCRIPT, rowsFromBoxes, type TextBox } from '../src/runtime/observe-text';

const HTML = `<body style="margin:0;font:16px sans-serif">
<h1>Report</h1>
<table><tr><th>Page Group</th><th>Impressions</th></tr><tr><td>Blog</td><td>308,503</td></tr><tr><td>Tools</td><td>49,388</td></tr></table>
<div><span>3</span><span>%</span></div>
<div style="display:none">hidden text</div>
<span style="visibility:hidden">invisible text</span>
<div style="position:absolute;top:5000px">far below</div>
<div><input aria-label="Search Pages" placeholder="Search Pages..." value="tool"></div>
<div><label><input type="checkbox" checked> Compare previous</label></div>
<div><select aria-label="Group by"><option>Day</option><option selected>Week</option></select></div>
<p style="position:absolute;top:400px;left:600px;margin:0">under the cover</p>
<div style="position:absolute;top:390px;left:590px;width:300px;height:60px;background:#fff">covering box</div>
</body>`;

describe('visible page text', () => {
  it('lists what is visible and uncovered in the viewport as rows, with the state of the form fields', async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.setContent(HTML);
      const boxes = (await page.evaluate(VISIBLE_TEXT_SCRIPT)) as TextBox[];
      const lines = rowsFromBoxes(boxes).split('\n');
      expect(lines).toContain('Report');
      expect(lines).toContain('Page Group | Impressions');
      expect(lines).toContain('Blog | 308,503');
      expect(lines).toContain('Tools | 49,388');
      expect(lines).toContain('3%');
      expect(lines).toContain('[Search Pages: tool]');
      expect(lines).toContain('[Group by: Week]');
      expect(lines).toContain('covering box');
      expect(lines.some((line) => /\[x\].*Compare previous/.test(line))).toBe(true);
      const all = lines.join('\n');
      for (const absent of ['hidden text', 'invisible text', 'far below', 'under the cover']) {
        expect(all).not.toContain(absent);
      }
      expect(all).not.toContain('Day');
    } finally {
      await browser.close();
    }
  }, 60_000);
});
