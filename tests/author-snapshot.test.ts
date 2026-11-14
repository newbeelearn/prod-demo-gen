import { describe, it, expect } from 'vitest';
import { elementsView, frameOf, parseSnapshot } from '../src/author/snapshot';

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

describe('parseSnapshot', () => {
  it('reads role, name, ref, flags, value and the frame of every line', () => {
    const entries = parseSnapshot(SNAPSHOT);
    const by = (ref: string) => entries.find((e) => e.ref === ref);
    expect(by('e2')).toMatchObject({ role: 'button', name: 'Last 30 Days', pointer: true, frame: '', value: null });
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
});

describe('elementsView', () => {
  it('lists elements with a reference and headings as context, and skips unnamed generic and iframe elements', () => {
    const view = elementsView(parseSnapshot(SNAPSHOT), 100);
    expect(view.text.split('\n')).toEqual([
      '(heading "GSC Insight")',
      'e2 button "Last 30 Days"',
      'e3 textbox "Queries" = "tool"',
      'e4 checkbox "Compare previous" [checked]',
      'e5 button "Save: now"',
      'e6 link "Docs"',
      'f1e2 button "Apply"',
      'e8 combobox "Month" = "8: Aug"',
    ]);
    expect(view.refs).toEqual(['e2', 'e3', 'e4', 'e5', 'e6', 'f1e2', 'e8']);
    expect(view).toMatchObject({ shown: 7, total: 7 });
  });

  it('cuts the list and says how many elements are missing', () => {
    const view = elementsView(parseSnapshot(SNAPSHOT), 3);
    expect(view.text.split('\n')).toHaveLength(4);
    expect(view.text).toContain('more elements not shown');
    expect(view.refs).toEqual(['e2', 'e3']);
  });

  it('shortens very long names', () => {
    const long = 'x'.repeat(200);
    const view = elementsView(parseSnapshot(`- button "${long}" [ref=e1]`), 10);
    expect(view.text.length).toBeLessThan(120);
    expect(view.text).toContain('…');
  });
});
