import { useState } from 'preact/hooks';
import { api, type SceneEntry } from '../api';
import { sceneChange } from '../lib/format';
import { setDetail, setTab, showError, showInfo, useApp } from '../store';

interface Draft {
  id: string;
  narration: string;
  caption: string;
  tts: string;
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
    padMs: f?.padMs === undefined ? '' : String(f.padMs),
    offsetMs: f?.offsetMs === undefined ? '' : String(f.offsetMs),
    ai: f?.ai ?? '',
  };
}

function SceneCard({ demo, scene, locked }: { demo: string; scene: SceneEntry; locked: boolean }) {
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

  const send = async (change: Record<string, unknown>, message: string): Promise<void> => {
    setSaving(true);
    try {
      const { detail } = await api.editScene(demo, scene.id, change);
      setDetail(detail);
      showInfo(message);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const save = (): void => {
    const { change, error } = sceneChange(scene.fields!, draft);
    if (error !== null) return showError(error);
    if (Object.keys(change).length === 0) return;
    void send(change, `scene ${scene.id} saved`);
  };

  return (
    <article class="scene" id={`scene-${scene.id}`}>
      <div class="scene-head">
        <input class="scene-id" aria-label="Scene id" {...field('id')} />
        <span class="muted">line {scene.line}</span>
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
          return <SceneCard key={`${scene.id}:${JSON.stringify(scene.fields)}`} demo={detail.name} scene={scene} locked={locked} />;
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
