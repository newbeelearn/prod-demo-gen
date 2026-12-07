import { describe, it, expect, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { listVoices, parseVoices } from '../src/tts/voices';

describe('voices of the speech server', () => {
  let server: http.Server | null = null;
  afterEach(() => {
    server?.close();
    server = null;
  });

  async function serve(status: number, body: unknown): Promise<string> {
    server = http.createServer((req, res) => {
      res.writeHead(req.url === '/v1/audio/voices' ? status : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`;
  }

  it('reads the answer shapes servers use', () => {
    expect(parseVoices({ voices: ['bf_emma', 'af_heart', 'bf_emma'] })).toEqual(['af_heart', 'bf_emma']);
    expect(parseVoices([{ id: 'a' }, { name: 'b' }, 3, ''])).toEqual(['a', 'b']);
    expect(parseVoices({ data: [] })).toEqual([]);
  });

  it('asks <baseURL>/audio/voices and says when the server has no list', async () => {
    expect(await listVoices(await serve(200, { voices: ['am_michael'] }))).toEqual({ voices: ['am_michael'], error: null });
    server?.close();
    const missing = await listVoices(await serve(404, {}));
    expect(missing.voices).toEqual([]);
    expect(missing.error).toContain('answered 404; type the voice name yourself');
    const down = await listVoices('http://127.0.0.1:9/v1', undefined, 1000);
    expect(down.voices).toEqual([]);
    expect(down.error).toContain('type the voice name yourself');
  });
});
