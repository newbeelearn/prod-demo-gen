import { describe, it, expect } from 'vitest';
import {
  EditsFileSchema,
  markerStatement,
  normalizeEditsFile,
  oneLine,
  resolveEdits,
  validateEdits,
} from '../src/ast/edits';

describe('markerStatement', () => {
  it('builds a silent marker', () => {
    expect(markerStatement({ insertBefore: 0, id: 'intro' })).toBe("await demo.scene('intro');");
  });

  it('builds a marker with narration', () => {
    expect(markerStatement({ insertBefore: 0, id: 'intro', narration: 'Hello there.' })).toBe(
      "await demo.scene('intro', 'Hello there.');",
    );
  });

  it('adds an options object after the narration', () => {
    expect(
      markerStatement({ insertBefore: 0, id: 'intro', narration: 'Hello.', caption: 'Hi', padMs: 300 }),
    ).toBe("await demo.scene('intro', 'Hello.', { caption: 'Hi', padMs: 300 });");
  });

  it('uses null as the narration when only options are given', () => {
    expect(markerStatement({ insertBefore: 0, id: 'a', offsetMs: 100 })).toBe(
      "await demo.scene('a', null, { offsetMs: 100 });",
    );
  });

  it('escapes quotes and backslashes and collapses whitespace', () => {
    expect(markerStatement({ insertBefore: 0, id: 'x', narration: "It's a \\ test\n  here" })).toBe(
      "await demo.scene('x', 'It\\'s a \\\\ test here');",
    );
  });
});

describe('validateEdits', () => {
  it('accepts valid edits', () => {
    expect(
      validateEdits([{ insertBefore: 0, id: 'a' }, { insertBefore: 3, id: 'b', narration: 'x' }], 3, ['old']),
    ).toEqual([]);
  });

  it('reports every problem at once', () => {
    const errors = validateEdits(
      [
        { insertBefore: 9, id: 'a' },
        { insertBefore: 0, id: 'old' },
        { insertBefore: 0, id: 'a', narration: '   ' },
        { insertBefore: 0, id: 'b', caption: '' },
      ],
      3,
      ['old'],
    );
    expect(errors).toHaveLength(5);
    expect(errors[0]).toContain('beyond the end');
    expect(errors[1]).toContain('scene id already exists');
    expect(errors[2]).toContain('scene id already exists');
    expect(errors[3]).toContain('narration is empty');
    expect(errors[4]).toContain('caption is empty');
  });
});

describe('EditsFileSchema', () => {
  it('accepts an array and an object with basedOn', () => {
    const array = EditsFileSchema.parse([{ insertBefore: 0, id: 'load-data', narration: 'Hi.' }]);
    expect(normalizeEditsFile(array)).toEqual({
      basedOn: undefined,
      edits: [{ insertBefore: 0, id: 'load-data', narration: 'Hi.' }],
    });
    const object = EditsFileSchema.parse({ basedOn: 'abc123', edits: [{ before: '1:a3f9c1', id: 'x' }] });
    expect(normalizeEditsFile(object)).toEqual({ basedOn: 'abc123', edits: [{ before: '1:a3f9c1', id: 'x' }] });
  });

  it('requires exactly one of insertBefore and before', () => {
    expect(EditsFileSchema.safeParse([{ insertBefore: 0, before: '1:abcdef', id: 'a' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ id: 'a' }]).success).toBe(false);
  });

  it('rejects a bad id, a negative index and a malformed anchor', () => {
    expect(EditsFileSchema.safeParse([{ insertBefore: 0, id: 'Load_Data' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ insertBefore: -1, id: 'a' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ before: 'a3f9c1', id: 'a' }]).success).toBe(false);
    expect(EditsFileSchema.safeParse([{ before: '0:a3f9c1', id: 'a' }]).success).toBe(false);
  });
});

describe('resolveEdits', () => {
  const pad = (hex: string): string => hex + '0'.repeat(40 - hex.length);
  const items = [
    { index: 0, anchor: '1:a3f9c1', hash: pad('a3f9c1') },
    { index: 1, anchor: '2:a3f9c1', hash: pad('a3f9c1') },
    { index: 2, anchor: '1:b00000', hash: pad('b00000') },
  ];

  it('resolves anchors by occurrence and hash prefix, and keeps indexes', () => {
    const { edits, errors } = resolveEdits(
      [
        { before: '2:a3f9c1', id: 'x' },
        { before: '1:a3f9', id: 'y' },
        { insertBefore: 2, id: 'z' },
      ],
      items,
    );
    expect(errors).toEqual([]);
    expect(edits).toEqual([
      { id: 'x', insertBefore: 1 },
      { id: 'y', insertBefore: 0 },
      { id: 'z', insertBefore: 2 },
    ]);
  });

  it('reports unknown and ambiguous anchors', () => {
    const { errors } = resolveEdits(
      [
        { before: '3:a3f9c1', id: 'x' },
        { before: '1:abcd', id: 'y' },
      ],
      [
        ...items,
        { index: 3, anchor: '1:abcd11', hash: pad('abcd11') },
        { index: 4, anchor: '1:abcd22', hash: pad('abcd22') },
      ],
    );
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('not found');
    expect(errors[1]).toContain('ambiguous');
  });
});

describe('oneLine', () => {
  it('collapses all whitespace', () => {
    expect(oneLine('  a \n\n b\t c ')).toBe('a b c');
  });
});
