import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { OpenAiCompatibleProvider } from '../src/tts/openai-provider';
import { makeToneWav } from '../src/tts/wav';

interface Seen {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}
type Handler = (count: number, res: http.ServerResponse) => void;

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
      seen.push({ url: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : null });
      handler(seen.length, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { baseURL: `http://127.0.0.1:${port}/v1`, seen };
}

function ok(res: http.ServerResponse): void {
  res.writeHead(200, { 'Content-Type': 'audio/wav' });
  res.end(makeToneWav(200));
}

function fail(res: http.ServerResponse, status: number): void {
  res.writeHead(status);
  res.end('boom');
}

const request = {
  text: 'Hello',
  voice: 'af_heart',
  model: 'kokoro',
  format: 'wav' as const,
  speed: 1.1,
  extra: { lang: 'en' },
};

describe('OpenAiCompatibleProvider', () => {
  it('posts the expected JSON and returns the audio bytes', async () => {
    const { baseURL, seen } = await startServer((_n, res) => ok(res));
    const provider = new OpenAiCompatibleProvider({ baseURL: baseURL + '/', apiKey: 'k' });
    const audio = await provider.synthesize(request);
    expect(audio.length).toBe(makeToneWav(200).length);
    expect(seen[0].url).toBe('/v1/audio/speech');
    expect(seen[0].headers.authorization).toBe('Bearer k');
    expect(seen[0].body).toEqual({
      model: 'kokoro',
      input: 'Hello',
      voice: 'af_heart',
      response_format: 'wav',
      speed: 1.1,
      lang: 'en',
    });
  });

  it('retries a 5xx response and then succeeds', async () => {
    const { baseURL, seen } = await startServer((n, res) => (n === 1 ? fail(res, 500) : ok(res)));
    const provider = new OpenAiCompatibleProvider({ baseURL, retries: 2, backoffMs: 1 });
    await provider.synthesize(request);
    expect(seen).toHaveLength(2);
  });

  it('does not retry a 4xx response', async () => {
    const { baseURL, seen } = await startServer((_n, res) => fail(res, 400));
    const provider = new OpenAiCompatibleProvider({ baseURL, retries: 2, backoffMs: 1 });
    await expect(provider.synthesize(request)).rejects.toThrow(/HTTP 400/);
    expect(seen).toHaveLength(1);
  });

  it('gives up after the configured retries', async () => {
    const { baseURL, seen } = await startServer((_n, res) => fail(res, 500));
    const provider = new OpenAiCompatibleProvider({ baseURL, retries: 1, backoffMs: 1 });
    await expect(provider.synthesize(request)).rejects.toThrow(/HTTP 500/);
    expect(seen).toHaveLength(2);
  });

  it('reports an unreachable server clearly', async () => {
    const provider = new OpenAiCompatibleProvider({ baseURL: 'http://127.0.0.1:1/v1', retries: 0 });
    await expect(provider.synthesize(request)).rejects.toThrow(/failed/);
  });
});