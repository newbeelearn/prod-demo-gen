import { describe, it, expect } from 'vitest';
import type { OutlineItem } from '../src/ast/outline';
import { normalizeScenes, plainSummary, proposeVars } from '../src/ai/propose';
import { resolveConfig } from '../src/schemas/index';

function item(index: number, summary: string, markerId: string | null = null): OutlineItem {
  return {
    index,
    line: index + 4,
    kind: markerId !== null ? 'marker' : 'statement',
    markerId,
    text: summary,
    summary: markerId !== null ? `marker "${markerId}"` : summary,
    hash: `h${index}`,
    anchor: `1:h${index}`,
  };
}

// 0 = open, 1..38 = steps, 39 = the closing demo.end()
const LONG: OutlineItem[] = Array.from({ length: 40 }, (_, i) =>
  item(i, i === 39 ? 'await demo.end();' : i === 0 ? 'open "http://x/"' : `click button "S${i}"`),
);

const NINE = [1, 7, 9, 13, 18, 23, 29, 31, 33].map((start, i) => ({ start, id: `s${i + 1}`, hint: `h${i + 1}` }));

describe('merging scenes that are too short', () => {
  it('turns the nine proposals of the GSC run into six scenes with minStatements 3, and keeps nine with 2', () => {
    const three = normalizeScenes(NINE, LONG, { maxScenes: 12, minStatements: 3 });
    expect(three.scenes.map((s) => s.insertBefore)).toEqual([1, 9, 13, 18, 23, 33]);
    expect(three.scenes.map((s) => s.id)).toEqual(['s1', 's3', 's4', 's5', 's6', 's9']);
    expect(three.notes).toHaveLength(3);
    const two = normalizeScenes(NINE, LONG, { maxScenes: 12, minStatements: 2 });
    expect(two.scenes.map((s) => s.insertBefore)).toEqual([1, 7, 9, 13, 18, 23, 29, 31, 33]);
  });

  it('a first scene that is too short absorbs the next scene', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: 'A.' },
        { start: 2, id: 'b', hint: 'B.' },
        { start: 6, id: 'c', hint: 'C.' },
      ],
      LONG,
      { maxScenes: 12, minStatements: 3 },
    );
    expect(result.scenes.map((s) => [s.insertBefore, s.id])).toEqual([
      [1, 'a'],
      [6, 'c'],
    ]);
    expect(result.notes.join(' ')).toContain('scene "b" dropped');
  });

  it('a last scene that is too short is merged into the one before it', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: 'A.' },
        { start: 38, id: 'b', hint: 'B.' },
      ],
      LONG,
      { maxScenes: 12, minStatements: 3 },
    );
    expect(result.scenes.map((s) => s.id)).toEqual(['a']);
  });

  it('keeps a single scene even when it is short', () => {
    const tiny = [item(0, 'open "http://x/"'), item(1, 'click button "A"'), item(2, 'await demo.end();')];
    const result = normalizeScenes([{ start: 1, id: 'a', hint: 'A.' }], tiny, { maxScenes: 12, minStatements: 2 });
    expect(result.scenes).toEqual([{ insertBefore: 1, id: 'a', hint: 'A.' }]);
  });

  it('drops a scene right after an existing marker when the marker scene would be too short', () => {
    const items = [
      item(0, 'open "http://x/"'),
      item(1, 'click button "A"'),
      item(2, 'click button "B"'),
      item(3, '', 'm'),
      item(4, 'click button "C"'),
      item(5, 'await demo.end();'),
    ];
    const result = normalizeScenes([{ start: 4, id: 'x', hint: 'X.' }], items, { maxScenes: 12, minStatements: 2 });
    expect(result.scenes).toEqual([]);
    expect(result.notes.join(' ')).toContain('since the scene at step 3');
  });
});

describe('plainSummary', () => {
  it('hides long CSS selectors but keeps ordinary long text', () => {
    expect(plainSummary('click element "div:nth-child(19) > .card > .flex.items-center > .btn"')).toBe(
      'click element (a page element)',
    );
    const ordinary = 'fill field "x" with "this is an ordinary sentence of text"';
    expect(plainSummary(ordinary)).toBe(ordinary);
    expect(plainSummary('click button "Apply"')).toBe('click button "Apply"');
  });

  it('is used in the list the model reads', () => {
    const items = [
      item(0, 'open "http://x/"'),
      item(1, 'click element "div:nth-child(19) > .card > .flex.items-center > .btn"'),
      item(2, 'await demo.end();'),
    ];
    expect(proposeVars(resolveConfig({}), items).outline).toBe('[0] open "http://x/"\n[1] click element (a page element)');
  });
});
