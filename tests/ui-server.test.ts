import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileHash } from '../src/ast/source';
import { createUiServer, type UiServer } from '../src/ui/server';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  '',
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await demo.scene('details', null, { ai: { hint: 'x' } });",
  '  await demo.end();',
  '});',
  '',
].join('\n');

let root: string;
let ui: UiServer;
let base: string;
let port: number;

function request(
  method: string,
  url: string,
  opts: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string; json: () => any }> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = { ...(data !== undefined ? { 'content-type': 'application/json' } : {}), ...opts.headers };
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
  fs.mkdirSync(path.join(root, '.build', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, '.build', 'demo-a', 'demo.mp4'), '0123456789');
  ui = createUiServer({
    root,
    cliPath: path.join(process.cwd(), 'bin', 'pdg.js'),
    staticDir: path.join(root, 'no-ui'),
    watch: false,
  });
  port = await ui.listen(0);
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await ui.close();
});

describe('pdg ui server', () => {
  it('lists demos and returns a demo with its scenes', async () => {
    expect((await request('GET', '/api/demos')).json()).toEqual([{ name: 'demo-a', hasSpec: true, hasConfig: false, video: 'demo.mp4' }]);
    const detail = (await request('GET', '/api/demos/demo-a')).json();
    expect(detail.fileHash).toBe(fileHash(SPEC));
    expect(detail.scenes.map((s: { id: string; editable: boolean }) => [s.id, s.editable])).toEqual([
      ['intro', true],
      ['details', false],
    ]);
    expect(detail.scenes[0].fields).toEqual({ id: 'intro', narration: 'Open the app.' });
    expect((await request('GET', '/api/demos/nope')).status).toBe(404);
  });

  it('edits a scene through pdg scene', async () => {
    const res = await request('POST', '/api/demos/demo-a/scenes/intro', { body: { narration: 'Start here.', padMs: 300 } });
    expect(res.status).toBe(200);
    expect(res.json().detail.scenes[0].fields).toEqual({ id: 'intro', narration: 'Start here.', padMs: 300 });
    const refused = await request('POST', '/api/demos/demo-a/scenes/details', { body: { narration: 'x' } });
    expect(refused.status).toBe(400);
    expect(refused.json().error).toMatch(/edit it by hand/);
  });

  it('saves the raw spec only when it is unchanged and parses', async () => {
    const detail = (await request('GET', '/api/demos/demo-a')).json();
    expect((await request('PUT', '/api/demos/demo-a/spec', { body: { text: SPEC, basedOn: 'stale' } })).status).toBe(409);
    expect((await request('PUT', '/api/demos/demo-a/spec', { body: { text: 'test(', basedOn: detail.fileHash } })).status).toBe(400);
    const saved = await request('PUT', '/api/demos/demo-a/spec', { body: { text: SPEC, basedOn: detail.fileHash } });
    expect(saved.json()).toEqual({ fileHash: fileHash(SPEC) });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toBe(SPEC);
  });

  it('reads and writes config files and serves the schema', async () => {
    const saved = await request('PUT', '/api/config', { body: { scope: 'demo', demo: 'demo-a', settings: { padMs: 700 } } });
    expect(saved.status).toBe(200);
    expect(saved.json().demo).toEqual({ padMs: 700 });
    expect(saved.json().effective.padMs).toBe(700);
    const bad = await request('PUT', '/api/config', { body: { scope: 'global', settings: { padMs: -1 } } });
    expect(bad.status).toBe(400);
    expect(bad.json().error).toMatch(/invalid settings/);
    expect((await request('GET', '/api/config')).json().effective.padMs).toBe(400);
    expect((await request('GET', '/api/schema')).json().title).toBe('pdg settings');
  });

  it('serves build files with ranges and refuses paths outside the build folder', async () => {
    const part = await request('GET', '/api/demos/demo-a/files/demo.mp4', { headers: { range: 'bytes=2-4' } });
    expect(part.status).toBe(206);
    expect(part.text).toBe('234');
    expect(part.headers['content-range']).toBe('bytes 2-4/10');
    expect((await request('GET', '/api/demos/demo-a/files/..%2F..%2Fdemos%2Fdemo-a%2Fdemo-a.spec.ts')).status).toBe(404);
    expect((await request('GET', '/api/demos/demo-a/preview')).json()).toEqual({ preview: null });
  });

  it('runs a job, streams its lines and keeps its result', async () => {
    const started = await request('POST', '/api/jobs', { body: { command: 'lint', options: { demo: 'demo-a' } } });
    expect(started.status).toBe(202);
    const id = started.json().id;
    const events = await request('GET', `/api/jobs/${id}/events`);
    expect(events.headers['content-type']).toBe('text/event-stream');
    expect(events.text).toContain('event: line');
    expect(events.text).toContain('event: end');
    const job = (await request('GET', `/api/jobs/${id}`)).json();
    expect(job.state).toBe('failed');
    expect(job.error).toMatch(/narration\.json not found/);
    expect(job.lines.join('\n')).toMatch(/narration\.json not found/);
    expect((await request('POST', '/api/jobs', { body: { command: 'doctor' } })).status).toBe(400);
  });

  it('only answers local, same-origin JSON requests', async () => {
    expect((await request('GET', '/api/demos', { headers: { host: 'evil.example:80' } })).status).toBe(403);
    expect((await request('GET', '/api/demos', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await request('GET', '/api/demos', { headers: { origin: base } })).status).toBe(200);
    const plain = await request('PUT', '/api/config', { headers: { 'content-type': 'text/plain' } });
    expect(plain.status).toBe(415);
    expect((await request('OPTIONS', '/api/jobs')).status).toBe(405);
    expect((await request('GET', '/api/nope')).status).toBe(404);
  });

  it('serves a placeholder page while the interface is not built', async () => {
    const page = await request('GET', '/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('the user interface is not built yet');
  });
});

describe('GET /api/demos/<demo>/status', () => {
  it('says which stages would run, without running anything', async () => {
    const res = await request('GET', '/api/demos/demo-a/status');
    expect(res.status).toBe(200);
    expect(res.json().stages.map((s: { stage: string; state: string }) => `${s.stage}:${s.state}`)).toEqual([
      'collect:not-run',
      'synthesize:not-run',
      'record:not-run',
      'captions:not-run',
      'audio:not-run',
      'render:not-run',
      'outputs:not-run',
    ]);
    expect((await request('GET', '/api/demos/nope/status')).status).toBe(404);
  });
});

describe('GET /api/demos/<demo>/outputs', () => {
  it('answers null before the outputs stage ran, then the list it wrote', async () => {
    expect((await request('GET', '/api/demos/demo-a/outputs')).json()).toEqual({ outputs: null });
    const out = path.join(root, '.build', 'demo-a', 'outputs');
    fs.mkdirSync(out, { recursive: true });
    const listed = { version: 1, from: 'demo.mp4', items: [{ kind: 'poster', name: 'poster', file: 'outputs/poster.png', key: 'k' }], review: null, warnings: [] };
    fs.writeFileSync(path.join(out, 'outputs.json'), JSON.stringify(listed));
    expect((await request('GET', '/api/demos/demo-a/outputs')).json()).toEqual({ outputs: listed });
    fs.rmSync(out, { recursive: true, force: true });
    expect((await request('GET', '/api/demos/nope/outputs')).status).toBe(404);
  });
});

describe('GET /api/voices', () => {
  it('answers an empty list with a reason when the speech server has none', async () => {
    // A port that was free a moment ago: no speech server answers there, whatever runs on this machine.
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const freePort = (closed.address() as { port: number }).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const config = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    fs.writeFileSync(config, JSON.stringify({ tts: { baseURL: `http://127.0.0.1:${freePort}/v1` } }));
    try {
      const res = await request('GET', '/api/voices?demo=demo-a');
      expect(res.status).toBe(200);
      expect(res.json().voices).toEqual([]);
      expect(res.json().error).toContain('type the voice name yourself');
    } finally {
      fs.rmSync(config);
    }
  });
});
