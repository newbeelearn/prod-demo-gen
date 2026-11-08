import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { specHashOf } from '../src/spec-hash';
import { narrateDemo } from '../src/stages/narrate';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', 'search pages');",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  "  await demo.scene('two', 'top queries', { ai: 'Show the most clicked queries' });",
  "  await page.getByRole('button', { name: 'Pay' }).click();",
  "  await demo.scene('three', 'TODO: later');",
  "  await page.getByRole('button', { name: 'Done' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return {
      content: JSON.stringify({ narration: `In part ${this.requests.length} we use the shop and watch it change.` }),
      completionTokens: 9,
    };
  }
}

function makeRoot(): { root: string; spec: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-rewrite-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  const spec = path.join(specDir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);

  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  const labels = ['one', 'two', 'three', 'end'];
  labels.forEach((label, i) => fs.writeFileSync(path.join(dir, 'observe', `0${i}-${label}.txt`), `Shop\nstate ${i}`));
  const state = (index: number) => ({
    index,
    label: labels[index],
    url: 'http://x/',
    title: 'T',
    screenshot: null,
    text: `observe/0${index}-${labels[index]}.txt`,
    aria: null,
    textChars: 5,
    error: null,
  });
  writeJson(path.join(dir, 'observe.json'), ObserveFileSchema, {
    version: 1,
    specHash: specHashOf(spec),
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [0, 1, 2, 3].map(state),
    scenes: [
      { id: 'one', order: 0, narration: 'search pages', caption: null, ai: null, before: 0, after: 1 },
      { id: 'two', order: 1, narration: 'top queries', caption: null, ai: { hint: 'Show the most clicked queries' }, before: 1, after: 2 },
      { id: 'three', order: 2, narration: 'TODO: later', caption: null, ai: null, before: 2, after: 3 },
    ],
  });
  return { root, spec };
}

const config = resolveConfig({});
const lastMessage = (req: ChatRequest): string => String(req.messages[req.messages.length - 1].content);

describe('narrate --rewrite', () => {
  it('without rewrite nothing is touched', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, client: new FnClient() });
    expect(result.rows.map((r) => r.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });

  it('uses the existing narration as the hint, keeps an ai hint, and leaves a TODO scene without ai alone', async () => {
    const { root, spec } = makeRoot();
    const client = new FnClient();
    const result = await narrateDemo('demo-a', { root, config, rewrite: true, client });
    expect(result.rows.map((r) => [r.id, r.status, r.reason])).toEqual([
      ['one', 'written', 'rewrite'],
      ['two', 'written', 'rewrite'],
      ['three', 'skipped', 'no ai option'],
    ]);
    expect(lastMessage(client.requests[0])).toContain('Goal: search pages');
    expect(lastMessage(client.requests[1])).toContain('Goal: Show the most clicked queries');
    const lines = fs.readFileSync(spec, 'utf8').split('\n');
    expect(lines.find((l) => l.includes("scene('one'"))).toBe(
      "  await demo.scene('one', 'In part 1 we use the shop and watch it change.');",
    );
    expect(lines.find((l) => l.includes("scene('two'"))).toBe(
      "  await demo.scene('two', 'In part 2 we use the shop and watch it change.', { ai: 'Show the most clicked queries' });",
    );
    expect(lines.find((l) => l.includes("scene('three'"))).toBe("  await demo.scene('three', 'TODO: later');");
  });

  it('a rewrite dry run writes nothing', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, rewrite: true, dryRun: true, client: new FnClient() });
    expect(result.rows.slice(0, 2).map((r) => r.status)).toEqual(['dry-run', 'dry-run']);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });
});
