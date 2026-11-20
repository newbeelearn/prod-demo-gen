import { describe, it, expect } from 'vitest';
import { parseSnapshot } from '../src/author/snapshot';
import { buildVocabulary, describeElement, relevance, renderVocabularyText, wordsOf } from '../src/author/vocabulary';

const viewport = { width: 1280, height: 800 };

describe('buildVocabulary', () => {
  it('offers every element, the best match for the goal first, also elements below the visible part', () => {
    const entries = parseSnapshot(
      [
        '- button "Alpha" [ref=e1] [box=10,10,80,30]',
        '- textbox "Search Pages..." [ref=e2] [box=10,2000,200,30]',
        '- button "Beta" [ref=e3] [box=100,10,80,30]',
        '- generic [ref=e4]',
        '- iframe [ref=e5]',
      ].join('\n'),
    );
    const view = buildVocabulary(entries, viewport, 'filter the pages by tool', 40);
    expect(view.text.split('\n')).toEqual(['textbox "Search Pages..."', 'button "Alpha"', 'button "Beta"']);
    expect(view.entries.map((e) => e.ref)).toEqual(['e2', 'e1', 'e3']);
    expect(view).toMatchObject({ total: 3, visible: 2, shown: 3 });
  });

  it('cuts the list at maxElements and says how many are left out', () => {
    const entries = parseSnapshot(Array.from({ length: 6 }, (_, i) => `- button "B${i}" [ref=e${i + 1}]`).join('\n'));
    const view = buildVocabulary(entries, viewport, '', 4);
    expect(view.text.split('\n')).toHaveLength(5);
    expect(view.text.split('\n')[4]).toBe('... (2 less likely elements not shown)');
    expect(view.shown).toBe(4);
  });

  it('describes flags and values and shortens long names', () => {
    const [box, field, long] = parseSnapshot(
      ['- checkbox "Compare previous" [checked] [ref=e1]', '- textbox "Queries": tool', `- button "${'x'.repeat(200)}" [ref=e3]`].join('\n'),
    );
    expect(describeElement(box)).toBe('checkbox "Compare previous" [checked]');
    expect(describeElement(field)).toBe('textbox "Queries" = "tool"');
    expect(describeElement(long).length).toBeLessThan(100);
  });
});

describe('relevance', () => {
  it('splits words, drops a plural s, and scores matches with the goal', () => {
    expect(wordsOf('Filters the Pages!')).toEqual(['filter', 'the', 'page']);
    expect(wordsOf('from September 1 to September 30')).toEqual(['from', 'september', '1', 'september', '30']);
    const goal = new Set(wordsOf('compare previous data'));
    const [box, button] = parseSnapshot('- checkbox "Compare previous" [ref=e1]\n- button "Apply" [ref=e2]');
    expect(relevance(box, goal)).toBe(5);
    expect(relevance(button, goal)).toBe(0);
  });
});

describe('which elements are offered', () => {
  it('offers interactive roles only: no headings or column headers, cells only when they are clickable', () => {
    const entries = parseSnapshot(
      [
        '- heading "Pages" [level=3] [ref=e1]',
        '- columnheader "Clicks" [ref=e2]',
        '- cell "United States" [ref=e3]',
        '- cell "Germany" [ref=e4] [cursor=pointer]',
        '- link "Docs" [ref=e5] [cursor=pointer]',
        '- generic [ref=e6] [cursor=pointer]: E',
        '- tab "Overview" [ref=e7]',
      ].join('\n'),
    );
    const view = buildVocabulary(entries, viewport, '', 40);
    expect(view.text.split('\n')).toEqual(['cell "Germany"', 'link "Docs"', 'tab "Overview"']);
  });

  it('lists fields by placeholder or by a numbered label', () => {
    const entries = parseSnapshot(
      ['- textbox [ref=e1]:', '  - /placeholder: Search Pages...', '- combobox [ref=e2]: "8"', '- button [ref=e3]'].join('\n'),
    );
    const view = buildVocabulary(entries, viewport, 'search pages', 40);
    expect(view.text.split('\n')).toEqual(['textbox "Search Pages..."', 'combobox "combobox 1" = "8"']);
  });
});

describe('select options', () => {
  it('shows the options of a list, at most 15, and the number of hidden elements', () => {
    const [list] = parseSnapshot('- combobox [ref=e1]: "8"');
    list.options = ['Jan', 'Feb', 'Mar'];
    expect(describeElement(list)).toBe('combobox "combobox 1" = "8" [options: Jan | Feb | Mar]');
    list.options = Array.from({ length: 20 }, (_, i) => `M${i + 1}`);
    expect(describeElement(list)).toContain('M15 | ...]');
    list.options = null;
    expect(renderVocabularyText([list], 3)).toBe('combobox "combobox 1" = "8"\n... (3 less likely elements not shown)');
  });
});

describe('numbers in the goal', () => {
  it('keeps the buttons whose names are numbers from the goal, also when many other buttons compete', () => {
    const entries = parseSnapshot(Array.from({ length: 60 }, (_, i) => `- button "${i + 1}" [ref=e${i + 1}]`).join('\n'));
    const view = buildVocabulary(entries, viewport, 'set the range from September 1 to September 30', 5);
    expect(view.text.split('\n').slice(0, 5)).toEqual(['button "1"', 'button "30"', 'button "2"', 'button "3"', 'button "4"']);
  });
});
