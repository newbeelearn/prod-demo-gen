import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseSpec } from '../src/ast/source';
import { bareSpecTemplate, scaffoldBareDemo } from '../src/scaffold';

describe('bare demo', () => {
  it('the template is a valid spec without placeholder scenes', () => {
    const text = bareSpecTemplate('my-demo', 'http://x/');
    expect(text).not.toContain('TODO');
    expect(text).toContain('await page.goto("http://x/");');
    expect(parseSpec(text, 'bare.ts').statements).toHaveLength(2);
  });

  it('scaffoldBareDemo creates the spec and the demo config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const files = scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(files.map((f) => path.basename(f))).toEqual(['my-demo.spec.ts', 'demo.config.json']);
    for (const file of files) expect(fs.existsSync(file)).toBe(true);
  });

  it('refuses an existing demo and an invalid name', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(() => scaffoldBareDemo('my-demo', 'http://x/', root)).toThrow(/already exists/);
    expect(() => scaffoldBareDemo('My_Demo', 'http://x/', root)).toThrow(/invalid demo name/);
  });

  it('fills in a demo folder whose spec was deleted and keeps its config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const [spec, config] = scaffoldBareDemo('my-demo', 'http://x/', root);
    fs.unlinkSync(spec);
    fs.writeFileSync(config, '// my own settings\n');
    const created = scaffoldBareDemo('my-demo', 'http://y/', root);
    expect(created).toEqual([spec]);
    expect(fs.readFileSync(config, 'utf8')).toBe('// my own settings\n');
    expect(fs.readFileSync(spec, 'utf8')).toContain('await page.goto("http://y/");');
  });
});
