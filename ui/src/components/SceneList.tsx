import { useRef, useState } from 'preact/hooks';
import type { SceneEntry } from '../api';
import { pickScene, seconds } from '../lib/format';
import { openAddScenes, selectScene, setNarrateOpen, setUiOption, startJob, useApp } from '../store';
import { PanelLeftIcon, PlusIcon, SparkleIcon } from './Icons';
import { useDismiss } from './useDismiss';

interface SceneRow {
  scene: SceneEntry;
  n: number;
  silent: boolean;
  durationMs: number | null;
  warnings: number;
}

function useRows(): SceneRow[] {
  const detail = useApp((s) => s.detail);
  const preview = useApp((s) => s.preview);
  if (detail === null) return [];
  return detail.scenes.map((scene, i) => ({
    scene,
    n: i + 1,
    silent: scene.fields !== null && scene.fields.narration === null,
    durationMs: preview?.durations?.scenes[scene.id]?.durationMs ?? null,
    warnings: (preview?.issues ?? []).filter((issue) => issue.scene === scene.id).length,
  }));
}

function AiMenu({ demo, busy }: { demo: string; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const run = (f: () => void) => () => {
    setOpen(false);
    f();
  };
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <button type="button" class="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>
        <SparkleIcon />
        AI
      </button>
      {open && (
        <div class="popover menu" role="menu" aria-label="AI" style={{ left: 0, top: 34 }}>
          <button type="button" role="menuitem" disabled={busy} onClick={run(() => void startJob('propose', { demo, dryRun: true }))}>
            Show a scene proposal
            <span>split the steps into scenes, change nothing</span>
          </button>
          <button type="button" role="menuitem" disabled={busy} onClick={run(() => void startJob('propose', { demo, apply: true }))}>
            Insert scene markers
            <span>propose and write the markers into the spec</span>
          </button>
          <button type="button" role="menuitem" onClick={run(() => setNarrateOpen(true))}>
            Write narration…
            <span>scenes with a hint and no narration, or the ones you pick</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function SceneList() {
  const detail = useApp((s) => s.detail);
  const open = useApp((s) => s.sceneListOpen);
  const chosen = useApp((s) => s.selectedScene);
  const busy = useApp((s) => s.current !== null);
  const rows = useRows();
  if (detail === null) return null;
  const current = pickScene(
    rows.map((r) => r.scene.id),
    chosen,
  );

  if (!open) {
    return (
      <nav class="rail left" aria-label="Scenes">
        <button type="button" class="btn icon ghost" aria-label="Show the scene list" title="Show the scene list" onClick={() => setUiOption({ sceneListOpen: true })}>
          <PanelLeftIcon />
        </button>
        <span class="sep" />
        {rows.map((r) => (
          <button
            type="button"
            key={r.scene.id}
            class="rail-num"
            aria-current={r.scene.id === current}
            aria-label={`Scene ${r.n}: ${r.scene.id}`}
            title={r.scene.id}
            onClick={() => selectScene(r.scene.id)}
          >
            {r.n}
            {r.warnings > 0 && <span class="flag" />}
          </button>
        ))}
        <button type="button" class="btn icon" aria-label="Add scenes" title="Add scenes" onClick={() => openAddScenes()}>
          <PlusIcon />
        </button>
      </nav>
    );
  }

  const total = rows.reduce((sum, r) => sum + (r.durationMs ?? 0), 0);
  return (
    <aside class="scene-panel" aria-label="Scenes">
      <div class="panel-head">
        <button type="button" class="btn icon small ghost" aria-label="Collapse the scene list" title="Collapse the scene list" onClick={() => setUiOption({ sceneListOpen: false })}>
          <PanelLeftIcon />
        </button>
        <h2>
          Scenes{' '}
          <span class="muted">
            {rows.length}
            {total > 0 ? ` · ${seconds(total)}` : ''}
          </span>
        </h2>
        <AiMenu demo={detail.name} busy={busy} />
        <button type="button" class="btn small" onClick={() => openAddScenes()}>
          <PlusIcon />
          Add
        </button>
      </div>
      {rows.length === 0 && (
        <p class="muted" style={{ padding: '0 14px' }}>
          No scenes yet. Add scenes, or record steps and let the AI menu insert scene markers.
        </p>
      )}
      <ol class="scene-items">
        {rows.map((r) => {
          const f = r.scene.fields;
          return (
            <li key={r.scene.id}>
              <button type="button" class="scene-item" aria-current={r.scene.id === current} onClick={() => selectScene(r.scene.id)}>
                <span class="scene-num">{r.n}</span>
                <span class="scene-text">
                  <span class="row">
                    <strong style={{ flex: 1 }}>{r.scene.id}</strong>
                    {r.durationMs !== null && <span class="muted" style={{ fontSize: 12 }}>{seconds(r.durationMs)}</span>}
                  </span>
                  <span class={r.silent ? 'scene-snippet silent' : 'scene-snippet'}>{f === null ? (r.scene.reason ?? '') : (f.narration ?? 'Silent scene')}</span>
                  {(f?.voice !== undefined || r.silent || r.warnings > 0 || !r.scene.editable) && (
                    <span class="row wrap" style={{ gap: 4 }}>
                      {f?.voice !== undefined && <span class="chip accent">voice {f.voice}</span>}
                      {r.silent && <span class="chip">silent</span>}
                      {r.warnings > 0 && <span class="chip warn">{r.warnings === 1 ? '1 warning' : `${r.warnings} warnings`}</span>}
                      {!r.scene.editable && <span class="chip warn">edit in code</span>}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
