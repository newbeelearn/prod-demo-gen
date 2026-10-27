import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DEMO_CONFIG_TEMPLATE, scaffoldDemo, specTemplate } from '../src/scaffold';

describe('specTemplate', () => {
  it('has the fixture import, the goto, the markers and the end call', () => {
    const text = specTemplate('my-demo', 'http://localhost:3000/');
    expect(text).toContain("import { test, expect } from '../../src/demo-fixture';");
    expect(text).toContain("test('my-demo', async ({ page, demo }) => {");
    expect(text).toContain('await page.goto("http://localhost:3000/");');
    expect(text).toContain("await demo.scene('intro'");
    expect(text).toContain('await demo.end();');
  });
});

describe('scaffoldDemo', () => {
  it('creates the spec and the demo config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    const [spec, config] = scaffoldDemo('my-demo', 'http://localhost:3000/', root);
    expect(spec).toBe(path.join(root, 'demos', 'my-demo', 'my-demo.spec.ts'));
    expect(fs.readFileSync(config, 'utf8')).toBe(DEMO_CONFIG_TEMPLATE);
    expect(fs.existsSync(spec)).toBe(true);
  });

  it('refuses to overwrite an existing demo', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    scaffoldDemo('my-demo', 'http://x/', root);
    expect(() => scaffoldDemo('my-demo', 'http://x/', root)).toThrow(/already exists/);
  });

  it('rejects an invalid name', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-new-'));
    expect(() => scaffoldDemo('My_Demo', 'http://x/', root)).toThrow(/invalid demo name/);
  });
});
