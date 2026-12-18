import { useRef, useState } from 'preact/hooks';
import { api, type DemoDetail, type OutlineItem, type PreviewData, type SceneEntry } from '../api';
import { pickScene, sceneChange, seconds, stepKind, stepsByScene } from '../lib/format';
import { openAddScenes, selectScene, setDetail, setView, showError, showInfo, startJob, useApp } from '../store';
import { ChevronRightIcon, PlayIcon, SparkleIcon } from './Icons';
import { OutputsCard } from './OutputsCard';

interface Draft {
  id: string;
  narration: string;
  caption: string;
  tts: string;
  voice: string;
  padMs: string;
  offsetMs: string;
  ai: string;
  zoom: boolean;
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
    zoom: f?.zoom !== false,
  };
}

const KIND_LABEL = { open: 'Open', click: 'Do', type: 'Type', check: 'Check', wait: 'Wait', code: 'Code' } as const;
const KIND_TONE = { open: 'accent', click: 'accent', type: 'accent', check: 'ok', wait: '', code: '' } as const;

// The video of the last run, a timeline of its scenes (click to jump there) and the lint warnings.
function Preview({ demo, preview, current }: { demo: string; preview: PreviewData | null | undefined; current: string | null }) {
  const version = useApp((s) => s.previewVersion);
  const video = useRef<HTMLVideoElement>(null);
  if (preview === undefined) return null;
  if (preview === null) {
    return (
      <section class="card preview" aria-label="Preview">
        <div class="no-video">Nothing to preview yet: render the demo once.</div>
        <div class="preview-side">
          <h3>Timeline</h3>
          <span>The scenes appear here after the first run.</span>
        </div>
      </section>
    );
  }
  const timeline = preview.timeline?.scenes ?? [];
  const narrated = new Set(preview.narration.scenes.filter((s) => s.narration !== null).map((s) => s.id));
  const jump = (id: string, startMs: number): void => {
    selectScene(id);
    const v = video.current;
    if (v === null) return;
    v.currentTime = (startMs + preview.syncOffsetMs) / 1000;
    void v.play();
  };
  return (
    <section class="card preview" aria-label="Preview">
      {preview.video !== null ? (
        <video ref={video} controls src={`${api.fileUrl(demo, preview.video)}?v=${version}`} />
      ) : (
        <div class="no-video">No rendered video yet.</div>
      )}
      <div class="preview-side">
        <h3>Timeline</h3>
        {timeline.length === 0 ? (
          <span>No timeline yet: render the demo to see its scenes.</span>
        ) : (
          <div class="timeline" role="group" aria-label="Timeline">
            {timeline.map((t) => (
              <button
                type="button"
                key={t.id}
                class={narrated.has(t.id) ? '' : 'silent'}
                style={{ flex: Math.max(1, t.endMs - t.startMs) }}
                aria-current={t.id === current}
                title={`${t.id}: ${seconds(t.startMs)}`}
                onClick={() => jump(t.id, t.startMs)}
              >
                {t.id}
              </button>
            ))}
          </div>
        )}
        {preview.issues.length === 0 ? (
          <span>No lint warnings.</span>
        ) : (
          <ul class="warnings" aria-label="Lint warnings">
            {preview.issues.map((i) => (
              <li>
                {i.scene}: {i.message} <span class="muted">[{i.code}]</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// The clip of a narrated scene, and the jobs that remake its audio or rewrite its text. Nothing is rendered.
// With unsaved edits (a new voice, say) Redo audio saves them first; the text actions wait for Save or Undo.
function AudioPanel(props: {
  demo: string;
  id: string;
  clip: { file: string; durationMs: number } | null;
  voice: string | undefined;
  busy: boolean;
  dirty: boolean;
  saveFirst: () => Promise<string | null>;
}) {
  const { demo, id, clip, voice, busy, dirty, saveFirst } = props;
  const version = useApp((s) => s.previewVersion);
  const [mode, setMode] = useState<'narration' | 'caption' | null>(null);
  const [instruction, setInstruction] = useState('');
  const disabled = busy || dirty;
  const why = dirty ? 'Save or undo your changes first' : busy ? 'A job is running for this demo' : undefined;
  const run = (): void => {
    const text = instruction.trim();
    void startJob('narrate', { demo, regenerate: [id], ...(text !== '' ? { instruction: text } : {}), ...(mode === 'caption' ? { caption: true } : {}) });
    setMode(null);
    setInstruction('');
  };
  return (
    <>
      <div class="audio" role="group" aria-label="Audio">
        <div class="audio-main">
          {clip !== null ? (
            <audio controls preload="none" aria-label={`Audio of ${id}`} src={`${api.fileUrl(demo, clip.file)}?v=${version}`} />
          ) : (
            <span class="no-audio">No audio yet</span>
          )}
          {clip !== null && <span class="muted" style={{ fontSize: 12 }}>{seconds(clip.durationMs)}</span>}
          <span class="chip accent pill">{voice !== undefined ? `voice ${voice}` : 'demo voice'}</span>
        </div>
        <div class="audio-actions">
          <button
            type="button"
            class="btn"
            disabled={busy}
            title={busy ? why : undefined}
            onClick={async () => {
              const target = dirty ? await saveFirst() : id;
              if (target !== null) void startJob('run', { demo, to: 'synthesize', redoAudio: [target] });
            }}
          >
            {dirty ? 'Save and redo audio' : 'Redo audio'}
          </button>
          <button type="button" class="btn" disabled={disabled} title={why} onClick={() => setMode('narration')}>
            <SparkleIcon />
            Rewrite narration…
          </button>
          <button type="button" class="btn" disabled={disabled} title={why} onClick={() => setMode('caption')}>
            <SparkleIcon />
            Write caption…
          </button>
        </div>
      </div>
      {mode !== null && (
        <div class="instruction">
          <input
            aria-label="Instruction"
            placeholder={mode === 'caption' ? 'What the caption should be like (optional)' : 'What to change, e.g. "shorter, mention the export" (optional)'}
            value={instruction}
            onInput={(e) => setInstruction(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') run();
            }}
          />
          <button type="button" class="btn primary" disabled={disabled} onClick={run}>
            {mode === 'caption' ? 'Write caption' : 'Rewrite'}
          </button>
          <button type="button" class="btn" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
}

// Redo steps and Add scene after wait, like the audio actions, while the card has unsaved edits or a job runs for the demo.
function Steps(props: { id: string; steps: OutlineItem[]; before: OutlineItem[]; hint: string | undefined; locked: boolean; dirty: boolean }) {
  const { id, steps, before, hint, locked, dirty } = props;
  const why = dirty ? 'Save or undo your changes first' : locked ? 'A job is running for this demo' : undefined;
  const row = (item: OutlineItem) => {
    const kind = stepKind(item.summary, item.text);
    return (
      <div class="step" key={item.index} title={item.text}>
        <span class={`chip ${KIND_TONE[kind]}`}>{KIND_LABEL[kind]}</span>
        <span class="text">
          {item.summary}
          {item.warning !== undefined && <span class="warn"> {item.warning}</span>}
        </span>
        <span class="mono muted">L{item.line}</span>
      </div>
    );
  };
  return (
    <section class="steps" aria-label="Recorded steps">
      <div class="row wrap">
        <h3 style={{ flex: 1, margin: 0 }}>
          Recorded steps <span class="muted">{steps.length}</span>
        </h3>
        <button
          type="button"
          class="btn small"
          disabled={why !== undefined}
          title={why}
          onClick={() => openAddScenes({ mode: 'ai', placement: { kind: 'replace', scene: id }, goals: hint ?? '' })}
        >
          Redo steps…
        </button>
        <button type="button" class="btn small" disabled={why !== undefined} title={why} onClick={() => openAddScenes({ mode: 'ai', placement: { kind: 'after', scene: id } })}>
          Add scene after…
        </button>
      </div>
      {before.length > 0 && (
        <>
          <span class="muted" style={{ fontSize: 12 }}>
            Before the first scene
          </span>
          {before.map(row)}
          <span class="muted" style={{ fontSize: 12 }}>
            This scene
          </span>
        </>
      )}
      {steps.length === 0 && <span class="muted">No steps: the scene shows the page as the scene before it left it.</span>}
      {steps.map(row)}
    </section>
  );
}

function SceneCard(props: {
  detail: DemoDetail;
  scene: SceneEntry;
  n: number;
  locked: boolean;
  clip: { file: string; durationMs: number } | null;
  steps: OutlineItem[];
  before: OutlineItem[];
}) {
  const { detail, scene, n, locked, clip, steps, before } = props;
  const demo = detail.name;
  const [draft, setDraft] = useState<Draft>(draftOf(scene));
  const [saving, setSaving] = useState(false);
  const f = scene.fields;
  const [more, setMore] = useState(f !== null && (f.tts !== undefined || f.voice !== undefined || f.padMs !== undefined || f.offsetMs !== undefined || f.ai !== undefined || f.zoom === false));
  const original = draftOf(scene);
  const dirty = JSON.stringify(draft) !== JSON.stringify(original);

  if (!scene.editable || f === null) {
    return (
      <section class="card editor" aria-label={`Scene ${scene.id}`} id={`scene-${scene.id}`}>
        <div class="editor-head">
          <span class="eyebrow">Scene {n}</span>
          <h2>{scene.id}</h2>
          <span class="muted">line {scene.line}</span>
        </div>
        <p class="muted">{scene.reason}</p>
        <button type="button" class="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setView('code')}>
          Edit in code
        </button>
        <Steps id={scene.id} steps={steps} before={before} hint={undefined} locked={locked} dirty={false} />
      </section>
    );
  }

  const field = (key: Exclude<keyof Draft, 'zoom'>) => ({
    value: draft[key],
    disabled: locked || saving,
    onInput: (e: Event) => setDraft({ ...draft, [key]: (e.currentTarget as HTMLInputElement).value }),
  });

  const send = async (change: Record<string, unknown>, message: string): Promise<boolean> => {
    setSaving(true);
    try {
      const { detail: next } = await api.editScene(demo, scene.id, change);
      setDetail(next);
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
    const { change, error } = sceneChange(f, draft);
    if (error !== null) {
      showError(error);
      return null;
    }
    if (Object.keys(change).length === 0) return scene.id;
    const id = draft.id.trim() || scene.id;
    if (!(await send(change, `scene ${scene.id} saved`))) return null;
    if (id !== scene.id) selectScene(id);
    return id;
  };

  const moreSummary = [f.voice !== undefined ? `voice ${f.voice}` : null, f.padMs !== undefined ? `pause ${f.padMs} ms` : null, f.ai !== undefined ? 'AI hint' : null, f.zoom === false ? 'no zoom' : null]
    .filter((x) => x !== null)
    .join(' · ');

  return (
    <section class="card editor" aria-label={`Scene ${scene.id}`} id={`scene-${scene.id}`}>
      <div class="editor-head">
        <span class="eyebrow">Scene {n}</span>
        <input class="scene-id" aria-label="Scene id" {...field('id')} />
        <span class="muted">line {scene.line}</span>
        <span class="spacer" />
        <button type="button" class="link" onClick={() => setView('code')}>
          Open in code
        </button>
        <button
          type="button"
          class="btn danger"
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

      <label class="field">
        Narration
        <textarea class="narration" rows={3} {...field('narration')} />
        <span class="hint">Leave empty for a silent scene.</span>
      </label>

      {f.narration !== null && (
        <AudioPanel demo={demo} id={scene.id} clip={clip} voice={f.voice} busy={locked || saving} dirty={dirty} saveFirst={saveDraft} />
      )}

      <label class="field">
        <span>
          Caption <span class="hint">shown on screen; empty uses the narration</span>
        </span>
        <input {...field('caption')} />
      </label>

      <button type="button" class="disclosure" aria-expanded={more} onClick={() => setMore(!more)}>
        <ChevronRightIcon />
        Voice, timing and AI hint
        {moreSummary !== '' && <span class="muted" style={{ fontWeight: 400 }}>· {moreSummary}</span>}
      </button>
      {more && (
        <div class="more-grid">
          <label class="field">
            <span>
              Spoken text <span class="hint">when the speech should differ</span>
            </span>
            <input placeholder="same as the narration" {...field('tts')} />
          </label>
          <label class="field">
            <span>
              Voice <span class="hint">when it differs from the demo's</span>
            </span>
            <input list="pdg-voices" placeholder="the demo's voice" {...field('voice')} />
          </label>
          <label class="field">
            Delay before (ms)
            <input inputMode="numeric" placeholder="inherited" {...field('offsetMs')} />
          </label>
          <label class="field">
            Pause after (ms)
            <input inputMode="numeric" placeholder="inherited" {...field('padMs')} />
          </label>
          <label class="field wide">
            Hint for the AI
            <input placeholder="what this scene should get across" {...field('ai')} />
          </label>
          <label class="check field wide">
            <input
              type="checkbox"
              checked={draft.zoom}
              disabled={locked || saving}
              onChange={(e) => setDraft({ ...draft, zoom: e.currentTarget.checked })}
            />{' '}
            Zoom in on the actions of this scene <span class="hint">when camera.auto is on in the settings</span>
          </label>
        </div>
      )}

      <Steps id={scene.id} steps={steps} before={before} hint={f.ai} locked={locked || saving} dirty={dirty} />

      {dirty && (
        <div class="save-bar" role="group" aria-label="Unsaved changes">
          Unsaved changes to {scene.id}
          <button type="button" class="btn ghost" disabled={saving} onClick={() => setDraft(original)}>
            Undo
          </button>
          <button type="button" class="btn primary" disabled={locked || saving} onClick={() => void saveDraft()}>
            Save
          </button>
        </div>
      )}
    </section>
  );
}

export function SceneEditor() {
  const detail = useApp((s) => s.detail);
  const current = useApp((s) => s.current);
  const preview = useApp((s) => s.preview);
  const chosen = useApp((s) => s.selectedScene);
  if (detail === null) {
    return (
      <main class="center">
        <p class="muted">Loading…</p>
      </main>
    );
  }
  const locked = current !== null && current.demo === detail.name;
  const id = pickScene(
    detail.scenes.map((s) => s.id),
    chosen,
  );
  const index = detail.scenes.findIndex((s) => s.id === id);
  const scene = index >= 0 ? detail.scenes[index] : null;
  const { before, scenes } = stepsByScene(detail.items);
  const clip = scene === null ? null : (preview?.durations?.scenes[scene.id] ?? null);

  return (
    <main class="center">
      {detail.parseError !== null && (
        <div class="banner error" role="alert">
          <span style={{ flex: 1 }}>{detail.parseError}</span>
          <button type="button" class="btn" onClick={() => setView('code')}>
            Fix it in code
          </button>
        </div>
      )}
      {locked && <div class="locked">A {current.command} job is running for this demo; editing is paused until it ends.</div>}
      <Preview demo={detail.name} preview={preview} current={id} />
      {scene === null ? (
        detail.parseError === null && (
          <section class="card editor">
            <h2>No scenes yet</h2>
            <p class="muted" style={{ margin: 0 }}>
              Describe what should happen and let the AI record it, or record the steps yourself.
            </p>
            <button type="button" class="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => openAddScenes()}>
              <PlayIcon />
              Add scenes
            </button>
          </section>
        )
      ) : (
        <SceneCard
          key={`${scene.id}:${JSON.stringify(scene.fields)}`}
          detail={detail}
          scene={scene}
          n={index + 1}
          locked={locked}
          clip={clip}
          steps={scenes.get(scene.id) ?? []}
          before={index === 0 ? before : []}
        />
      )}
      <OutputsCard demo={detail.name} locked={locked} />
    </main>
  );
}
