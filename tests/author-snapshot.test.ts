import { describe, it, expect } from 'vitest';
import { frameOf, isVisible, parseSnapshot } from '../src/author/snapshot';

const SNAPSHOT = [
  '- generic [ref=e1]:',
  '  - heading "GSC Insight" [level=1]',
  '  - button "Last 30 Days" [ref=e2] [cursor=pointer]',
  '  - textbox "Search Pages...": tool',
  '  - textbox "Queries" [ref=e3]: tool',
  '  - checkbox "Compare previous" [checked] [ref=e4] [cursor=pointer]',
  '  - \'button "Save: now" [ref=e5] [cursor=pointer]\'',
  '  - link "Docs" [ref=e6] [cursor=pointer]:',
  '    - /url: /docs',
  '  - text: Some text',
  '  - iframe [ref=e7]:',
  '    - button "Apply" [ref=f1e2] [cursor=pointer]',
  '  - combobox "Month" [ref=e8]: "8: Aug"',
].join('\n');

const BOXED = [
  '- generic [ref=e1] [box=0,0,1280,800]:',
  '  - button "Last 30 Days" [ref=e2] [cursor=pointer] [box=100,50,120,32]',
  '  - button "Below" [ref=e3] [box=100,900,80,30]',
  '  - iframe [ref=e4] [box=10,200,600,400]:',
  '    - button "Apply" [ref=f1e1] [box=20,30,60,24]',
  '  - button "NoBox" [ref=e5]',
].join('\n');

describe('parseSnapshot', () => {
  it('reads role, name, ref, flags, value and the frame of every line', () => {
    const entries = parseSnapshot(SNAPSHOT);
    const by = (ref: string) => entries.find((e) => e.ref === ref);
    expect(by('e2')).toMatchObject({ role: 'button', name: 'Last 30 Days', pointer: true, frame: '', value: null, box: null });
    expect(by('e3')).toMatchObject({ role: 'textbox', name: 'Queries', value: 'tool' });
    expect(by('e4')?.attrs).toEqual(['checked']);
    expect(by('f1e2')).toMatchObject({ role: 'button', name: 'Apply', frame: 'f1' });
    expect(entries.find((e) => e.role === 'heading')).toMatchObject({ name: 'GSC Insight', ref: null, attrs: ['level=1'] });
  });

  it('handles quoted keys, quoted values and ignores property lines', () => {
    const entries = parseSnapshot(SNAPSHOT);
    expect(entries.find((e) => e.ref === 'e5')?.name).toBe('Save: now');
    expect(entries.find((e) => e.ref === 'e8')?.value).toBe('8: Aug');
    expect(entries.some((e) => e.role === '/url')).toBe(false);
    expect(entries.find((e) => e.role === 'text')?.value).toBe('Some text');
  });

  it('knows the frame of a reference', () => {
    expect(frameOf('e12')).toBe('');
    expect(frameOf('f2e5')).toBe('f2');
  });

  it('reads bounding boxes and adds the position of the iframe to elements inside it', () => {
    const entries = parseSnapshot(BOXED);
    const by = (ref: string) => entries.find((e) => e.ref === ref)!;
    expect(by('e2').box).toEqual({ x: 100, y: 50, width: 120, height: 32 });
    expect(by('f1e1').box).toEqual({ x: 20, y: 30, width: 60, height: 24 });
    expect(by('f1e1').absBox).toEqual({ x: 30, y: 230, width: 60, height: 24 });
  });

  it('tells which elements are inside the viewport; an element without a box counts as visible', () => {
    const entries = parseSnapshot(BOXED);
    const visible = (ref: string) => isVisible(entries.find((e) => e.ref === ref)!, 1280, 800);
    expect(visible('e2')).toBe(true);
    expect(visible('e3')).toBe(false);
    expect(visible('f1e1')).toBe(true);
    expect(visible('e5')).toBe(true);
  });

  it('uses the placeholder of an unnamed field as its label', () => {
    const entries = parseSnapshot(
      ['- textbox [ref=e113] [box=673,809,571,30]:', '  - /placeholder: Search Pages...', '- button "Go" [ref=e114]'].join('\n'),
    );
    expect(entries.find((e) => e.ref === 'e113')).toMatchObject({ name: '', placeholder: 'Search Pages...', label: 'Search Pages...' });
    expect(entries.find((e) => e.ref === 'e114')).toMatchObject({ placeholder: null, label: 'Go' });
  });

  it('numbers unnamed fields by role and leaves unnamed buttons without a label', () => {
    const entries = parseSnapshot(
      ['- combobox [ref=e1]: "8"', '- combobox [ref=e2]: "2026"', '- textbox [ref=e3]', '- button [ref=e4]'].join('\n'),
    );
    expect(entries.map((e) => e.label)).toEqual(['combobox 1', 'combobox 2', 'textbox 1', '']);
  });

  it('collects the options that are listed under a select and remembers the line of every element', () => {
    const entries = parseSnapshot(
      ['- combobox [ref=e1]: Jan', '  - option "Jan" [selected]', '  - option "Feb"', '- list [ref=e2]:', '  - option "x"'].join('\n'),
    );
    expect(entries[0].options).toEqual(['Jan', 'Feb']);
    expect(entries.find((e) => e.ref === 'e2')?.options).toBeNull();
    expect(entries.map((e) => e.line)).toEqual([0, 1, 2, 3, 4]);
  });
});
