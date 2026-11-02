import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { formatLlmCheck, llmCheck } from '../src/stages/llm-check';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: ChatResponse[];
  constructor(answers: ChatResponse[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return this.answers.shift() as ChatResponse;
  }
}

const config = resolveConfig({});

describe('llmCheck', () => {
  it('reports the answer, the attempts and the token speed', async () => {
    const client = new ScriptedClient([
      { content: '{"reply":"Hello there!","words":2}', promptTokens: 40, completionTokens: 12 },
    ]);
    const result = await llmCheck({ config, client });
    expect(result).toMatchObject({
      role: 'narration',
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      promptTokens: 40,
      completionTokens: 12,
      sawThinking: false,
      jsonModeUsed: 'json_schema',
    });
    expect(result.tokensPerSecond).toBeGreaterThan(0);
  });

  it('notices a thinking model and checks the implementer role with its own settings', async () => {
    const cfg = resolveConfig({ ai: { implementer: { model: 'big-model' } } });
    const client = new ScriptedClient([
      { content: '<think>hm\n</think>{"reply":"Hi.","words":1}', promptTokens: 5, completionTokens: 30 },
    ]);
    const result = await llmCheck({ config: cfg, client, role: 'implementer' });
    expect(result.role).toBe('implementer');
    expect(result.model).toBe('big-model');
    expect(result.sawThinking).toBe(true);
  });
});

describe('formatLlmCheck', () => {
  it('prints one line per fact and advice when the model thinks', () => {
    const base = {
      role: 'narration' as const,
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      jsonModeConfigured: 'json_schema' as const,
      jsonModeUsed: 'json_object' as const,
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      latencyMs: 1850,
      promptTokens: 61,
      completionTokens: 24,
      tokensPerSecond: 13,
      sawThinking: false,
    };
    const text = formatLlmCheck(base);
    expect(text).toContain('llm check (narration)');
    expect(text).toContain('json_schema (configured) -> json_object (used)');
    expect(text).toContain('prompt 61, completion 24 (13 tokens/s)');
    expect(text).toContain('thinking:    not seen');
    expect(formatLlmCheck({ ...base, sawThinking: true })).toContain('enable_thinking: false');
  });
});
