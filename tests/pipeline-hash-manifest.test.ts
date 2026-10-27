import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { combineHashes, hashFile, hashJson } from '../src/pipeline/hash';
import { appendLog, readManifest, writeManifest } from '../src/pipeline/manifest';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-manifest-'));

describe('hash helpers', () => {
  it('hashFile depends on the content only', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'same');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'same');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'other');
    expect(hashFile(path.join(dir, 'a.txt'))).toBe(hashFile(path.join(dir, 'b.txt')));
    expect(hashFile(path.join(dir, 'a.txt'))).not.toBe(hashFile(path.join(dir, 'c.txt')));
  });

  it('hashFile names the problem when the file is missing', () => {
    expect(() => hashFile(path.join(tmp(), 'missing.json'))).toThrow(/not found/);
  });

  it('hashJson ignores key order', () => {
    expect(hashJson({ a: 1, b: { c: 2, d: 3 } })).toBe(hashJson({ b: { d: 3, c: 2 }, a: 1 }));
    expect(hashJson({ a: 1 })).not.toBe(hashJson({ a: 2 }));
  });

  it('combineHashes is order sensitive', () => {
    expect(combineHashes(['a', 'b'])).not.toBe(combineHashes(['b', 'a']));
    expect(combineHashes(['a', 'b'])).toBe(combineHashes(['a', 'b']));
  });
});

describe('manifest and log', () => {
  it('round-trips a manifest', () => {
    const dir = tmp();
    writeManifest(dir, { collect: 'abc' });
    expect(readManifest(dir)).toEqual({ collect: 'abc' });
  });

  it('treats a missing manifest as empty', () => {
    expect(readManifest(tmp())).toEqual({});
  });

  it('treats a corrupt manifest as empty', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{ not json');
    expect(readManifest(dir)).toEqual({});
  });

  it('appends log lines', () => {
    const dir = tmp();
    appendLog(dir, 'one');
    appendLog(dir, 'two\n');
    expect(fs.readFileSync(path.join(dir, 'pipeline.log'), 'utf8')).toBe('one\ntwo\n');
  });
});
