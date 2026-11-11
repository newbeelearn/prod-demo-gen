import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { OpenAiChatClient, describeNetworkError } from '../src/ai/llm';
import { resolveConfig } from '../src/schemas/index';

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function slowServer(delayMs: number): Promise<{ baseURL: string; hits: () => number }> {
  let hits = 0;
  const server = http.createServer((_req, res) => {
    hits++;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '{"n":1}' }, finish_reason: 'stop' }], usage: {} }));
    }, delayMs);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, hits: () => hits };
}

const messages = [{ role: 'user' as const, content: 'hi' }];

function clientFor(baseURL: string, timeoutMs: number): OpenAiChatClient {
  const settings = resolveConfig({ ai: { narration: { baseURL } } }).ai.narration;
  return new OpenAiChatClient({ ...settings, timeoutMs }, 1);
}

describe('request timeouts', () => {
  it('a timeout stops at once, is not retried and names timeoutMs', async () => {
    const server = await slowServer(1500);
    const error = await clientFor(server.baseURL, 200).chat({ messages }).catch((e) => e);
    expect(error.message).toMatch(/failed: timed out after 0\.2 s/);
    expect(error.message).toContain('raise timeoutMs');
    expect(server.hits()).toBe(1);
  });

  it('a slow answer is accepted when timeoutMs is long enough', async () => {
    const server = await slowServer(600);
    const answer = await clientFor(server.baseURL, 5000).chat({ messages });
    expect(answer.content).toBe('{"n":1}');
  });

  it('a refused connection shows its reason', async () => {
    const probe = http.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const error = await clientFor(`http://127.0.0.1:${port}/v1`, 5000).chat({ messages }).catch((e) => e);
    expect(error.message).toContain('failed:');
    expect(error.message).toContain('ECONNREFUSED');
  });
});

describe('describeNetworkError', () => {
  it('puts the code in front when the text lacks it, looks into AggregateError and recognises timeouts', () => {
    expect(
      describeNetworkError(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' })),
    ).toEqual({ message: 'connect ECONNREFUSED 127.0.0.1:1', timeout: false });
    expect(
      describeNetworkError(
        Object.assign(new Error(''), { errors: [{ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED ::1:8080' }] }),
      ),
    ).toEqual({ message: 'connect ECONNREFUSED ::1:8080', timeout: false });
    expect(describeNetworkError(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toEqual({
      message: 'ECONNRESET: x',
      timeout: false,
    });
    expect(describeNetworkError(Object.assign(new Error('timeout'), { name: 'TimeoutError' })).timeout).toBe(true);
    expect(describeNetworkError(new Error('boom'))).toEqual({ message: 'boom', timeout: false });
  });
});
