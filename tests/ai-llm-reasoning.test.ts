import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import {
  OpenAiChatClient,
  chatJson,
  splitThinking,
  type ChatRequest,
  type ChatResponse,
  type LlmClient,
} from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

const OPEN = '<' + 'think>';
const CLOSE = '<' + '/think>';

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

async function startServer(message: Record<string, unknown>): Promise<string> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }], usage: {} }));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

const schema = z.object({ n: z.number() });
const messages = [{ role: 'user' as const, content: 'give n' }];

describe('splitThinking', () => {
  it('separates the answer from every think block, also an unterminated last one', () => {
    expect(splitThinking(`${OPEN}first${CLOSE}{"n":1}${OPEN}second${CLOSE}`)).toEqual({
      answer: '{"n":1}',
      thinking: 'first\n\nsecond',
    });
    expect(splitThinking(`{"n":1}${OPEN}never finished`)).toEqual({ answer: '{"n":1}', thinking: 'never finished' });
    expect(splitThinking('  plain  ')).toEqual({ answer: 'plain', thinking: '' });
  });
});

describe('reasoning text', () => {
  it('the client returns the text of reasoning_content and of reasoning', async () => {
    for (const field of ['reasoning_content', 'reasoning']) {
      const baseURL = await startServer({ content: '{"n":1}', [field]: 'because of the goal' });
      const settings = resolveConfig({ ai: { narration: { baseURL } } }).ai.narration;
      const answer = await new OpenAiChatClient(settings, 1).chat({ messages });
      expect(answer.reasoning).toBe('because of the goal');
      expect(answer.reasoningChars).toBe(19);
    }
  });

  it('chatJson returns the reasoning, labelled by attempt when there was more than one', async () => {
    const single = await chatJson(new ScriptedClient([{ content: '{"n":1}', reasoning: 'only' }]), { messages, schema });
    expect(single.reasoning).toBe('only');
    const twice = await chatJson(
      new ScriptedClient([{ content: `${OPEN}first${CLOSE}nope` }, { content: '{"n":1}', reasoning: 'second' }]),
      { messages, schema },
    );
    expect(twice.attempts).toBe(2);
    expect(twice.reasoning).toBe('--- attempt 1 ---\nfirst\n\n--- attempt 2 ---\nsecond');
    const none = await chatJson(new ScriptedClient([{ content: '{"n":1}' }]), { messages, schema });
    expect(none.reasoning).toBe('');
  });

  it('a failure shows the end of the last reasoning', async () => {
    const stuck: ChatResponse = {
      content: '',
      finishReason: 'length',
      reasoningChars: 44,
      reasoning: 'I should write about the date range and then',
    };
    const error = await chatJson(new ScriptedClient([stuck, stuck, stuck]), {
      messages,
      schema,
      settingsPath: 'ai.narration',
    }).catch((e) => e);
    expect(error.message).toContain('the last reasoning ends with "I should write about the date range and then"');
    expect(error.message).toContain('in ai.narration');
    expect(error.reasoning).toContain('--- attempt 3 ---');
  });
});
