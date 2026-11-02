import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { OpenAiChatClient } from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

interface Seen {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}
type Handler = (count: number, body: any, res: http.ServerResponse) => void;

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function startServer(handler: Handler): Promise<{ baseURL: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      seen.push({ url: req.url ?? '', headers: req.headers, body });
      handler(seen.length, body, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { baseURL: `http://127.0.0.1:${port}/v1`, seen };
}

function ok(res: http.ServerResponse, content: unknown = '{"a":1}'): void {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }),
  );
}

function fail(res: http.ServerResponse, status: number): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end('{"error":"nope"}');
}

const settings = (baseURL: string, over: Record<string, unknown> = {}) =>
  resolveConfig({ ai: { narration: { baseURL, ...over } } }).ai.narration;

const request = {
  messages: [{ role: 'user' as const, content: 'hi' }],
  jsonSchema: { name: 'result', schema: { type: 'object' } },
};

describe('OpenAiChatClient', () => {
  it('posts the expected body and headers and parses the answer', async () => {
    const { baseURL, seen } = await startServer((_n, _b, res) => ok(res));
    const client = new OpenAiChatClient(
      settings(baseURL + '/', {
        model: 'm',
        temperature: 0.1,
        maxTokens: 50,
        apiKey: 'k',
        extra: { chat_template_kwargs: { enable_thinking: false } },
      }),
      1,
    );
    const answer = await client.chat(request);
    expect(answer).toEqual({ content: '{"a":1}', promptTokens: 10, completionTokens: 5, finishReason: 'stop' });
    expect(seen[0].url).toBe('/v1/chat/completions');
    expect(seen[0].headers.authorization).toBe('Bearer k');
    expect(seen[0].body).toEqual({
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.1,
      max_tokens: 50,
      stream: false,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'result', strict: true, schema: { type: 'object' } },
      },
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it('retries a 5xx response and then succeeds', async () => {
    const { baseURL, seen } = await startServer((n, _b, res) => (n === 1 ? fail(res, 503) : ok(res)));
    await new OpenAiChatClient(settings(baseURL), 1).chat(request);
    expect(seen).toHaveLength(2);
  });

  it('falls back from json_schema to json_object to none on HTTP 400 and remembers it', async () => {
    const { baseURL, seen } = await startServer((_n, body, res) =>
      body.response_format !== undefined ? fail(res, 400) : ok(res),
    );
    const client = new OpenAiChatClient(settings(baseURL), 1);
    await client.chat(request);
    expect(seen.map((s) => s.body.response_format?.type)).toEqual(['json_schema', 'json_object', undefined]);
    expect(client.currentMode()).toBe('none');
    await client.chat(request);
    expect(seen).toHaveLength(4);
    expect(seen[3].body.response_format).toBeUndefined();
  });

  it('does not fall back when no schema was requested', async () => {
    const { baseURL, seen } = await startServer((_n, _b, res) => fail(res, 400));
    const client = new OpenAiChatClient(settings(baseURL), 1);
    await expect(client.chat({ messages: request.messages })).rejects.toThrow(/HTTP 400/);
    expect(seen).toHaveLength(1);
  });

  it('joins content that arrives as a list of text parts', async () => {
    const { baseURL } = await startServer((_n, _b, res) =>
      ok(res, [
        { type: 'text', text: '{"a":' },
        { type: 'text', text: '1}' },
      ]),
    );
    const answer = await new OpenAiChatClient(settings(baseURL), 1).chat(request);
    expect(answer.content).toBe('{"a":1}');
  });

  it('reports an unreachable server clearly', async () => {
    const client = new OpenAiChatClient(settings('http://127.0.0.1:1/v1'), 1);
    await expect(client.chat(request)).rejects.toThrow(/failed/);
  });
});
