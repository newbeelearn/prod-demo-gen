import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir } from '../src/io';
import { specFile } from '../src/project';
import { bareSpecTemplate } from '../src/scaffold';
import { resolveConfig } from '../src/schemas/index';
import { codegenDemo, formatCodegen } from '../src/stages/codegen';

const RECORDED = [
  "import { test, expect } from '@playwright/test';",
  '',
  "test('test', async ({ page }) => {",
  "  await page.goto('http://localhost/app');",
  "  await page.getByRole('textbox', { name: 'Search' }).click();",
  "  await page.getByRole('textbox', { name: 'Search' }).fill('tool');",
  "  await page.getByRole('textbox', { name: 'Search' }).press('Enter');",
  '});',
  '',
].join('\n');

const WITH_SCENES = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/app');",
  "  await demo.scene('one', 'First.');",
  "  await page.getByRole('button', { name: 'A' }).click();",
  "  await demo.scene('two', 'Second.');",
  "  await page.getByRole('button', { name: 'B' }).click();",
  "  await page.getByRole('button', { name: 'C' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const config = resolveConfig({});

function fakeRun(calls: string[][]): (args: string[]) => number {
  return (args) => {
    calls.push(args);
    fs.writeFileSync(args[args.indexOf('-o') + 1], RECORDED);
    return 0;
  };
}

function makeRoot(spec?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-codegen-'));
  if (spec !== undefined) {
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec);
  }
  return root;
}

describe('pdg codegen', () => {
  it('creates a bare demo, records with the viewport of the demo and stitches the recording in', async () => {
    const root = makeRoot();
    const calls: string[][] = [];
    const result = await codegenDemo('demo-new', { root, config, url: 'http://localhost/app', run: fakeRun(calls) });
    expect(result.created).toBe(true);
    expect(calls[0].slice(0, 5)).toEqual([
      'playwright',
      'codegen',
      '--target=playwright-test',
      '--viewport-size',
      '1280,800',
    ]);
    expect(calls[0][calls[0].length - 1]).toBe('http://localhost/app');
    const spec = fs.readFileSync(specFile('demo-new', root), 'utf8');
    expect(spec.match(/page\.goto/g)).toHaveLength(1);
    expect(spec).toContain("  await page.getByRole('textbox', { name: 'Search' }).fill('tool');");
    const text = formatCodegen(result);
    expect(text).toContain('created demos/demo-new/ (bare spec)');
    expect(text).toContain('inserted 3 statements before demo.end()');
  });

  it('--no-stitch records and leaves the spec alone', async () => {
    const root = makeRoot();
    const result = await codegenDemo('demo-new', {
      root,
      config,
      url: 'http://localhost/app',
      noStitch: true,
      run: fakeRun([]),
    });
    expect(result.stitched).toBeNull();
    expect(fs.existsSync(result.recordedFile)).toBe(true);
    expect(fs.readFileSync(specFile('demo-new', root), 'utf8')).toBe(bareSpecTemplate('demo-new', 'http://localhost/app'));
    expect(formatCodegen(result)).toContain('pdg stitch demo-new');
  });

  it('needs --url to create a demo and does not start the browser without it', async () => {
    const calls: string[][] = [];
    await expect(codegenDemo('demo-new', { root: makeRoot(), config, run: fakeRun(calls) })).rejects.toThrow('--url');
    expect(calls).toHaveLength(0);
  });

  it('a spec that already has statements needs a flag or a terminal; the recording stays in .build', async () => {
    const root = makeRoot(WITH_SCENES);
    await expect(codegenDemo('demo-a', { root, config, interactive: false, run: fakeRun([]) })).rejects.toThrow(
      '--append',
    );
    expect(fs.existsSync(path.join(buildDir('demo-a', root), 'codegen.ts'))).toBe(true);
    expect(fs.readFileSync(specFile('demo-a', root), 'utf8')).toBe(WITH_SCENES);
  });

  it('replaces the statements of a scene chosen in the question and keeps a backup', async () => {
    const root = makeRoot(WITH_SCENES);
    const result = await codegenDemo('demo-a', {
      root,
      config,
      run: fakeRun([]),
      choose: async (choices) => choices.find((c) => c.mode.kind === 'replace' && c.mode.scene === 'two')?.mode ?? null,
    });
    expect(result.stitched).toMatchObject({ inserted: 3, removed: 2 });
    const spec = fs.readFileSync(specFile('demo-a', root), 'utf8');
    expect(spec).not.toContain("name: 'B'");
    expect(spec).toContain("press('Enter')");
    expect(fs.readFileSync(path.join(buildDir('demo-a', root), 'spec.before-stitch.ts'), 'utf8')).toBe(WITH_SCENES);
  });

  it('passes the storage files and extra arguments before the URL, and takes the URL from the spec', async () => {
    const root = makeRoot(WITH_SCENES);
    const calls: string[][] = [];
    await codegenDemo('demo-a', {
      root,
      config,
      loadStorage: 'auth.json',
      saveStorage: 'out.json',
      extra: ['--lang=en'],
      mode: { kind: 'append' },
      run: fakeRun(calls),
    });
    const args = calls[0];
    expect(args).toEqual(expect.arrayContaining(['--load-storage', 'auth.json', '--save-storage', 'out.json', '--lang=en']));
    expect(args[args.length - 1]).toBe('http://localhost/app');
  });
});
