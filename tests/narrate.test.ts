import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir, writeJson } from '../src/io';
import { ObserveFileSchema, resolveConfig } from '../src/schemas/index';
import { specHashOf } from '../src/spec-hash';
import { formatNarrate, narrateDemo } from '../src/stages/narrate';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await demo.scene('one', null, { ai: 'Show the shop' });",
  "  await page.getByRole('button', { name: 'Add' }).click();",
  "  await demo.scene('two', 'TODO: later', { caption: 'Cart', ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' } });",
  "  await page.getByRole('button', { name: 'Pay' }).click();",
  "  await demo.scene('three', 'Keep me.', { ai: 'Pay for the order' });",
  "  await page.getByRole('button', { name: 'Done' }).click();",
  "  await demo.scene('four');",
  "  await page.getByRole('button', { name: 'Close' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  private fn: (n: number) => string;
  constructor(fn: (n: number) => string) {
    this.fn = fn;
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: this.fn(this.requests.length), completionTokens: 9 };
  }
}

const good = (n: number): string =>
  JSON.stringify({ narration: `In part ${n} we use the shop and watch it change.` });

function writeObserve(root: string, hash: string): void {
  const dir = buildDir('demo-a', root);
  fs.mkdirSync(path.join(dir, 'observe'), { recursive: true });
  const labels = ['one', 'two', 'three', 'four', 'end'];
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
    specHash: hash,
    demo: 'demo-a',
    viewport: { width: 1280, height: 800 },
    states: [0, 1, 2, 3, 4].map(state),
    scenes: [
      { id: 'one', order: 0, narration: null, caption: null, ai: { hint: 'Show the shop' }, before: 0, after: 1 },
      {
        id: 'two',
        order: 1,
        narration: 'TODO: later',
        caption: 'Cart',
        ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' },
        before: 1,
        after: 2,
      },
      { id: 'three', order: 2, narration: 'Keep me.', caption: null, ai: { hint: 'Pay for the order' }, before: 2, after: 3 },
      { id: 'four', order: 3, narration: null, caption: null, ai: null, before: 3, after: 4 },
    ],
  });
}

function makeRoot(fresh: boolean = true): { root: string; spec: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-narrate-'));
  const dir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  writeObserve(root, fresh ? specHashOf(spec) : 'stale');
  return { root, spec };
}

const config = resolveConfig({});
const specLine = (spec: string, id: string): string =>
  fs.readFileSync(spec, 'utf8').split('\n').find((l) => l.includes(`demo.scene('${id}'`)) as string;

describe('narrateDemo', () => {
  it('fills scenes that have an ai option and no narration and keeps everything else', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, client: new FnClient(good) });
    expect(result.rows.map((r) => [r.id, r.status])).toEqual([
      ['one', 'written'],
      ['two', 'written'],
      ['three', 'skipped'],
      ['four', 'skipped'],
    ]);
    expect(specLine(spec, 'one')).toBe(
      "  await demo.scene('one', 'In part 1 we use the shop and watch it change.', { ai: 'Show the shop' });",
    );
    expect(specLine(spec, 'two')).toBe(
      "  await demo.scene('two', 'In part 2 we use the shop and watch it change.', { caption: 'Cart', ai: { hint: 'Add an item', context: 'The cart shows a confirmation.' } });",
    );
    expect(specLine(spec, 'three')).toContain("'Keep me.'");
    expect(specLine(spec, 'four')).toBe("  await demo.scene('four');");
    expect(result.rows[2].reason).toBe('already has narration');
    expect(result.rows[3].reason).toBe('no ai option');
  });

  it('a dry run writes nothing', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, dryRun: true, client: new FnClient(good) });
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
    expect(result.rows[0].status).toBe('dry-run');
    expect(result.rows[0].samples[0]).toContain('In part 1');
  });

  it('regenerate replaces an existing narration and keeps its options', async () => {
    const { root, spec } = makeRoot();
    await narrateDemo('demo-a', { root, config, regenerate: ['three'], client: new FnClient(good) });
    expect(specLine(spec, 'three')).toBe(
      "  await demo.scene('three', 'In part 3 we use the shop and watch it change.', { ai: 'Pay for the order' });",
    );
  });

  it('a scene that fails the checks stays as it was and is reported', async () => {
    const { root, spec } = makeRoot();
    const cfg = resolveConfig({ ai: { narration: { retries: 0 } } });
    const result = await narrateDemo('demo-a', { root, config: cfg, client: new FnClient(() => 'nope') });
    expect(result.rows.slice(0, 2).map((r) => r.status)).toEqual(['failed', 'failed']);
    expect(result.rows[0].error).toContain('did not give a valid answer');
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });

  it('samples prints alternatives for each scene and never writes', async () => {
    const { root, spec } = makeRoot();
    const result = await narrateDemo('demo-a', { root, config, samples: 3, client: new FnClient(good) });
    expect(result.rows[0].status).toBe('sampled');
    expect(result.rows[0].samples).toHaveLength(3);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
  });

  it('observes only when the observation is stale or missing', async () => {
    const { root, spec } = makeRoot(false);
    let calls = 0;
    const observe = (): void => {
      calls += 1;
      writeObserve(root, specHashOf(spec));
    };
    const first = await narrateDemo('demo-a', { root, config, dryRun: true, client: new FnClient(good), observe });
    const second = await narrateDemo('demo-a', { root, config, dryRun: true, client: new FnClient(good), observe });
    expect([calls, first.observed, second.observed]).toEqual([1, true, false]);
  });

  it('shows each scene the narration that was just written for the one before', async () => {
    const { root } = makeRoot();
    const client = new FnClient(good);
    await narrateDemo('demo-a', { root, config, client });
    const question = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(question.content)).toContain('Previous narration:');
    expect(String(question.content)).toContain('- one: In part 1 we use the shop and watch it change.');
  });

  it('rejects an unknown scene in regenerate', async () => {
    const { root } = makeRoot();
    await expect(
      narrateDemo('demo-a', { root, config, regenerate: ['nope'], client: new FnClient(good) }),
    ).rejects.toThrow(/scene "nope" not found \(scenes: one, two, three, four\)/);
  });

  it('appends every generation to the history file', async () => {
    const { root } = makeRoot();
    await narrateDemo('demo-a', { root, config, client: new FnClient(good) });
    const lines = fs
      .readFileSync(path.join(buildDir('demo-a', root), 'ai-history.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines.map((l) => [l.scene, l.written])).toEqual([['one', true], ['two', true]]);
    expect(lines[0].promptHash).toMatch(/^[0-9a-f]{8}$/);
    expect(lines[0].level).toBe('text');
  });
});

describe('formatNarrate', () => {
  it('prints warnings, one line per scene and a summary', () => {
    const text = formatNarrate({
      warnings: ['ai.title and ai.description are not set'],
      caption: false,
      observed: true,
      rows: [
        { id: 'one', status: 'written', reason: 'x', samples: ['We open it.'], attempts: 1, soft: ['starts like the previous narration'], error: null },
        { id: 'two', status: 'skipped', reason: 'no ai option', samples: [], attempts: 0, soft: [], error: null },
        { id: 'three', status: 'failed', reason: 'x', samples: [], attempts: 0, soft: [], error: 'boom' },
      ],
    });
    expect(text).toContain('warning: ai.title and ai.description are not set');
    expect(text).toContain('(the demo was observed first)');
    expect(text).toContain('one    written   We open it.');
    expect(text).toContain('    soft: starts like the previous narration');
    expect(text).toContain('two    skipped   (no ai option)');
    expect(text).toContain('three  failed    boom');
    expect(text).toContain('1 narration written into the spec; review with git diff.');
  });
});

describe('narrateDemo with an instruction or a caption', () => {
  const userTextOf = (client: FnClient): string =>
    client.requests[0].messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n');

  it('--instruction rewrites only the given scenes and gives the model the instruction and the current narration', async () => {
    const { root, spec } = makeRoot();
    const client = new FnClient(good);
    const result = await narrateDemo('demo-a', { root, config, regenerate: ['three'], instruction: 'Mention the receipt.', client });
    expect(result.rows.map((r) => [r.id, r.status])).toEqual([
      ['one', 'skipped'],
      ['two', 'skipped'],
      ['three', 'written'],
      ['four', 'skipped'],
    ]);
    expect(result.rows[0].reason).toBe('not in --regenerate');
    expect(client.requests).toHaveLength(1);
    expect(userTextOf(client)).toContain('Extra instructions: The current narration is: "Keep me.". Mention the receipt.');
    expect(specLine(spec, 'three')).toBe(
      "  await demo.scene('three', 'In part 1 we use the shop and watch it change.', { ai: 'Pay for the order' });",
    );
  });

  it('--caption writes the caption and leaves the narration as it is', async () => {
    const { root, spec } = makeRoot();
    const client = new FnClient(good);
    const result = await narrateDemo('demo-a', { root, config, regenerate: ['three'], caption: true, client });
    expect(result.caption).toBe(true);
    expect(result.rows[2]).toMatchObject({ status: 'written', reason: 'caption' });
    expect(userTextOf(client)).toContain('Write the on-screen caption for this scene, not the spoken narration. The spoken narration is: "Keep me.".');
    expect(userTextOf(client)).toContain('at most 12 words');
    expect(specLine(spec, 'three')).toBe(
      "  await demo.scene('three', 'Keep me.', { caption: 'In part 1 we use the shop and watch it change.', ai: 'Pay for the order' });",
    );
    expect(formatNarrate(result)).toContain('1 caption written into the spec');
  });

  it('--instruction and --caption need --regenerate, and --instruction needs a level above steps', async () => {
    const { root } = makeRoot();
    const client = new FnClient(good);
    await expect(narrateDemo('demo-a', { root, config, caption: true, client })).rejects.toThrow(
      '--instruction and --caption need --regenerate <ids>',
    );
    await expect(
      narrateDemo('demo-a', { root, config, regenerate: ['one'], instruction: 'Shorter.', level: 'steps', client }),
    ).rejects.toThrow('--instruction is not used at level steps');
    expect(client.requests).toHaveLength(0);
  });
});
