import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { buildDir } from '../src/io';
import { resolveConfig } from '../src/schemas/index';
import { formatPropose, proposeDemo } from '../src/stages/propose';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  "  await page.goto('http://localhost/app');",
  "  await page.getByRole('button', { name: 'Last 30 Days' }).click();",
  "  await page.getByRole('button', { name: 'Apply' }).click();",
  "  await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
  "  await page.getByRole('textbox', { name: 'Search Pages...' }).press('Enter');",
  "  await page.getByRole('button', { name: 'Queries Filters' }).click();",
  "  await page.getByRole('button', { name: 'Clear' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

const ANSWER = {
  scenes: [
    { start: 1, id: 'Pick dates', hint: 'Choose the date range.' },
    { start: 3, id: 'filter-pages', hint: 'Search the pages.' },
    { start: 5, id: 'queries', hint: 'Open the query filters.' },
  ],
};

class FixedClient implements LlmClient {
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    return { content: JSON.stringify(ANSWER), completionTokens: 20 };
  }
}

function makeRoot(): { root: string; spec: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-propose-'));
  const dir = path.join(root, 'demos', 'demo-a');
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, 'demo-a.spec.ts');
  fs.writeFileSync(spec, SPEC);
  return { root, spec };
}

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data' } });
const proposalFile = (root: string): string => path.join(buildDir('demo-a', root), 'proposal.json');

describe('pdg propose', () => {
  it('writes a proposal file that pdg apply can read and leaves the spec alone', async () => {
    const { root, spec } = makeRoot();
    const result = await proposeDemo('demo-a', { root, config, client: new FixedClient() });
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
    const file = JSON.parse(fs.readFileSync(proposalFile(root), 'utf8'));
    expect(file.basedOn).toMatch(/^[0-9a-f]{12}$/);
    expect(file.edits).toEqual([
      { insertBefore: 1, id: 'pick-dates', ai: 'Choose the date range.' },
      { insertBefore: 3, id: 'filter-pages', ai: 'Search the pages.' },
      { insertBefore: 5, id: 'queries', ai: 'Open the query filters.' },
    ]);
    expect(result.notes).toContain('scene id "Pick dates" written as "pick-dates"');
    expect(formatPropose(result)).toContain('[3] filter-pages  Search the pages.');
    expect(formatPropose(result)).toContain('pdg apply demo-a');
    const history = fs.readFileSync(path.join(buildDir('demo-a', root), 'ai-history.jsonl'), 'utf8');
    expect(JSON.parse(history.trim().split('\n')[0]).kind).toBe('propose');
  });

  it('--apply inserts the markers and changes nothing else', async () => {
    const { root, spec } = makeRoot();
    const result = await proposeDemo('demo-a', { root, config, client: new FixedClient(), apply: true });
    expect(result.applied).toBe(3);
    const text = fs.readFileSync(spec, 'utf8');
    expect(text).toContain("  await demo.scene('pick-dates', null, { ai: 'Choose the date range.' });");
    expect(
      text
        .split('\n')
        .filter((line) => !line.includes('demo.scene('))
        .join('\n'),
    ).toBe(SPEC);
    expect(formatPropose(result)).toContain('3 markers inserted into the spec; next: pdg narrate demo-a');
  });

  it('--dry-run writes nothing, and --apply together with --dry-run is an error', async () => {
    const { root, spec } = makeRoot();
    const result = await proposeDemo('demo-a', { root, config, client: new FixedClient(), dryRun: true });
    expect(result.file).toBeNull();
    expect(fs.existsSync(proposalFile(root))).toBe(false);
    expect(fs.readFileSync(spec, 'utf8')).toBe(SPEC);
    expect(formatPropose(result)).toContain('(dry run: nothing was written)');
    await expect(
      proposeDemo('demo-a', { root, config, client: new FixedClient(), apply: true, dryRun: true }),
    ).rejects.toThrow(/--apply/);
  });
});
