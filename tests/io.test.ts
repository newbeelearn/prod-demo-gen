import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { NarrationFileSchema } from '../src/schemas/index';

const validFile = {
  version: 1 as const,
  demo: 'demo-a',
  scenes: [
    { id: 'one', order: 0, narration: 'Hello.', caption: null, tts: null, padMs: null, offsetMs: 0 },
  ],
};

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-io-'));
}

describe('io helpers', () => {
  it('buildDir joins root, .build and demo', () => {
    expect(buildDir('x', '/r')).toBe(path.join('/r', '.build', 'x'));
  });

  it('round-trips a valid file and creates parent folders', () => {
    const file = path.join(tmp(), 'a', 'b', 'narration.json');
    writeJson(file, NarrationFileSchema, validFile);
    expect(readJson(file, NarrationFileSchema)).toEqual(validFile);
  });

  it('refuses to write invalid data', () => {
    const file = path.join(tmp(), 'narration.json');
    const bad = { ...validFile, version: 2 as unknown as 1 };
    expect(() => writeJson(file, NarrationFileSchema, bad)).toThrow(/refusing to write/);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('throws a clear error for a missing file', () => {
    const file = path.join(tmp(), 'missing.json');
    expect(() => readJson(file, NarrationFileSchema)).toThrow(/cannot read JSON/);
  });

  it('throws a clear error for invalid content', () => {
    const file = path.join(tmp(), 'bad.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, demo: '', scenes: [] }));
    expect(() => readJson(file, NarrationFileSchema)).toThrow(/invalid/);
  });
});