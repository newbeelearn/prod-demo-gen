# prd-demo-gen — P2-6a (fix: saving a scene voice, and two tests)

**Scope:** a fix on top of P2-6. Nothing new in the pipeline.

**What changes:**

1. After you pick a voice in a scene card, the card has unsaved edits. Until now every button in the audio row turned grey and the only way out was **Save** at the bottom of the card. Now **Redo audio** reads **Save and redo audio**: it saves the card, then remakes that scene's audio. A line under the row says the changes are unsaved. **Rewrite narration…** and **Write caption…** still wait for Save or Undo changes, because they rewrite the text you are editing.
2. The `GET /api/voices` server test pointed at the default `tts.baseURL`. On a machine with Kokoro running there it got the real voices and failed. It now gives the demo a speech server address where nothing answers.
3. The browser test for voices and the whole Scenes tab are given as full files. Your copies differed from P2-6 (your test used `page.$$eval('#pdg-voices > option', ...)` at line 158), so a Find would not match. Replacing the files brings them back in line with the reference.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. This plan was checked by applying every change, in order, to a clean clone with P2-6 applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: voices test that ignores the local speech server

**Context:** The test starts a server on a free port, closes it, and writes a `demo.config.json` for demo-a whose `tts.baseURL` points there. It removes the file afterwards.
**Target Files:** `tests/ui-server.test.ts`

**Change 1:** `tests/ui-server.test.ts`
Identifier: the block that starts near line 167 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
describe('GET /api/voices', () => {
  it('answers an empty list with a reason when the speech server has none', async () => {
    const res = await request('GET', '/api/voices?demo=demo-a');
    expect(res.status).toBe(200);
    expect(res.json().voices).toEqual([]);
    expect(res.json().error).toContain('type the voice name yourself');
  });
});
```
Replace with:
```ts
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
```

**Verify:** `npx vitest run tests/ui-server.test.ts` ends with `Tests  10 passed (10)`, also with Kokoro running.

---

## Prompt 2: Save and redo audio in the scene card

**Context:** `SceneActions` now gets `busy` (a job runs or the card is saving), `dirty` and `saveFirst`. `saveFirst` saves the card and answers the scene id, or null when the save failed. The browser test picks a voice, checks that Rewrite narration… is disabled and Save is enabled, then uses Save and redo audio. The older Save click uses `exact: true`, because "Save and redo audio" contains "Save".
**Target Files:** `ui/src/components/ScenesTab.tsx`, `tests/ui-browser.test.ts`

**Change 1:** `ui/src/components/ScenesTab.tsx`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```
import { useEffect, useState } from 'preact/hooks';
import { api, type SceneEntry } from '../api';
import { sceneChange } from '../lib/format';
import { setDetail, setTab, showError, showInfo, startJob, useApp } from '../store';

interface Draft {
  id: string;
  narration: string;
  caption: string;
  tts: string;
  voice: string;
  padMs: string;
  offsetMs: string;
  ai: string;
}

function draftOf(scene: SceneEntry): Draft {
  const f = scene.fields;
  return {
    id: scene.id,
    narration: f?.narration ?? '',
    caption: f?.caption ?? '',
    tts: f?.tts ?? '',
    voice: f?.voice ?? '',
    padMs: f?.padMs === undefined ? '' : String(f.padMs),
    offsetMs: f?.offsetMs === undefined ? '' : String(f.offsetMs),
    ai: f?.ai ?? '',
  };
}

// Work on the audio and the text of one narrated scene; each button starts a job, and nothing is rendered.
// With unsaved edits (a new voice, say) Redo audio saves them first; the text actions wait for Save or Undo.
function SceneActions(props: {
  demo: string;
  id: string;
  clip: string | null;
  busy: boolean;
  dirty: boolean;
  saveFirst: () => Promise<string | null>;
}) {
  const { demo, id, clip, busy, dirty, saveFirst } = props;
  const disabled = busy || dirty;
  const why = dirty ? 'Save or undo your changes first' : busy ? 'A job is running for this demo' : undefined;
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
        <button
          type="button"
          class="small"
          disabled={busy}
          title={busy ? why : undefined}
          onClick={async () => {
            const target = dirty ? await saveFirst() : id;
            if (target !== null) void startJob('run', { demo, to: 'synthesize', redoAudio: [target] });
          }}
        >
          {dirty ? 'Save and redo audio' : 'Redo audio'}
        </button>
        <button type="button" class="small" disabled={disabled} title={why} onClick={() => setMode('narration')}>
          Rewrite narration…
        </button>
        <button type="button" class="small" disabled={disabled} title={why} onClick={() => setMode('caption')}>
          Write caption…
        </button>
      </div>
      {dirty && <p class="muted">Unsaved changes: Save them below (or use Save and redo audio), or Undo changes.</p>}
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
  const original = draftOf(scene);
  const dirty = JSON.stringify(draft) !== JSON.stringify(original);
  const field = (key: keyof Draft) => ({
    value: draft[key],
    disabled: locked || saving,
    onInput: (e: Event) => setDraft({ ...draft, [key]: (e.currentTarget as HTMLInputElement).value }),
  });

  if (!scene.editable || scene.fields === null) {
    return (
      <article class="scene" id={`scene-${scene.id}`}>
        <h3>{scene.id}</h3>
        <p class="muted">{scene.reason}</p>
        <button type="button" onClick={() => setTab('spec')}>
          Edit in the spec
        </button>
      </article>
    );
  }

  const send = async (change: Record<string, unknown>, message: string): Promise<boolean> => {
    setSaving(true);
    try {
      const { detail } = await api.editScene(demo, scene.id, change);
      setDetail(detail);
      showInfo(message);
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Saves the draft; answers the scene id after saving, or null when nothing was saved.
  const saveDraft = async (): Promise<string | null> => {
    const { change, error } = sceneChange(scene.fields!, draft);
    if (error !== null) {
      showError(error);
      return null;
    }
    if (Object.keys(change).length === 0) return scene.id;
    return (await send(change, `scene ${scene.id} saved`)) ? draft.id.trim() || scene.id : null;
  };

  const save = (): void => {
    void saveDraft();
  };

  return (
    <article class="scene" id={`scene-${scene.id}`}>
      <div class="scene-head">
        <input class="scene-id" aria-label="Scene id" {...field('id')} />
        <span class="muted">line {scene.line}</span>
        {scene.fields.voice !== undefined && <span class="badge">voice {scene.fields.voice}</span>}
      </div>
      <label>
        Narration <span class="muted">(empty: silent scene)</span>
        <textarea rows={2} {...field('narration')} />
      </label>
      <div class="grid">
        <label>
          Caption <span class="muted">(when it differs)</span>
          <input {...field('caption')} />
        </label>
        <label>
          Spoken text <span class="muted">(tts)</span>
          <input {...field('tts')} />
        </label>
        <label>
          Voice <span class="muted">(when it differs)</span>
          <input list="pdg-voices" {...field('voice')} />
        </label>
        <label>
          Pause after, ms
          <input inputMode="numeric" {...field('padMs')} />
        </label>
        <label>
          Delay before, ms
          <input inputMode="numeric" {...field('offsetMs')} />
        </label>
      </div>
      <label>
        Hint for the AI
        <input {...field('ai')} />
      </label>
      {scene.fields.narration !== null && (
        <SceneActions
          demo={demo}
          id={scene.id}
          clip={clip}
          busy={locked || saving}
          dirty={dirty}
          saveFirst={saveDraft}
        />
      )}
      <div class="row">
        <button type="button" disabled={!dirty || locked || saving} onClick={save}>
          Save
        </button>
        <button type="button" class="link" disabled={!dirty || saving} onClick={() => setDraft(original)}>
          Undo changes
        </button>
        <span class="spacer" />
        <button
          type="button"
          class="danger"
          disabled={locked || saving}
          onClick={() => {
            if (window.confirm(`Remove the marker of scene ${scene.id}? Its steps join the scene before it.`)) {
              void send({ remove: true }, `scene ${scene.id} removed`);
            }
          }}
        >
          Remove marker
        </button>
      </div>
    </article>
  );
}

export function ScenesTab() {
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
    return (
      <div>
        <p class="error-text">{detail.parseError}</p>
        <button type="button" onClick={() => setTab('spec')}>
          Fix it in the spec
        </button>
      </div>
    );
  }
  const locked = current !== null && current.demo === detail.name;
  const scenes = new Map(detail.scenes.map((s) => [s.id, s]));
  return (
    <div class="scenes">
      {locked && <p class="muted">A {current!.command} job is running for this demo; editing is paused until it ends.</p>}
      {detail.scenes.length === 0 && (
        <p class="muted">
          No scene markers yet. Record steps under Record &amp; AI, then let the model propose scenes, or add markers in the spec.
        </p>
      )}
      {detail.items.map((item) => {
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
          <div class="step" title={item.text}>
            <span class="muted">{item.line}</span> {item.summary}
            {item.warning !== undefined && <span class="error-text"> {item.warning}</span>}
          </div>
        );
      })}
    </div>
  );
}
```

**Change 2:** `tests/ui-browser.test.ts`
Identifier: whole file
Instruction: replace the whole file with exactly this content.
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createUiServer, type UiServer } from '../src/ui/server';
import { parseChatExport } from '../ui/src/lib/chat';

// Drives the built interface (ui/dist) in Chromium against a real server and a temporary project.
// Build it first: npm run ui:build. Without ui/dist the test is skipped.
const dist = path.join(process.cwd(), 'ui', 'dist');
const built = fs.existsSync(path.join(dist, 'index.html'));

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  '  await demo.end();',
  '});',
  '',
].join('\n');

let root: string;
let ui: UiServer;
let browser: Browser;
let page: Page;
let llama: http.Server;
// the answers of the fake llama.cpp server, in order: text, tool calls or both
const answers: { content?: string; calls?: { name: string; args: unknown }[] }[] = [];
const llamaBodies: any[] = [];

async function startLlama(): Promise<string> {
  llama = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/audio/voices') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ voices: ['am_michael', 'bf_emma'] }));
      return;
    }
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      llamaBodies.push(JSON.parse(text));
      const a = answers.shift() ?? { content: 'no more answers' };
      const tool_calls = (a.calls ?? []).map((c, i) => ({ id: `call-${llamaBodies.length}-${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: a.content ?? null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((resolve) => llama.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(llama.address() as AddressInfo).port}/v1`;
}

describe.skipIf(!built)('the web interface', () => {
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-browser-'));
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
    const fake = await startLlama();
    fs.writeFileSync(path.join(root, 'pdg.config.json'), JSON.stringify({ ai: { narration: { baseURL: fake } }, tts: { baseURL: fake } }));
    ui = createUiServer({ root, cliPath: path.join(process.cwd(), 'bin', 'pdg.js'), staticDir: dist });
    const port = await ui.listen(0);
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/#/demo-a`);
  });

  afterAll(async () => {
    await browser?.close();
    await ui?.close();
    await new Promise<void>((resolve) => (llama === undefined ? resolve() : llama.close(() => resolve())));
  });

  it('shows the demo and its scenes', async () => {
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Open the app.');
    expect(await page.getByRole('button', { name: 'demo-a' }).count()).toBe(1);
  });

  it('saves a scene into the spec', async () => {
    const card = page.locator('article#scene-intro');
    await card.locator('textarea').fill('Start the app.');
    await card.getByLabel('Pause after, ms').fill('500');
    await card.getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(() => fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8'), { timeout: 10000 })
      .toContain("await demo.scene('intro', 'Start the app.', { padMs: 500 });");
  });

  it('saves a setting into the demo config', async () => {
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.locator('#setting-padMs').fill('650');
    await page.getByRole('button', { name: 'Save' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    await expect.poll(() => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).padMs : null), { timeout: 10000 }).toBe(650);
  });

  it('runs a job and shows its output', async () => {
    await page.getByRole('tab', { name: 'Run & preview' }).click();
    await page.getByRole('button', { name: 'Lint' }).click();
    await expect.poll(() => page.locator('.joblog-body pre').first().textContent(), { timeout: 30000 }).toContain('narration.json not found');
    await expect.poll(() => page.locator('.notice.error').textContent(), { timeout: 10000 }).toContain('lint failed');
  });

  it('shows which pipeline stages are out of date', async () => {
    await expect.poll(() => page.locator('table.status tr').count(), { timeout: 10000 }).toBe(6);
    expect(await page.locator('table.status tr').first().textContent()).toContain('collectnot runnever run');
    expect(await page.getByRole('button', { name: 'Run up to synthesize' }).count()).toBe(1);
  });

  it('follows changes made outside the interface', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
    const file = path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Start the app.', 'Changed in the editor.'));
    await expect.poll(() => page.locator('article#scene-intro textarea').inputValue(), { timeout: 10000 }).toBe('Changed in the editor.');
  });

  it('chats with the model, and its change lands in the spec', async () => {
    answers.push({ calls: [{ name: 'set_caption', args: { scene: 'intro', caption: 'Hello there' } }] }, { content: 'The caption of intro is now "Hello there".' });
    await page.getByRole('button', { name: '« Chat' }).click();
    await page.getByLabel('Message').fill('caption of intro: Hello there');
    await page.getByLabel('Message').press('Enter');
    await expect.poll(() => page.locator('.chat-msg.assistant .chat-text').last().textContent(), { timeout: 30000 }).toBe('The caption of intro is now "Hello there".');
    expect(await page.locator('.chat-call').first().textContent()).toContain('Set the caption of intro: "Hello there"');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("caption: 'Hello there'");
    expect(llamaBodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('asks before rendering, and keeps the chat after a reload', async () => {
    answers.push({ content: 'I can render a draft.', calls: [{ name: 'run_demo', args: { draft: true } }] }, { content: 'OK, no draft then.' });
    await page.getByLabel('Message').fill('render a draft');
    await page.getByLabel('Message').press('Enter');
    const approval = page.getByRole('group', { name: 'Waiting for your approval' });
    await expect.poll(() => approval.textContent(), { timeout: 10000 }).toContain('Render a quick draft video');
    await approval.getByRole('button', { name: "Don't" }).click();
    await expect.poll(() => page.locator('.chat-msg.assistant .chat-text').last().textContent(), { timeout: 10000 }).toBe('OK, no draft then.');
    expect(ui.runner.list().filter((j) => j.command === 'run')).toEqual([]);

    await page.reload();
    await expect.poll(() => page.locator('.chat-msg.user').count(), { timeout: 10000 }).toBe(2);
    expect(await page.locator('.chat-call.failed').textContent()).toContain('Render a quick draft video');
  });

  it('exports the chat and imports a chat file', async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export' }).click();
    const file = await (await download).path();
    const exported = parseChatExport(fs.readFileSync(file, 'utf8'));
    expect(exported.demo).toBe('demo-a');
    expect(exported.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['caption of intro: Hello there', 'render a draft']);

    const other = path.join(root, 'other-chat.json');
    fs.writeFileSync(other, JSON.stringify({ ...exported, messages: [{ role: 'user', content: 'from another machine' }] }));
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByLabel('Import a chat file').setInputFiles(other);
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
    expect(await card.getByRole('button', { name: 'Rewrite narration…' }).isDisabled()).toBe(true);
    expect(await card.getByRole('button', { name: 'Save', exact: true }).isEnabled()).toBe(true);
    await card.getByRole('button', { name: 'Save and redo audio' }).click();
    await expect.poll(() => page.locator('article#scene-intro .badge').textContent(), { timeout: 10000 }).toBe('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    await expect
      .poll(() => ui.runner.list().find((j) => j.command === 'run')?.argv, { timeout: 10000 })
      .toEqual(['run', 'demo-a', '--to=synthesize', '--redo-audio=intro']);
  });
});
```

**Verify:** `(cd ui && npx tsc --noEmit)` prints nothing. `npm run ui:build` ends with a line that starts with `✓ built in`. `npx vitest run tests/ui-browser.test.ts` ends with `Tests  10 passed (10)`.

---

## Prompt 3: documentation

**Context:** One sentence about the new button.
**Target Files:** `docs/ui.md`

**Change 1:** `docs/ui.md`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, voice, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A scene with its own voice shows it next to its line number. A narrated scene has a row for its audio and text: the player plays its current clip, **Redo audio** makes the clip again even if nothing changed (`pdg run --to synthesize --redo-audio <id>`), **Rewrite narration…** and **Write caption…** take an optional instruction (`pdg narrate --regenerate <id> --instruction ...`, with `--caption` for the caption). These run as jobs and never render; the status in Run & preview then shows what is out of date. Save or undo your edits in the card first. The Voice field, and `tts.voice` in Settings, suggest the voices your speech server lists (`GET <tts.baseURL>/audio/voices`, as Kokoro-FastAPI offers); without such a list, type the name. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
```
Replace with:
```markdown

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, voice, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A scene with its own voice shows it next to its line number. A narrated scene has a row for its audio and text: the player plays its current clip, **Redo audio** makes the clip again even if nothing changed (`pdg run --to synthesize --redo-audio <id>`), **Rewrite narration…** and **Write caption…** take an optional instruction (`pdg narrate --regenerate <id> --instruction ...`, with `--caption` for the caption). These run as jobs and never render; the status in Run & preview then shows what is out of date. With unsaved edits in the card (a new voice, say) the button reads **Save and redo audio** and saves them first; the two text actions wait until you Save or Undo changes. The Voice field, and `tts.voice` in Settings, suggest the voices your speech server lists (`GET <tts.baseURL>/audio/voices`, as Kokoro-FastAPI offers); without such a list, type the name. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
```

**Verify:** `grep -c "Save and redo audio" docs/ui.md` prints `1`. `npm run check` shows no failed test; the total is the same as before this plan (this plan adds no tests).

---

## Review gate (human)

Reload the interface after the build, then in a narrated scene:

1. Pick a voice from the list. The row shows **Save and redo audio** and the line "Unsaved changes…"; **Save** at the bottom is enabled.
2. Click **Save and redo audio**. The `voice <name>` label appears, a job remakes only that scene's audio, and the player plays the new voice.
3. Pick another voice and click **Save** instead. The label changes and no job starts.
