import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EvalFixtureSchema } from '../src/ai/eval';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, readJson, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { evalNarration, listFixtures } from '../src/stages/eval-narration';

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return {
      content: JSON.stringify({ narration: `In part ${this.requests.length} we use the table and watch it change.` }),
      completionTokens: 9,
    };
  }
}

const config = resolveConfig({});

function rootWithFixture(name: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-evalstage-'));
  const dir = path.join(root, 'evals', 'narration');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), 'evals', 'narration', `${name}.json`), path.join(dir, `${name}.json`));
  return root;
}

function rootWithDemo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-evalstage-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(
    path.join(specDir, 'demo-a.spec.ts'),
    [
      "import { test, expect } from '../../src/demo-fixture';",
      '',
      "test('t', async ({ page, demo }) => {",
      "  await demo.scene('one', 'My own narration.', { ai: 'Add an item' });",
      "  await page.getByRole('button', { name: 'Add' }).click();",
      '  await demo.end();',
      '});',
      '',
    ].join('\n'),
  );
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'observe', '00-one.txt'), 'Shop\nAdd');
  fs.writeFileSync(path.join(dir, 'observe', '01-end.txt'), 'Shop\nAdded to cart');
  const state = (index: number, label: string, name: string) => ({
    index,
    label,
    url: 'http://x/',
    title: 'T',
    screenshot: null,
    text: `observe/${name}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, {
    version: 1,
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'end', '01-end')],
    scenes: [{ id: 'one', order: 0, narration: 'My own narration.', caption: null, ai: { hint: 'Add an item' }, before: 0, after: 1 }],
  });
  return root;
}

describe('committed fixtures', () => {
  it('are valid and listed', () => {
    const names = listFixtures(process.cwd());
    expect(names).toEqual(expect.arrayContaining(['gsc-insight', 'notes-app']));
    for (const name of names) {
      const fixture = readJson(path.join(process.cwd(), 'evals', 'narration', `${name}.json`), EvalFixtureSchema);
      expect(fixture.scenes.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('evalNarration', () => {
  it('runs a fixture at several levels, writes a report and returns summaries', async () => {
    const root = rootWithFixture('notes-app');
    const client = new FnClient();
    const outcome = await evalNarration({
      root,
      config,
      fixture: 'notes-app',
      levels: ['steps', 'text'],
      runs: 2,
      client,
    });
    expect(outcome.name).toBe('notes-app');
    expect(outcome.records).toHaveLength(12);
    expect(outcome.summaries.map((s) => s.level)).toEqual(['steps', 'text']);
    expect(outcome.summaries[0].okRate).toBe(1);
    expect(fs.readFileSync(outcome.reportFile, 'utf8')).toContain('# Narration evaluation: notes-app');
    const textQuestion = client.requests[client.requests.length - 1].messages;
    expect(JSON.stringify(textQuestion)).toContain('Page text at the end of the scene');
    expect(JSON.stringify(client.requests[0].messages)).toContain('Product: Notes');
  });

  it('uses the scenes, steps, ai options and references of a real demo', async () => {
    const root = rootWithDemo();
    const outcome = await evalNarration({ root, config, demo: 'demo-a', levels: ['hint'], runs: 1, client: new FnClient() });
    expect(outcome.records).toHaveLength(1);
    expect(outcome.records[0].reference).toBe('My own narration.');
    expect(outcome.records[0].overlap).not.toBeNull();
    expect(fs.readFileSync(outcome.reportFile, 'utf8')).toContain('reference: My own narration.');
  });

  it('gives clear errors for an unknown level, a missing fixture and a missing observe run', async () => {
    const root = rootWithFixture('notes-app');
    await expect(
      evalNarration({ root, config, fixture: 'notes-app', levels: ['nope' as any], client: new FnClient() }),
    ).rejects.toThrow(/unknown level "nope"/);
    await expect(evalNarration({ root, config, fixture: 'missing', client: new FnClient() })).rejects.toThrow(
      /fixture not found/,
    );
    await expect(evalNarration({ root, config, demo: 'demo-a', client: new FnClient() })).rejects.toThrow(
      /pdg observe demo-a/,
    );
  });
});
