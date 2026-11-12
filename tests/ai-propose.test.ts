import { describe, it, expect } from 'vitest';
import type { OutlineItem } from '../src/ast/outline';
import { generateProposal, normalizeScenes, proposeVars } from '../src/ai/propose';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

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
  item(3, 'fill field "C" with "tool"'),
  item(4, 'press Enter in field "C"'),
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

const limits = { maxScenes: 12, minStatements: 2 };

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

describe('normalizeScenes', () => {
  it('keeps good proposals, writes ids in kebab-case and tidies the hint', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'Pick Dates!', hint: ' Choose  the range. ' },
        { start: 4, id: 'search', hint: 'Search.' },
      ],
      PLAIN,
      limits,
    );
    expect(result.scenes).toEqual([
      { insertBefore: 1, id: 'pick-dates', hint: 'Choose the range.' },
      { insertBefore: 4, id: 'search', hint: 'Search.' },
    ]);
    expect(result.notes).toContain('scene id "Pick Dates!" written as "pick-dates"');
  });

  it('moves the first scene to the first step and drops steps that do not exist (also the closing end)', () => {
    const result = normalizeScenes(
      [
        { start: 0, id: 'a', hint: 'A.' },
        { start: 7, id: 'b', hint: 'B.' },
        { start: 99, id: 'c', hint: 'C.' },
        { start: 4, id: 'd', hint: 'D.' },
      ],
      PLAIN,
      limits,
    );
    expect(result.scenes.map((s) => [s.insertBefore, s.id])).toEqual([
      [1, 'a'],
      [4, 'd'],
    ]);
    expect(result.notes.join(' ')).toContain('2 proposed scene(s) dropped');
    expect(result.notes.join(' ')).toContain('moved from step 0 to step 1');
  });

  it('drops scenes that are too close or start at the same step', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: 'A.' },
        { start: 2, id: 'b', hint: 'B.' },
        { start: 2, id: 'c', hint: 'C.' },
        { start: 5, id: 'd', hint: 'D.' },
      ],
      PLAIN,
      limits,
    );
    expect(result.scenes.map((s) => s.id)).toEqual(['a', 'd']);
    expect(result.notes).toHaveLength(2);
  });

  it('respects existing markers: no scene at a marker, ids stay unique', () => {
    const result = normalizeScenes(
      [
        { start: 3, id: 'x', hint: 'X.' },
        { start: 1, id: 'dates', hint: 'Dates.' },
      ],
      WITH_MARKER,
      limits,
    );
    expect(result.scenes).toEqual([{ insertBefore: 1, id: 'dates-2', hint: 'Dates.' }]);
    expect(result.notes).toContain('scene "x" dropped: a scene already starts at step 3');
  });

  it('cuts at maxScenes and fills an empty hint from the first step', () => {
    const result = normalizeScenes(
      [
        { start: 1, id: 'a', hint: '' },
        { start: 4, id: 'b', hint: 'B.' },
      ],
      PLAIN,
      { maxScenes: 1, minStatements: 2 },
    );
    expect(result.scenes).toEqual([{ insertBefore: 1, id: 'a', hint: 'click button "A"' }]);
    expect(result.notes.join(' ')).toContain('1 scene(s) dropped: more than 1 scenes');
  });
});

describe('generateProposal', () => {
  it('builds the prompts from the settings and asks again when nothing usable is left', async () => {
    const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data' } });
    const client = new ScriptedClient([
      { scenes: [{ start: 99, id: 'nope', hint: 'Nothing.' }] },
      { scenes: [{ start: 1, id: 'pick-dates', hint: 'Choose the range.' }] },
    ]);
    const proposal = await generateProposal(client, config, PLAIN);
    expect(proposal.attempts).toBe(2);
    expect(proposal.scenes).toEqual([{ insertBefore: 1, id: 'pick-dates', hint: 'Choose the range.' }]);

    const first = client.requests[0].messages;
    expect(String(first[0].content)).toContain('You split a recorded product demo into scenes');
    expect(String(first[1].content)).toContain('Product: GSC');
    expect(String(first[1].content)).toContain('[1] click button "A"');
    expect(String(first[1].content)).not.toContain('demo.end');
    expect(String(first[1].content)).toContain('The first scene starts at step 1.');
    const last = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(last.content)).toContain('no usable scene');
  });

  it('shows existing markers and puts the limits into the placeholders', () => {
    const vars = proposeVars(resolveConfig({ ai: { propose: { maxScenes: 5, minStatements: 3 } } }), WITH_MARKER);
    expect(vars.existing).toBe('Scenes that already exist (do not repeat them): "dates" (step 3)');
    expect(vars.outline).toContain('[3] (scene "dates" starts here)');
    expect(vars.startNote).toBe('');
    expect([vars.maxScenes, vars.minStatements]).toEqual(['5', '3']);
  });
});
