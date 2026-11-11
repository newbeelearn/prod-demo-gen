import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { generateNarration, observeFacts } from '../src/ai/narration';
import type { FactsResult } from '../src/ai/brief';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: string[];
  constructor(answers: string[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: this.answers.shift() as string, promptTokens: 10, completionTokens: 5 };
  }
}

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: 'GSC Insight',
  description: undefined,
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Apply"'],
  ai: { hint: 'Apply the date range' },
  textAfter: null,
  change: null,
  facts: null,
  images: { before: '/x/before.jpg', after: '/x/after.jpg' },
  previous: [],
};

const GOOD = 'We apply the date range and the report updates with the new period.';
const answer = (narration: string): string => JSON.stringify({ narration });

describe('generateNarration', () => {
  it('returns the narration, the attempts and no soft problems for a good answer', async () => {
    const client = new ScriptedClient([answer(GOOD)]);
    const result = await generateNarration(client, brief, 'hint');
    expect(result).toMatchObject({ narration: GOOD, attempts: 1, soft: [], promptTokens: 10, completionTokens: 5 });
  });

  it('sends a JSON schema with the length limits', async () => {
    const client = new ScriptedClient([answer(GOOD)]);
    await generateNarration(client, brief, 'hint');
    const request = client.requests[0];
    expect(request.jsonSchema?.name).toBe('narration');
    expect((request.jsonSchema?.schema as any).properties.narration).toMatchObject({
      type: 'string',
      minLength: 30,
      maxLength: 440,
    });
  });

  it('asks again with the list of problems when a hard rule is violated', async () => {
    const client = new ScriptedClient([answer('Too short.'), answer(GOOD)]);
    const result = await generateNarration(client, brief, 'hint');
    expect(result.attempts).toBe(2);
    const repair = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(repair.content)).toContain('too short');
  });

  it('reports soft problems without asking again', async () => {
    const client = new ScriptedClient([answer('Everything here is calm and tidy, with plenty to read.')]);
    const result = await generateNarration(client, brief, 'hint');
    expect(result.attempts).toBe(1);
    expect(result.soft).toContain('does not refer to anything from this scene');
  });

  it('attaches the screenshots at level images', async () => {
    const client = new ScriptedClient([answer(GOOD)]);
    await generateNarration(client, brief, 'images', { loadImage: (p) => `data:${p}` });
    const messages = client.requests[0].messages;
    const last = messages[messages.length - 1].content as { type: string }[];
    expect(last.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
  });
});

describe('observeFacts', () => {
  const facts = '{"facts":["A range button","A closed picker"],"change":"The range changed."}';

  it('sends both images and the goal and returns the facts', async () => {
    const client = new ScriptedClient([facts]);
    const result = await observeFacts(client, brief, { loadImage: (p) => `data:${p}` });
    expect(result).toEqual({ facts: ['A range button', 'A closed picker'], change: 'The range changed.' });
    const user = client.requests[0].messages[1].content as { type: string; text?: string }[];
    expect(user.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
    expect(user[2].text).toContain('The goal of the scene is: Apply the date range.');
  });

  it('uses the cache for the same images and goal', async () => {
    const store = new Map<string, FactsResult>();
    const cache = { get: (k: string) => store.get(k), set: (k: string, v: FactsResult) => void store.set(k, v) };
    const client = new ScriptedClient([facts]);
    const first = await observeFacts(client, brief, { loadImage: (p) => `data:${p}`, cache });
    const second = await observeFacts(client, brief, { loadImage: (p) => `data:${p}`, cache });
    expect(second).toEqual(first);
    expect(client.requests).toHaveLength(1);
  });
});
