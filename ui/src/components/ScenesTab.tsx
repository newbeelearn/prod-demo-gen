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
