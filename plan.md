# prd-demo-gen — P2-6 (phase 2, step 6: scene controls for audio and text)

**Scope:** work on one scene from its card in the Scenes tab, and make the voices visible. Needs P2-5. Scrolling in demos is not part of this step.

**What changes:**

1. Each narrated scene card gets a row: a player for the scene's current audio clip, **Redo audio** (`pdg run --to synthesize --redo-audio <id>`), **Rewrite narration…** and **Write caption…** (`pdg narrate --regenerate <id>`, with an optional instruction, and `--caption` for the caption). They run as jobs and never render; the status in Run & preview then shows what is out of date. They are disabled while the card has unsaved edits or a job runs for the demo.
2. A scene with its own voice shows `voice <name>` next to its line number.
3. The Voice field of a scene and `tts.voice` in Settings suggest the voices of your speech server: `GET /api/voices` asks `<tts.baseURL>/audio/voices` (Kokoro-FastAPI has it). A server without that list leaves them as plain text fields.

**Before you start:** if the Voice field from P2-5 does not show in a scene card, the interface was not rebuilt after P2-5. `grep -c voice ui/src/components/ScenesTab.tsx` must print a number above 0; then run `npm run ui:build` and reload the page. This plan ends with a rebuild too.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. The test counts assume the end-to-end tests run and the interface is built (`ui/dist/` exists), as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with P2-5 applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: the voices of the speech server

**Context:** `listVoices` asks `<baseURL>/audio/voices` with a 3 second limit and reads the answer shapes servers use; it never fails, it returns an empty list and the reason. `GET /api/voices?demo=<demo>` uses the speech settings of that demo.
**Target Files:** `src/tts/voices.ts` (new), `src/ui/server.ts`, `tests/tts-voices.test.ts` (new), `tests/ui-server.test.ts`

**Change 1:** `src/tts/voices.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
// The voices a speech server offers, for suggestions in the interface. Kokoro-FastAPI answers
// GET <baseURL>/audio/voices with { "voices": ["af_heart", ...] }; servers without that route give an empty list.

export interface VoiceList {
  voices: string[];
  error: string | null;
}

export function parseVoices(body: unknown): string[] {
  const list = Array.isArray(body)
    ? body
    : typeof body === 'object' && body !== null && Array.isArray((body as { voices?: unknown }).voices)
      ? (body as { voices: unknown[] }).voices
      : [];
  const names = list
    .map((v) => (typeof v === 'string' ? v : typeof v === 'object' && v !== null ? ((v as { id?: unknown; name?: unknown }).id ?? (v as { name?: unknown }).name) : null))
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  return [...new Set(names)].sort();
}

export async function listVoices(baseURL: string, apiKey?: string, timeoutMs = 3000): Promise<VoiceList> {
  const url = `${baseURL.replace(/\/+$/, '')}/audio/voices`;
  try {
    const res = await fetch(url, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { voices: [], error: `${url} answered ${res.status}; type the voice name yourself` };
    return { voices: parseVoices(await res.json()), error: null };
  } catch (e) {
    return { voices: [], error: `${url}: ${(e as Error).message}; type the voice name yourself` };
  }
}
```

**Change 2:** `src/ui/server.ts`
Identifier: the block that starts near line 9 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { buildDir } from '../io';
import { settingsWithThinking } from '../stages/tool-check';
import { chatSystemPrompt, createChatTools } from './chat-runner';
import { jobRequest, sceneArgv } from './commands';
```
Replace with:
```ts
import { buildDir } from '../io';
import { settingsWithThinking } from '../stages/tool-check';
import { listVoices } from '../tts/voices';
import { chatSystemPrompt, createChatTools } from './chat-runner';
import { jobRequest, sceneArgv } from './commands';
```

**Change 3:** `src/ui/server.ts`
Identifier: the block that starts near line 142 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        const body = (await readJsonBody(req)) as { scope?: unknown; demo?: unknown; settings?: unknown };
        sendJson(res, 200, saveConfig(opts.root, body.scope, body.demo, body.settings));
      },
    ],
```
Replace with:
```ts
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
```

**Change 4:** `tests/tts-voices.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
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
```

**Change 5:** `tests/ui-server.test.ts`
Identifier: the block that starts near line 163 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect((await request('GET', '/api/demos/nope/status')).status).toBe(404);
  });
});
```
Replace with:
```ts
    expect((await request('GET', '/api/demos/nope/status')).status).toBe(404);
  });
});

describe('GET /api/voices', () => {
  it('answers an empty list with a reason when the speech server has none', async () => {
    const res = await request('GET', '/api/voices?demo=demo-a');
    expect(res.status).toBe(200);
    expect(res.json().voices).toEqual([]);
    expect(res.json().error).toContain('type the voice name yourself');
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/tts-voices.test.ts tests/ui-server.test.ts` ends with `Tests  12 passed (12)`.

---

## Prompt 2: scene card actions, voice label and suggestions

**Context:** `VoiceList` puts the suggestions in one `<datalist id="pdg-voices">` that the Voice field and `tts.voice` in Settings use. The Scenes tab loads the audio clips from the preview data (refreshed after every job). The browser test gets the voice list from its fake server, sets a scene voice, checks the label and that Redo audio starts the right job.
**Target Files:** `ui/src/api.ts`, `ui/src/components/VoiceList.tsx` (new), `ui/src/components/App.tsx`, `ui/src/components/SettingsTab.tsx`, `ui/src/components/ScenesTab.tsx`, `ui/src/styles.css`, `tests/ui-browser.test.ts`

**Change 1:** `ui/src/api.ts`
Identifier: the block that starts near line 160 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  preview: (demo: string) => call<{ preview: PreviewData | null }>('GET', `/api/demos/${enc(demo)}/preview`),
  status: (demo: string) => call<{ stages: StageStatus[] }>('GET', `/api/demos/${enc(demo)}/status`),
  fileUrl: (demo: string, file: string) => `/api/demos/${enc(demo)}/files/${file.split('/').map(enc).join('/')}`,
  schema: () => call<Record<string, unknown>>('GET', '/api/schema'),
```
Replace with:
```ts
  preview: (demo: string) => call<{ preview: PreviewData | null }>('GET', `/api/demos/${enc(demo)}/preview`),
  status: (demo: string) => call<{ stages: StageStatus[] }>('GET', `/api/demos/${enc(demo)}/status`),
  voices: (demo: string | null) => call<{ voices: string[]; error: string | null }>('GET', demo === null ? '/api/voices' : `/api/voices?demo=${enc(demo)}`),
  fileUrl: (demo: string, file: string) => `/api/demos/${enc(demo)}/files/${file.split('/').map(enc).join('/')}`,
  schema: () => call<Record<string, unknown>>('GET', '/api/schema'),
```

**Change 2:** `ui/src/components/VoiceList.tsx`
Identifier: whole file
Instruction: create the file with exactly this content.
```
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { useApp } from '../store';

// The voices of the speech server as suggestions for every voice field (list="pdg-voices").
// When the server does not list its voices the fields stay plain text fields.
export function VoiceList() {
  const selected = useApp((s) => s.selected);
  const configVersion = useApp((s) => s.configVersion);
  const [voices, setVoices] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api.voices(selected).then(
      (r) => live && setVoices(r.voices),
      () => live && setVoices([]),
    );
    return () => {
      live = false;
    };
  }, [selected, configVersion]);
  return (
    <datalist id="pdg-voices">
      {voices.map((v) => (
        <option value={v} key={v} />
      ))}
    </datalist>
  );
}
```

**Change 3:** `ui/src/components/App.tsx`
Identifier: the block that starts near line 9 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
import { Sidebar } from './Sidebar';
import { SpecTab } from './SpecTab';

const TABS: { id: Tab; label: string }[] = [
```
Replace with:
```
import { Sidebar } from './Sidebar';
import { SpecTab } from './SpecTab';
import { VoiceList } from './VoiceList';

const TABS: { id: Tab; label: string }[] = [
```

**Change 4:** `ui/src/components/App.tsx`
Identifier: the block that starts near line 77 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
      <ChatPanel />
      <JobLog />
    </div>
  );
```
Replace with:
```
      <ChatPanel />
      <JobLog />
      <VoiceList />
    </div>
  );
```

**Change 5:** `ui/src/components/SettingsTab.tsx`
Identifier: the block that starts near line 68 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
    );
  } else {
    input = <input id={id} value={text} placeholder={placeholder} onInput={(e) => commit(e.currentTarget.value)} />;
  }

```
Replace with:
```
    );
  } else {
    input = (
      <input
        id={id}
        value={text}
        placeholder={placeholder}
        list={field.path === 'tts.voice' ? 'pdg-voices' : undefined}
        onInput={(e) => commit(e.currentTarget.value)}
      />
    );
  }

```

**Change 6:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
import { useState } from 'preact/hooks';
import { api, type SceneEntry } from '../api';
import { sceneChange } from '../lib/format';
import { setDetail, setTab, showError, showInfo, useApp } from '../store';

interface Draft {
```
Replace with:
```
import { useEffect, useState } from 'preact/hooks';
import { api, type SceneEntry } from '../api';
import { sceneChange } from '../lib/format';
import { setDetail, setTab, showError, showInfo, startJob, useApp } from '../store';

interface Draft {
```

**Change 7:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 29 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
}

function SceneCard({ demo, scene, locked }: { demo: string; scene: SceneEntry; locked: boolean }) {
  const [draft, setDraft] = useState<Draft>(draftOf(scene));
  const [saving, setSaving] = useState(false);
```
Replace with:
```
}

// Work on the audio and the text of one narrated scene; each button starts a job, and nothing is rendered.
function SceneActions({ demo, id, clip, disabled, why }: { demo: string; id: string; clip: string | null; disabled: boolean; why: string | undefined }) {
  const version = useApp((s) => s.previewVersion);
  const [mode, setMode] = useState<'narration' | 'caption' | null>(null);
  const [instruction, setInstruction] = useState('');
  const run = (): void => {
    const text = instruction.trim();
    void startJob('narrate', { demo, regenerate: [id], ...(text !== '' ? { instruction: text } : {}), ...(mode === 'caption' ? { caption: true } : {}) });
    setMode(null);
    setInstruction('');
  };
  return (
    <div class="scene-actions">
      <div class="row wrap">
        {clip !== null ? (
          <audio controls preload="none" aria-label={`Audio of ${id}`} src={`${api.fileUrl(demo, clip)}?v=${version}`} />
        ) : (
          <span class="muted">no audio yet</span>
        )}
        <button type="button" class="small" disabled={disabled} title={why} onClick={() => void startJob('run', { demo, to: 'synthesize', redoAudio: [id] })}>
          Redo audio
        </button>
        <button type="button" class="small" disabled={disabled} title={why} onClick={() => setMode('narration')}>
          Rewrite narration…
        </button>
        <button type="button" class="small" disabled={disabled} title={why} onClick={() => setMode('caption')}>
          Write caption…
        </button>
      </div>
      {mode !== null && (
        <div class="row">
          <input
            class="grow"
            aria-label="Instruction"
            placeholder={mode === 'caption' ? 'What the caption should be like (optional)' : 'What to change, e.g. "shorter, mention the export" (optional)'}
            value={instruction}
            onInput={(e) => setInstruction(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') run();
            }}
          />
          <button type="button" class="small" disabled={disabled} onClick={run}>
            {mode === 'caption' ? 'Write caption' : 'Rewrite'}
          </button>
          <button type="button" class="link" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function SceneCard({ demo, scene, locked, clip }: { demo: string; scene: SceneEntry; locked: boolean; clip: string | null }) {
  const [draft, setDraft] = useState<Draft>(draftOf(scene));
  const [saving, setSaving] = useState(false);
```

**Change 8:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 77 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
        <input class="scene-id" aria-label="Scene id" {...field('id')} />
        <span class="muted">line {scene.line}</span>
      </div>
      <label>
```
Replace with:
```
        <input class="scene-id" aria-label="Scene id" {...field('id')} />
        <span class="muted">line {scene.line}</span>
        {scene.fields.voice !== undefined && <span class="badge">voice {scene.fields.voice}</span>}
      </div>
      <label>
```

**Change 9:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 93 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
        <label>
          Voice <span class="muted">(when it differs)</span>
          <input {...field('voice')} />
        </label>
        <label>
```
Replace with:
```
        <label>
          Voice <span class="muted">(when it differs)</span>
          <input list="pdg-voices" {...field('voice')} />
        </label>
        <label>
```

**Change 10:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 108 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
        <input {...field('ai')} />
      </label>
      <div class="row">
        <button type="button" disabled={!dirty || locked || saving} onClick={save}>
```
Replace with:
```
        <input {...field('ai')} />
      </label>
      {scene.fields.narration !== null && (
        <SceneActions
          demo={demo}
          id={scene.id}
          clip={clip}
          disabled={locked || saving || dirty}
          why={dirty ? 'Save or undo your changes first' : locked ? 'A job is running for this demo' : undefined}
        />
      )}
      <div class="row">
        <button type="button" disabled={!dirty || locked || saving} onClick={save}>
```

**Change 11:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 136 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
  const detail = useApp((s) => s.detail);
  const current = useApp((s) => s.current);
  if (detail === null) return <p class="muted">Loading…</p>;
  if (detail.parseError !== null) {
```
Replace with:
```
  const detail = useApp((s) => s.detail);
  const current = useApp((s) => s.current);
  const version = useApp((s) => s.previewVersion);
  const name = detail?.name;
  const [clips, setClips] = useState<Record<string, string>>({});
  useEffect(() => {
    if (name === undefined) return;
    api.preview(name).then(
      (p) => setClips(Object.fromEntries(Object.entries(p.preview?.durations?.scenes ?? {}).map(([id, d]) => [id, d.file]))),
      () => setClips({}),
    );
  }, [name, version]);
  if (detail === null) return <p class="muted">Loading…</p>;
  if (detail.parseError !== null) {
```

**Change 12:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 160 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
        const scene = item.markerId === null ? undefined : scenes.get(item.markerId);
        if (scene !== undefined) {
          return <SceneCard key={`${scene.id}:${JSON.stringify(scene.fields)}`} demo={detail.name} scene={scene} locked={locked} />;
        }
        return (
```
Replace with:
```
        const scene = item.markerId === null ? undefined : scenes.get(item.markerId);
        if (scene !== undefined) {
          return (
            <SceneCard
              key={`${scene.id}:${JSON.stringify(scene.fields)}`}
              demo={detail.name}
              scene={scene}
              locked={locked}
              clip={clips[scene.id] ?? null}
            />
          );
        }
        return (
```

**Change 13:** `ui/src/styles.css`
Identifier: the block that starts near line 111 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
.status tr.done td:nth-child(2) { color: var(--ok); }
.status tr.stale td:nth-child(2), .status tr.not-run td:nth-child(2) { color: var(--danger); }
```
Replace with:
```
.status tr.done td:nth-child(2) { color: var(--ok); }
.status tr.stale td:nth-child(2), .status tr.not-run td:nth-child(2) { color: var(--danger); }
.scene-actions { border-top: 1px dashed var(--line); margin-top: 8px; padding-top: 4px; }
.scene-actions audio { height: 30px; }
```

**Change 14:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 37 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
async function startLlama(): Promise<string> {
  llama = http.createServer((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c));
```
Replace with:
```ts
async function startLlama(): Promise<string> {
  llama = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/audio/voices') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ voices: ['am_michael', 'bf_emma'] }));
      return;
    }
    let text = '';
    req.on('data', (c) => (text += c));
```

**Change 15:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 56 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: await startLlama() } } }));
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
```
Replace with:
```ts
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    const fake = await startLlama();
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: fake } }, tts: { baseURL: fake } }));
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
```

**Change 16:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 153 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    await expect.poll(() => page.locator('.chat-msg.user').allTextContents(), { timeout: 10000 }).toEqual(['from another machine']);
  });
});
```
Replace with:
```ts
    await expect.poll(() => page.locator('.chat-msg.user').allTextContents(), { timeout: 10000 }).toEqual(['from another machine']);
  });

  it('suggests voices, shows the voice of a scene and remakes its audio from the scene card', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
    await expect.poll(() => page.locator('#pdg-voices option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)), { timeout: 10000 }).toEqual([
      'am_michael',
      'bf_emma',
    ]);
    const card = page.locator('article#scene-intro');
    await card.getByLabel('Voice').fill('bf_emma');
    expect(await card.getByRole('button', { name: 'Redo audio' }).isDisabled()).toBe(true);
    await card.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => page.locator('article#scene-intro .badge').textContent(), { timeout: 10000 }).toBe('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    await page.locator('article#scene-intro').getByRole('button', { name: 'Redo audio' }).click();
    await expect
      .poll(() => ui.runner.list().find((j) => j.command === 'run')?.argv, { timeout: 10000 })
      .toEqual(['run', 'demo-a', '--to=synthesize', '--redo-audio=intro']);
  });
});
```

**Verify:** `(cd ui && npx tsc --noEmit)` prints nothing. `npm run ui:build` ends with a line that starts with `✓ built in`. `npx vitest run tests/ui-browser.test.ts` ends with `Tests  10 passed (10)`.

---

## Prompt 3: documentation

**Context:** The scene card row, the voice suggestions and the new route.
**Target Files:** `docs/ui.md`

**Change 1:** `docs/ui.md`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, voice, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
```
Replace with:
```markdown

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, voice, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A scene with its own voice shows it next to its line number. A narrated scene has a row for its audio and text: the player plays its current clip, **Redo audio** makes the clip again even if nothing changed (`pdg run --to synthesize --redo-audio <id>`), **Rewrite narration…** and **Write caption…** take an optional instruction (`pdg narrate --regenerate <id> --instruction ...`, with `--caption` for the caption). These run as jobs and never render; the status in Run & preview then shows what is out of date. Save or undo your edits in the card first. The Voice field, and `tts.voice` in Settings, suggest the voices your speech server lists (`GET <tts.baseURL>/audio/voices`, as Kokoro-FastAPI offers); without such a list, type the name. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
```

**Change 2:** `docs/ui.md`
Identifier: the block that starts near line 46 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, voice?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/demos/<demo>/status` | | `{ stages: [{ stage, state, reason }] }`: `state` is `done`, `stale` or `not-run`, as `pdg status`; nothing is run |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
```
Replace with:
```markdown
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, voice?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/voices?demo=<demo>` | | `{ voices, error }`: the voices the speech server of the demo's settings lists; an empty list with the reason when it lists none |
| `GET /api/demos/<demo>/status` | | `{ stages: [{ stage, state, reason }] }`: `state` is `done`, `stale` or `not-run`, as `pdg status`; nothing is run |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
```

**Verify:** `grep -c "Redo audio" docs/ui.md` prints `1`. `npm run check` shows no failed test and ends with `Tests  682 passed (682)`.

---

## Review gate (human)

Reload the interface after the build, open a demo with narration and check:

1. A scene whose voice the chat set shows `voice <name>` and the name in its Voice field; the field offers your server's voices (if your TTS server lists them).
2. **Redo audio** on one scene: only that scene says `new` in the output, the player plays the new clip, and Run & preview shows record and later stages out of date.
3. **Rewrite narration…** with an instruction, then **Write caption…**: the narration and the caption change in the card and nothing is rendered.
