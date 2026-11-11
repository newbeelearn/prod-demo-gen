# prd-demo-gen — AI-4-fixes-3 (no new dependencies)

**Why:** In your `--thinking` run the first scene failed with `LLM request to http://192.168.29.208:8080/v1/chat/completions failed: fetch failed`, while later scenes worked. `fetch failed` is the generic message of Node's fetch; the real reason is hidden in the error's `cause`, and the tool never printed it. A likely reason is a timeout: Node's fetch gives up when the server has not started to answer after 300 seconds (the default `headersTimeout` of the fetch built into Node), whatever `timeoutMs` says, and a thinking model on a CPU can need longer. This is a likely cause, not a confirmed one; after this fix the message will say what it really was. The tool also retried such a failure twice more, so one scene could block for up to 15 minutes.

**What this plan changes (Node built-ins only, nothing is installed)**
1. **Requests go through `node:http` / `node:https`** instead of `fetch`. They have no hidden 300 s limit; the only deadline is your role's `timeoutMs` (default 120000; `--thinking` already raises it to 600000). I tested this here: a slow answer is received, a deadline stops the request on time, and a refused connection shows `connect ECONNREFUSED 127.0.0.1:<port>`, also when the host name is `localhost`.
2. **A timeout is not retried** and says so: `LLM request to <url> failed: timed out after N s waiting for the model; raise timeoutMs in the role's settings (a thinking model needs minutes)`.
3. **Other network errors show their real reason** (`connect ECONNREFUSED ...`, `ECONNRESET: ...`) and are retried as before (two more attempts with a short pause).
4. **Step summaries name the key:** `press Enter in field "Search Pages..."` instead of `press a key in field "Search Pages..."`. The model's reasoning shows it saw only "press key", so it never knew which key was pressed.
5. One troubleshooting bullet in `docs/ai.md`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/ai/llm.ts

**Context:** Three edits.
1. Import `node:http` and `node:https`.
2. Two new functions before the client class: `describeNetworkError(e)` returns `{ message, timeout }` (the message has the error code in front when the text does not contain it already, and it looks into the first inner error of an `AggregateError`, which Node produces for `localhost` with several addresses; `timeout` is true for an error named `TimeoutError`) and `httpPost(url, headers, body, timeoutMs)`, a POST with a total deadline that rejects with a `TimeoutError` when the deadline passes.
3. `OpenAiChatClient.post` uses `httpPost`; a timeout stops at once (no retry) with a clear message that still starts with `LLM request to <url> failed:`; other errors are retried as before.
**Target File:** `src/ai/llm.ts` (edit)

**Change 1:**
Identifier: the line `import { z } from 'zod';`
Instruction: add these two lines directly after it.
```ts
import * as http from 'node:http';
import * as https from 'node:https';
```

**Change 2:**
Identifier: the line `export class OpenAiChatClient implements LlmClient {`
Instruction: insert this block directly BEFORE that line (leave a blank line between).
```ts
export function describeNetworkError(e: unknown): { message: string; timeout: boolean } {
  const error = e as {
    name?: string;
    message?: string;
    code?: string;
    errors?: { code?: string; message?: string }[];
  };
  const inner = error.errors?.[0];
  const code = error.code ?? inner?.code;
  const text = error.message || inner?.message || String(e);
  const message = code !== undefined && !text.includes(code) ? `${code}: ${text}` : text;
  return { message, timeout: error.name === 'TimeoutError' };
}

function httpPost(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === 'https:' ? https : http;
    const req = transport.request(
      target,
      { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          clearTimeout(timer);
          resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
        });
        res.on('error', (e) => {
          clearTimeout(timer);
          reject(e);
        });
      },
    );
    const timer = setTimeout(() => {
      req.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    }, timeoutMs);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    req.end(body);
  });
}
```

**Change 3:**
Identifier: the whole method `private async post(...)` of `OpenAiChatClient`: from the line `  private async post(url: string, body: Record<string, unknown>): Promise<{ status: number; text: string }> {` to its closing line `  }` (the line just before the `}` that closes the class)
Instruction: replace the whole method with exactly this.
```ts
  private async post(url: string, body: Record<string, unknown>): Promise<{ status: number; text: string }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.settings.apiKey) headers['Authorization'] = `Bearer ${this.settings.apiKey}`;
    const payload = JSON.stringify(body);
    let lastError = new Error('LLM request failed');
    for (let attempt = 0; attempt <= 2; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.backoffMs * 2 ** (attempt - 1)));
      }
      try {
        const res = await httpPost(url, headers, payload, this.settings.timeoutMs);
        if (res.status >= 500) {
          lastError = new Error(`LLM request to ${url} failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
          continue;
        }
        return res;
      } catch (e) {
        const reason = describeNetworkError(e);
        if (reason.timeout) {
          throw new Error(
            `LLM request to ${url} failed: timed out after ${this.settings.timeoutMs / 1000} s waiting for the model; raise timeoutMs in the role's settings (a thinking model needs minutes)`,
          );
        }
        lastError = new Error(`LLM request to ${url} failed: ${reason.message}`);
      }
    }
    throw lastError;
  }
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/ai-llm-client.test.ts tests/ai-llm-json.test.ts tests/ai-llm-diagnostics.test.ts tests/ai-llm-reasoning.test.ts` → all pass (22 tests). If a client test fails because it replaced the global `fetch` with a fake, STOP and paste the failing test name and the output: that test then has to start a local server instead.

---

## Prompt 2: tests/ai-llm-timeout.test.ts

**Context:** Tests for the timeout behaviour and the error text, with local servers.
**Target File:** `tests/ai-llm-timeout.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Verify:** `npx vitest run tests/ai-llm-timeout.test.ts` → `4 passed`.

---

## Prompt 3: src/ast/outline.ts

**Context:** `summarize` names the key of `press`: `press Enter in field "Search Pages..."`. When no key text can be read it keeps `press a key in <target>`. One edit.
**Target File:** `src/ast/outline.ts` (edit)

**Change 1:**
Identifier: the line `  if (action.name === 'setInputFiles') return `upload files to ${label}`;`
Instruction: add this line directly BEFORE it.
```ts
  if (action.name === 'press') return argValue !== undefined ? `press ${argValue} in ${label}` : `press a key in ${label}`;
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; then run the whole suite: `npx vitest run`. If a test fails because it expects the old text `press a key in ...` for a statement that has a key (for example `.press('Enter')`), STOP and paste the failing test name and the expected and actual text; I will update that expectation (the new text is intended).

---

## Prompt 4: tests/ast-outline-press.test.ts

**Context:** Test for the new summary text.
**Target File:** `tests/ast-outline-press.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { summarize } from '../src/ast/outline';

describe('summarize press', () => {
  it('names the key that is pressed, and falls back when there is none to read', () => {
    expect(summarize("await app.getByRole('textbox', { name: 'Search Pages...' }).press('Enter');")).toBe(
      'press Enter in textbox "Search Pages..."',
    );
    expect(summarize("await page.getByLabel('Email').press('Control+a');")).toBe('press Control+a in field "Email"');
    expect(summarize("await page.getByLabel('Email').press(key);")).toBe('press a key in field "Email"');
  });
});
```

**Verify:** `npx vitest run tests/ast-outline-press.test.ts` → `1 passed`.

---

## Prompt 5: docs/ai.md

**Context:** One more troubleshooting bullet. One edit.
**Target File:** `docs/ai.md` (edit)

**Change 1:**
Identifier: the bullet line that starts `- A warning that names`
Instruction: add this line directly after it.
```markdown
- `LLM request ... failed: connect ECONNREFUSED ...`: nothing listens on that address and port (check `baseURL` and that the model server runs). `ECONNRESET`: the server closed the connection, look at its log. `ENOTFOUND`: wrong host name. `timed out after N s`: the model needed longer than `timeoutMs` of that role; a thinking model on a CPU needs several minutes, so set `timeoutMs` (for example 600000) together with `maxTokens`.
```

**Verify:** `grep -n "timed out after" docs/ai.md` shows the line.

---

## Review gate (human)

1. `npm run check`: all tests pass. With AI-4-fixes-1 and AI-4-fixes-2 applied, the totals are 82 test files and 447 tests (442 + 4 + 1).
2. Run the command that failed: `node bin/pdg.js narrate gsc-demo --regenerate pages-intro --thinking --dry-run`. If the first scene fails again, the message now says why (a timeout names `timeoutMs`; a connection problem shows `ECONNREFUSED`, `ECONNRESET` or similar). Paste the message.
3. `node bin/pdg.js outline gsc-demo`: the `press` lines now name the key.
