import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { OutlineItem } from '../src/ast/outline';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { generateProposal } from '../src/ai/propose';
import { buildDir } from '../src/io';
import { resolveConfig } from '../src/schemas/index';
import { formatPropose, proposeDemo } from '../src/stages/propose';

function item(index: number, summary: string, markerId: string | null = null): OutlineItem {
  return {
    index,
    line: index + 4,
    kind: markerId !== null ? 'marker' : 'statement',
    markerId,
    text: summary,
    summary: markerId !== null ? `marker "${markerId}"` : summary,
    hash: `h${index}`,
    anchor: `1:h${index}`,
  };
}

const PLAIN: OutlineItem[] = [
  item(0, 'open "http://x/"'),
  item(1, 'click button "A"'),
  item(2, 'click button "B"'),
  item(3, 'click button "C"'),
  item(4, 'click button "D"'),
  item(5, 'click button "E"'),
  item(6, 'click button "F"'),
  item(7, 'await demo.end();'),
];

const WITH_MARKER: OutlineItem[] = [
  item(0, 'open "http://x/"'),
  item(1, 'click button "A"'),
  item(2, 'click button "B"'),
  item(3, '', 'dates'),
  item(4, 'click button "C"'),
  item(5, 'click button "D"'),
  item(6, 'await demo.end();'),
];

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 10 };
  }
}

describe('empty proposals', () => {
  it('a spec that already has scenes may end with no new scenes, without asking again', async () => {
    const client = new ScriptedClient([{ scenes: [{ start: 3, id: 'x', hint: 'X.' }] }]);
    const proposal = await generateProposal(client, resolveConfig({}), WITH_MARKER);
    expect(proposal.scenes).toEqual([]);
    expect(proposal.attempts).toBe(1);
    expect(proposal.notes.join(' ')).toContain('a scene already starts at step 3');
  });

  it('without scenes in the spec an unusable answer is sent back with the valid range', async () => {
    const client = new ScriptedClient([
      { scenes: [{ start: 99, id: 'nope', hint: 'Nothing.' }] },
      { scenes: [{ start: 1, id: 'pick', hint: 'Pick.' }] },
    ]);
    const proposal = await generateProposal(client, resolveConfig({}), PLAIN);
    expect(proposal.attempts).toBe(2);
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('you proposed the starts 99');
    expect(String(last.content)).toContain('from 1 to 6');
  });

  it('the stage writes nothing and says so when no new scene is proposed', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-propose-empty-'));
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'demo-a.spec.ts'),
      [
        "import { test, expect } from '../../src/demo-fixture';",
        '',
        "test('t', async ({ page, demo }) => {",
        "  await page.goto('http://localhost/app');",
        "  await demo.scene('dates', null, { ai: 'Choose the dates.' });",
        "  await page.getByRole('button', { name: 'Apply' }).click();",
        "  await page.getByRole('button', { name: 'Clear' }).click();",
        '  await demo.end();',
        '});',
        '',
      ].join('\n'),
    );
    const client = new ScriptedClient([{ scenes: [{ start: 1, id: 'again', hint: 'Again.' }] }]);
    const result = await proposeDemo('demo-a', { root, config: resolveConfig({}), client, apply: true });
    expect(result.scenes).toEqual([]);
    expect(result.file).toBeNull();
    expect(fs.existsSync(path.join(buildDir('demo-a', root), 'proposal.json'))).toBe(false);
    expect(formatPropose(result)).toContain('no new scenes were proposed; nothing was written');
  });
});
