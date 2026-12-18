import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { ChatBodySchema, runChat, type ChatEvent } from '../ai/chat';
import { OpenAiChatClient } from '../ai/llm';
import { renderConfigSchema } from '../config-docs';
import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import { settingsWithThinking } from '../stages/tool-check';
import { listVoices } from '../tts/voices';
import { chatSystemPrompt, createChatTools } from './chat-runner';
import { jobRequest, sceneArgv } from './commands';
import { configData, demoDetail, listDemos, previewOf, saveConfig, saveSpec, statusOf, assertDemo, outputsOf } from './data';
import { HttpError, insideDir, openEvents, readJsonBody, sendJson, serveFile } from './http';
import { BusyError, JobRunner, runCli, type CliOptions, type JobInfo } from './jobs';
import { watchProject, type ProjectChange } from './watch';

export interface UiServerOptions {
  root: string;
  cliPath: string;
  staticDir: string;
  nodePath?: string;
  watch?: boolean;
}

export interface UiServer {
  server: http.Server;
  runner: JobRunner;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const PLACEHOLDER = [
  '<!doctype html>',
  '<html lang="en"><head><meta charset="utf-8"><title>pdg ui</title></head>',
  '<body style="font-family:sans-serif;margin:24px">',
  '<h1>pdg ui</h1>',
  '<p>The server is running, but the user interface is not built yet. Build it once with <code>npm --prefix ui install</code> and <code>npm run ui:build</code>, then reload this page. The API is under <code>/api/</code>.</p>',
  '</body></html>',
  '',
].join('\n');

function hostName(host: string | undefined): string | null {
  if (host === undefined) return null;
  const match = /^(\[[^\]]+\]|[^:]+)(:\d+)?$/.exec(host);
  return match === null ? null : match[1].toLowerCase();
}

export function checkLocalRequest(req: http.IncomingMessage): void {
  const host = hostName(req.headers.host);
  if (host === null || !LOCAL_HOSTS.has(host)) throw new HttpError(403, 'pdg ui only answers requests for localhost');
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== 'null') {
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = null;
    }
    if (originHost !== req.headers.host) throw new HttpError(403, 'requests from other sites are refused');
  } else if (origin === 'null') {
    throw new HttpError(403, 'requests from other sites are refused');
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'requests from other sites are refused');
}

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, params: string[], url: URL) => Promise<void> | void;

export function createUiServer(opts: UiServerOptions): UiServer {
  const cli: CliOptions = { root: opts.root, cliPath: opts.cliPath, nodePath: opts.nodePath };
  const runner = new JobRunner(cli);
  const watchClients = new Set<(event: string, data: unknown) => void>();
  const openStreams = new Set<http.ServerResponse>();
  let stopWatching: (() => void) | null = null;
  let activeChat: AbortController | null = null;

  const busyFor = (demo: string): void => {
    const job = runner.current();
    if (job !== null && job.demo === demo) {
      throw new HttpError(409, `a ${job.command} job is running for ${demo}; wait for it or cancel it`, { job: job.id });
    }
  };

  const routes: [string, RegExp, Handler][] = [
    ['GET', /^\/api\/health$/, (_q, res) => sendJson(res, 200, { ok: true, root: opts.root })],
    ['GET', /^\/api\/schema$/, (_q, res) => sendJson(res, 200, JSON.parse(renderConfigSchema()))],
    ['GET', /^\/api\/demos$/, (_q, res) => sendJson(res, 200, listDemos(opts.root))],
    ['GET', /^\/api\/demos\/([^/]+)$/, (_q, res, p) => sendJson(res, 200, demoDetail(opts.root, p[0]))],
    [
      'PUT',
      /^\/api\/demos\/([^/]+)\/spec$/,
      async (req, res, p) => {
        const body = (await readJsonBody(req)) as { text?: unknown; basedOn?: unknown };
        if (typeof body.text !== 'string' || typeof body.basedOn !== 'string') {
          throw new HttpError(400, 'send { "text": "...", "basedOn": "<fileHash>" }');
        }
        busyFor(p[0]);
        sendJson(res, 200, saveSpec(opts.root, p[0], body.text, body.basedOn));
      },
    ],
    [
      'POST',
      /^\/api\/demos\/([^/]+)\/scenes\/([^/]+)$/,
      async (req, res, p) => {
        assertDemo(opts.root, p[0]);
        let argv: string[];
        try {
          argv = sceneArgv(p[0], p[1], await readJsonBody(req));
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(400, (e as Error).message);
        }
        busyFor(p[0]);
        const outcome = await runCli(cli, argv);
        if (!outcome.ok) throw new HttpError(400, outcome.error ?? outcome.lines.join('\n'));
        sendJson(res, 200, { result: outcome.result, detail: demoDetail(opts.root, p[0]) });
      },
    ],
    ['GET', /^\/api\/demos\/([^/]+)\/preview$/, (_q, res, p) => sendJson(res, 200, { preview: previewOf(opts.root, p[0]) })],
    ['GET', /^\/api\/demos\/([^/]+)\/status$/, (_q, res, p) => sendJson(res, 200, { stages: statusOf(opts.root, p[0]) })],
    ['GET', /^\/api\/demos\/([^/]+)\/outputs$/, (_q, res, p) => sendJson(res, 200, { outputs: outputsOf(opts.root, p[0]) })],
    [
      'GET',
      /^\/api\/demos\/([^/]+)\/files\/(.+)$/,
      (req, res, p) => {
        assertDemo(opts.root, p[0]);
        const file = insideDir(buildDir(p[0], opts.root), decodeURIComponent(p[1]));
        if (file === null || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'file not found');
        serveFile(req, res, file);
      },
    ],
    [
      'GET',
      /^\/api\/config$/,
      (_q, res, _p, url) => sendJson(res, 200, configData(opts.root, url.searchParams.get('demo'))),
    ],
    [
      'PUT',
      /^\/api\/config$/,
      async (req, res) => {
        const body = (await readJsonBody(req)) as { scope?: unknown; demo?: unknown; settings?: unknown };
        sendJson(res, 200, saveConfig(opts.root, body.scope, body.demo, body.settings));
      },
    ],
    [
      'GET',
      /^\/api\/voices$/,
      async (_q, res, _p, url) => {
        const demo = url.searchParams.get('demo');
        if (demo !== null) assertDemo(opts.root, demo);
        let tts;
        try {
          tts = loadConfig(opts.root, demo ?? undefined).tts;
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        sendJson(res, 200, await listVoices(tts.baseURL, tts.apiKey));
      },
    ],
    ['GET', /^\/api\/jobs$/, (_q, res) => sendJson(res, 200, { current: runner.current(), jobs: runner.list() })],
    [
      'POST',
      /^\/api\/jobs$/,
      async (req, res) => {
        const body = (await readJsonBody(req)) as { command?: unknown; options?: unknown };
        let request;
        try {
          request = jobRequest(String(body.command), body.options);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        try {
          sendJson(res, 202, runner.start(request.command, request.demo, request.argv));
        } catch (e) {
          if (e instanceof BusyError) throw new HttpError(409, e.message);
          throw e;
        }
      },
    ],
    [
      'GET',
      /^\/api\/jobs\/([^/]+)$/,
      (_q, res, p) => {
        const job = runner.get(p[0]);
        if (job === null) throw new HttpError(404, 'job not found');
        sendJson(res, 200, { ...job, lines: runner.lines(p[0]) });
      },
    ],
    [
      'GET',
      /^\/api\/jobs\/([^/]+)\/events$/,
      (req, res, p) => {
        const job = runner.get(p[0]);
        if (job === null) throw new HttpError(404, 'job not found');
        const send = openEvents(res);
        for (const line of runner.lines(p[0])) send('line', line);
        if (job.state !== 'running') {
          send('end', job);
          res.end();
          return;
        }
        openStreams.add(res);
        const onLine = (id: string, line: string): void => {
          if (id === job.id) send('line', line);
        };
        const onEnd = (info: JobInfo): void => {
          if (info.id !== job.id) return;
          send('end', info);
          res.end();
        };
        const stop = (): void => {
          runner.off('line', onLine);
          runner.off('end', onEnd);
          openStreams.delete(res);
        };
        runner.on('line', onLine);
        runner.on('end', onEnd);
        res.on('close', stop);
        req.on('close', stop);
      },
    ],
    [
      'POST',
      /^\/api\/jobs\/([^/]+)\/cancel$/,
      async (req, res, p) => {
        await readJsonBody(req);
        if (runner.get(p[0]) === null) throw new HttpError(404, 'job not found');
        sendJson(res, 200, { cancelled: runner.cancel(p[0]) });
      },
    ],
    [
      'POST',
      /^\/api\/chat$/,
      async (req, res) => {
        const parsed = ChatBodySchema.safeParse(await readJsonBody(req));
        if (!parsed.success) {
          throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.map(String).join('.') || '(body)'}: ${i.message}`).join('; '));
        }
        const body = parsed.data;
        assertDemo(opts.root, body.demo);
        if (activeChat !== null) throw new HttpError(409, 'the chat is answering already; wait for it or cancel it');
        let config;
        try {
          config = loadConfig(opts.root, body.demo);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        const settings = settingsWithThinking(config.ai[body.role ?? 'narration'], body.thinking ?? 'off');
        const controller = new AbortController();
        activeChat = controller;
        let send: ((event: string, data: unknown) => void) | null = null;
        let finished = false;
        const emit = (e: ChatEvent): void => {
          if (send === null) {
            send = openEvents(res);
            openStreams.add(res);
          }
          send(e.event, e.data);
        };
        res.on('close', () => {
          if (!finished) controller.abort();
        });
        try {
          await runChat({
            messages: body.messages,
            decisions: body.decisions,
            client: new OpenAiChatClient(settings),
            tools: createChatTools({ root: opts.root, cli, runner, demo: body.demo, headed: body.headed === true }),
            system: () => chatSystemPrompt(opts.root, body.demo, config),
            emit,
            signal: controller.signal,
          });
        } catch (e) {
          if (send === null) throw new HttpError(400, (e as Error).message);
          emit({ event: 'end', data: { state: 'failed', pending: [], error: (e as Error).message } });
        } finally {
          finished = true;
          activeChat = null;
          openStreams.delete(res);
          if (send !== null) res.end();
        }
      },
    ],
    [
      'POST',
      /^\/api\/chat\/cancel$/,
      async (req, res) => {
        await readJsonBody(req);
        const chat = activeChat;
        if (chat !== null) chat.abort();
        sendJson(res, 200, { cancelled: chat !== null });
      },
    ],
    [
      'GET',
      /^\/api\/watch$/,
      (req, res) => {
        const send = openEvents(res);
        watchClients.add(send);
        openStreams.add(res);
        const stop = (): void => {
          watchClients.delete(send);
          openStreams.delete(res);
        };
        req.on('close', stop);
        res.on('close', stop);
      },
    ],
  ];

  runner.on('start', (info: JobInfo) => {
    for (const send of watchClients) send('job', info);
  });
  runner.on('end', (info: JobInfo) => {
    for (const send of watchClients) send('job', info);
  });

  const serveStatic = (req: http.IncomingMessage, res: http.ServerResponse, url: URL): void => {
    const index = path.join(opts.staticDir, 'index.html');
    if (!fs.existsSync(index)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PLACEHOLDER);
      return;
    }
    const file = insideDir(opts.staticDir, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
    serveFile(req, res, file !== null && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index);
  };

  const server = http.createServer((req, res) => {
    const handle = async (): Promise<void> => {
      checkLocalRequest(req);
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
        serveStatic(req, res, url);
        return;
      }
      let pathMatched = false;
      for (const [method, pattern, handler] of routes) {
        const match = pattern.exec(url.pathname);
        if (match === null) continue;
        pathMatched = true;
        if (method !== req.method) continue;
        await handler(req, res, match.slice(1), url);
        return;
      }
      throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'method not allowed' : 'not found');
    };
    handle().catch((e: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (e instanceof HttpError) sendJson(res, e.status, e.body);
      else sendJson(res, 500, { error: (e as Error).message });
    });
  });

  return {
    server,
    runner,
    listen(port: number): Promise<number> {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
          if (opts.watch !== false) {
            stopWatching = watchProject(opts.root, (change: ProjectChange) => {
              for (const send of watchClients) send('change', change);
            });
          }
          resolve((server.address() as AddressInfo).port);
        });
      });
    },
    close(): Promise<void> {
      stopWatching?.();
      activeChat?.abort();
      const job = runner.current();
      if (job !== null) runner.cancel(job.id);
      for (const res of openStreams) res.end();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
