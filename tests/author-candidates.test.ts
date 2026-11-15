import { describe, it, expect } from 'vitest';
import { buildCandidates, relevance, wordsOf } from '../src/author/candidates';
import { parseSnapshot } from '../src/author/snapshot';

const viewport = { width: 1280, height: 800 };

describe('buildCandidates', () => {
  it('lists only elements inside the viewport, numbered, with visible headings as context', () => {
    const entries = parseSnapshot(
      [
        '- generic [ref=e1] [box=0,0,1280,800]:',
        '  - heading "Pages" [level=1] [box=10,10,200,30]',
        '  - heading "Hidden section" [level=2] [box=10,1500,200,30]',
        '  - button "Last 30 Days" [ref=e2] [cursor=pointer] [box=100,50,120,32]',
        '  - textbox "Search" [ref=e3] [box=300,50,200,32]: tool',
        '  - checkbox "Compare previous" [checked] [ref=e4] [box=100,100,20,20]',
        '  - button "Far below" [ref=e5] [box=100,2000,80,30]',
        '  - iframe [ref=e6] [box=0,300,600,400]:',
        '    - button "Apply" [ref=f1e1] [box=20,30,60,24]',
      ].join('\n'),
    );
    const view = buildCandidates(entries, viewport, 'anything', 40);
    expect(view.text.split('\n')).toEqual([
      '(heading "Pages")',
      '1 button "Last 30 Days"',
      '2 textbox "Search" = "tool"',
      '3 checkbox "Compare previous" [checked]',
      '4 button "Apply"',
    ]);
    expect(view.candidates.map((c) => [c.n, c.entry.ref])).toEqual([
      [1, 'e2'],
      [2, 'e3'],
      [3, 'e4'],
      [4, 'f1e1'],
    ]);
    expect(view).toMatchObject({ total: 5, visible: 4, shown: 4 });
  });

  it('keeps the most relevant elements for the goal when there are too many, in page order', () => {
    const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
    const lines = [
      ...names.slice(0, 2).map((n, i) => `- button "${n}" [ref=e${i + 1}]`),
      '- textbox "Search Pages..." [ref=e3]',
      ...names.slice(2).map((n, i) => `- button "${n}" [ref=e${i + 4}]`),
    ];
    const view = buildCandidates(parseSnapshot(lines.join('\n')), viewport, 'filter the pages by the word tool', 3);
    expect(view.text.split('\n')).toEqual([
      '1 button "Alpha"',
      '2 button "Beta"',
      '3 textbox "Search Pages..."',
      '... (3 less likely elements not shown)',
    ]);
    expect(view).toMatchObject({ total: 6, visible: 6, shown: 3 });
  });

  it('skips unnamed generic elements and iframes', () => {
    const view = buildCandidates(parseSnapshot('- generic [ref=e1]\n- iframe [ref=e2]\n- button "Go" [ref=e3]'), viewport, '', 10);
    expect(view.candidates.map((c) => c.entry.ref)).toEqual(['e3']);
  });
});

describe('relevance', () => {
  it('splits words, drops a plural s, and scores matches with the goal', () => {
    expect(wordsOf('Filters the Pages!')).toEqual(['filter', 'the', 'page']);
    const goal = new Set(wordsOf('compare previous data'));
    const [box, button] = parseSnapshot('- checkbox "Compare previous" [ref=e1]\n- button "Apply" [ref=e2]');
    expect(relevance(box, goal)).toBe(5);
    expect(relevance(button, goal)).toBe(0);
  });
});
