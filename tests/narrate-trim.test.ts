import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { specHashOf } from '../src/spec-hash';
import { narrateDemo } from '../src/stages/narrate';

const A = 'We open the date picker and choose a custom range for September.';
const B =
  'This lets us compare how the metrics changed against the previous period, spot SEO trends early, and decide which pages deserve new content or a quick refresh before the next reporting cycle.';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', null, { ai: 'Show the dates' });",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class LongClient implements LlmClient {
  calls = 0;
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    this.calls++;
    return { content: JSON.stringify({ narration: `${A} ${B}` }), completionTokens: 60 };
  }
}

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-trim-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  const spec = path.join(specDir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'observe', '00-one.txt'), 'Report\nAdd');
  fs.writeFileSync(path.join(dir, 'observe', '01-end.txt'), 'Report\nAdded');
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
    specHash: specHashOf(spec),
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [state(0, 'one', '00-one'), state(1, 'end', '01-end')],
    scenes: [{ id: 'one', order: 0, narration: null, caption: null, ai: { hint: 'Show the dates' }, before: 0, after: 1 }],
  });
  return root;
}

describe('narrate with an over-long answer', () => {
  it('cuts it after the last whole sentence that fits, asks only once and says so', async () => {
    const client = new LongClient();
    const result = await narrateDemo('demo-a', { root: makeRoot(), config: resolveConfig({}), dryRun: true, client });
    expect(`${A} ${B}`.length).toBeGreaterThan(220);
    expect(client.calls).toBe(1);
    expect(result.rows[0].status).toBe('dry-run');
    expect(result.rows[0].samples).toEqual([A]);
    expect(result.rows[0].soft.join(' ')).toContain('cut after the last whole sentence that fits 220');
  });
});
