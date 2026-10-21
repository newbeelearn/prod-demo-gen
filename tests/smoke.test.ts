import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { Command } from 'commander';

function pkgVersion(name: string): string {
  const file = path.join(process.cwd(), 'node_modules', name, 'package.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).version;
}

describe('dependency smoke test', () => {
  it('has the pinned versions installed', () => {
    expect(pkgVersion('zod')).toBe('4.6.7');
    expect(pkgVersion('commander')).toBe('15.0.0');
    expect(pkgVersion('@playwright/test')).toBe('1.64.1');
    expect(pkgVersion('playwright-core')).toBe('1.64.1');
    expect(pkgVersion('vitest')).toBe('5.0.5');
    expect(pkgVersion('tsx')).toBe('4.23.15');
    expect(pkgVersion('typescript')).toBe('7.0.2');
  });

  it('zod parses an object', () => {
    expect(z.object({ a: z.number() }).parse({ a: 1 })).toEqual({ a: 1 });
  });

  it('zod prefault fills nested defaults', () => {
    const schema = z.object({
      inner: z.object({ n: z.number().default(5) }).prefault({}),
    });
    expect(schema.parse({})).toEqual({ inner: { n: 5 } });
  });

  it('commander parses an argument', () => {
    const program = new Command();
    let got = '';
    program.argument('<x>').action((x: string) => {
      got = x;
    });
    program.parse(['node', 'test', 'hi']);
    expect(got).toBe('hi');
  });
});