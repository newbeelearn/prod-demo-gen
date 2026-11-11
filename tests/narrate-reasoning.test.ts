import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { specHashOf } from '../src/spec-hash';
import { formatNarrate, narrateDemo, thinkingSettings } from '../src/stages/narrate';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', null, { ai: 'Show the shop' });",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class ReasoningClient implements LlmClient {
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    return {
      content: JSON.stringify({ narration: 'We open the shop and look around.' }),
      reasoning: 'The goal is to show the shop, so I describe the shop.',
      completionTokens: 9,
    };
  }
}

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-reason-'));
  const specDir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(specDir, { recursive: true });
  const spec = path.join(specDir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'observe', '00-one.txt'), 'Shop\nAdd');
  fs.writeFileSync(path.join(dir, 'observe', '01-end.txt'), 'Shop\nAdded');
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
    scenes: [{ id: 'one', order: 0, narration: null, caption: null, ai: { hint: 'Show the shop' }, before: 0, after: 1 }],
  });
  return root;
}

const config = resolveConfig({});

describe('reasoning in narrate', () => {
  it('the rows carry the reasoning of every sample', async () => {
    const result = await narrateDemo('demo-a', { root: makeRoot(), config, samples: 2, client: new ReasoningClient() });
    expect(result.rows[0].reasoning).toEqual([
      'The goal is to show the shop, so I describe the shop.',
      'The goal is to show the shop, so I describe the shop.',
    ]);
  });

  it('prints the reasoning only when asked', async () => {
    const result = await narrateDemo('demo-a', { root: makeRoot(), config, dryRun: true, client: new ReasoningClient() });
    expect(formatNarrate(result)).not.toContain('thinking');
    expect(formatNarrate(result, { showReasoning: true })).toContain(
      '    thinking: The goal is to show the shop, so I describe the shop.',
    );
  });

  it('the history file keeps the reasoning', async () => {
    const root = makeRoot();
    await narrateDemo('demo-a', { root, config, dryRun: true, client: new ReasoningClient() });
    const line = JSON.parse(
      fs.readFileSync(path.join(buildDir('demo-a', root), 'ai-history.jsonl'), 'utf8').trim().split('\n')[0],
    );
    expect(line.reasoning).toBe('The goal is to show the shop, so I describe the shop.');
    expect(line.thinking).toBe(false);
  });
});

describe('thinkingSettings', () => {
  it('turns thinking on with a bigger answer limit and a longer timeout and keeps the other extra fields', () => {
    const base = resolveConfig({
      ai: { narration: { maxTokens: 1024, extra: { top_k: 20, chat_template_kwargs: { enable_thinking: false, other: 1 } } } },
    }).ai.narration;
    const settings = thinkingSettings(base, 8192);
    expect(settings.maxTokens).toBe(8192);
    expect(settings.timeoutMs).toBe(600000);
    expect(settings.extra).toEqual({ top_k: 20, chat_template_kwargs: { enable_thinking: true, other: 1 } });
    expect(base.extra).toEqual({ top_k: 20, chat_template_kwargs: { enable_thinking: false, other: 1 } });
  });
});
