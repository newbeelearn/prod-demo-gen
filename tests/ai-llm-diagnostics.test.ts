import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import {
  LlmAnswerError,
  OpenAiChatClient,
  chatJson,
  type ChatRequest,
  type ChatResponse,
  type LlmClient,
} from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  private answers: ChatResponse[];
  constructor(answers: ChatResponse[]) {
    this.answers = [...answers];
  }
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    return this.answers.shift() as ChatResponse;
  }
}

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function startServer(message: Record<string, unknown>, finishReason: string): Promise<string> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: finishReason }], usage: {} }));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

const messages = [{ role: 'user' as const, content: 'give n' }];
const schema = z.object({ n: z.number() });

describe('reasoning outside the answer', () => {
  it('the client reports the size of reasoning_content and the finish reason', async () => {
    const baseURL = await startServer({ content: '', reasoning_content: 'thinking...' }, 'length');
    const settings = resolveConfig({ ai: { narration: { baseURL } } }).ai.narration;
    const answer = await new OpenAiChatClient(settings, 1).chat({ messages });
    expect(answer.content).toBe('');
    expect(answer.reasoningChars).toBe(11);
    expect(answer.finishReason).toBe('length');
  });

  it('a failure with an empty answer explains what probably happened', async () => {
    const empty: ChatResponse = { content: '', finishReason: 'length', reasoningChars: 300 };
    const client = new ScriptedClient([empty, empty, empty]);
    const error = await chatJson(client, { messages, schema, retries: 2 }).catch((e) => e);
    expect(error).toBeInstanceOf(LlmAnswerError);
    expect(error.message).toContain('finish_reason=length');
    expect(error.message).toContain('the answer was empty');
    expect(error.message).toContain('900 chars of reasoning outside the answer');
    expect(error.message).toContain('enable_thinking');
  });

  it('a failure with a wrong answer shows its start and gives no thinking hint', async () => {
    const wrong: ChatResponse = { content: 'nope', finishReason: 'stop' };
    const client = new ScriptedClient([wrong, wrong, wrong]);
    const error = await chatJson(client, { messages, schema, retries: 2 }).catch((e) => e);
    expect(error.message).toContain('answer starts with "nope"');
    expect(error.message).toContain('finish_reason=stop');
    expect(error.message).not.toContain('Hint');
  });

  it('a success carries the reasoning size', async () => {
    const client = new ScriptedClient([{ content: '{"n":1}', reasoningChars: 50 }]);
    const result = await chatJson(client, { messages, schema });
    expect(result.reasoningChars).toBe(50);
  });
});
