import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  LlmAnswerError,
  chatJson,
  extractJson,
  stripThinking,
  toJsonSchema,
  type ChatRequest,
  type ChatResponse,
  type LlmClient,
} from '../src/ai/llm';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: (string | ChatResponse)[];
  constructor(answers: (string | ChatResponse)[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    const next = this.answers.shift();
    if (next === undefined) throw new Error('no more scripted answers');
    return typeof next === 'string' ? { content: next } : next;
  }
}

const schema = z.object({ n: z.number() });
const messages = [{ role: 'user' as const, content: 'give n' }];

describe('stripThinking', () => {
  it('removes complete and unterminated think blocks', () => {
    const open = '<' + 'think>';
    const close = '<' + '/think>';
    expect(stripThinking(`${open}a\nb${close}\n{"n":1}`)).toBe('{"n":1}');
    expect(stripThinking(`{"n":1}${open}never finished`)).toBe('{"n":1}');
    expect(stripThinking(`${open}x${close}{"n":2}${open}y${close}`)).toBe('{"n":2}');
    expect(stripThinking('  plain  ')).toBe('plain');
  });
});

describe('extractJson', () => {
  it('reads plain, fenced and embedded JSON and rejects text without JSON', () => {
    expect(extractJson('{"n":1}')).toEqual({ n: 1 });
    expect(extractJson('```json\n{"n":2}\n```')).toEqual({ n: 2 });
    expect(extractJson('Sure! Here it is: {"n":3} Hope that helps.')).toEqual({ n: 3 });
    expect(() => extractJson('no json here')).toThrow(/no JSON object/);
  });
});

describe('toJsonSchema', () => {
  it('describes the object without a $schema key', () => {
    const json = toJsonSchema(z.object({ a: z.string() })) as any;
    expect(json.$schema).toBeUndefined();
    expect(json.type).toBe('object');
    expect(json.properties.a.type).toBe('string');
    expect(json.required).toEqual(['a']);
  });
});

describe('chatJson', () => {
  it('returns a valid answer on the first try and sends the schema', async () => {
    const client = new ScriptedClient(['{"n": 3}']);
    const result = await chatJson(client, { messages, schema });
    expect(result.value).toEqual({ n: 3 });
    expect(result.attempts).toBe(1);
    expect(client.requests[0].jsonSchema?.name).toBe('result');
    expect((client.requests[0].jsonSchema?.schema as any).properties.n.type).toBe('number');
  });

  it('asks again with the error list when the answer is invalid', async () => {
    const client = new ScriptedClient(['{"n":"x"}', '{"n": 4}']);
    const result = await chatJson(client, { messages, schema });
    expect(result.value).toEqual({ n: 4 });
    expect(result.attempts).toBe(2);
    expect(client.requests[0].messages).toHaveLength(1);
    const second = client.requests[1].messages;
    expect(second).toHaveLength(3);
    expect(second[1]).toEqual({ role: 'assistant', content: '{"n":"x"}' });
    expect(String(second[2].content)).toContain('not valid');
    expect(String(second[2].content)).toContain('n:');
  });

  it('handles a think block and a code fence', async () => {
    const client = new ScriptedClient(['<think>hmm\n</think>\n```json\n{"n": 5}\n```']);
    const result = await chatJson(client, { messages, schema });
    expect(result.value).toEqual({ n: 5 });
    expect(result.raw).toContain('<think>');
  });

  it('gives up after the configured retries with an LlmAnswerError', async () => {
    const client = new ScriptedClient(['nope', 'nope', 'nope']);
    const error = await chatJson(client, { messages, schema, retries: 2 }).catch((e) => e);
    expect(error).toBeInstanceOf(LlmAnswerError);
    expect(error.message).toMatch(/after 3 attempts: no JSON object/);
    expect(error.raw).toBe('nope');
    expect(client.requests).toHaveLength(3);
  });

  it('sums the token counts over all attempts', async () => {
    const client = new ScriptedClient([
      { content: 'bad', promptTokens: 10, completionTokens: 2 },
      { content: '{"n":1}', promptTokens: 12, completionTokens: 3 },
    ]);
    const result = await chatJson(client, { messages, schema });
    expect(result.promptTokens).toBe(22);
    expect(result.completionTokens).toBe(5);
  });
});
