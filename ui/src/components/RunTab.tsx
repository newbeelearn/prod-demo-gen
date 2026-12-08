import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type PreviewData, type StageStatus } from '../api';
import { showError, startJob, useApp } from '../store';

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'];

const STATE_LABEL = { done: 'up to date', stale: 'out of date', 'not-run': 'not run' } as const;

// Which stages would run again; refreshed after every job and every change of the spec or the settings.
function Status({ demo, busy }: { demo: string; busy: boolean }) {
  const version = useApp((s) => s.previewVersion);
  const specHash = useApp((s) => s.detail?.fileHash);
  const configVersion = useApp((s) => s.configVersion);
  const [stages, setStages] = useState<StageStatus[] | null>(null);
  useEffect(() => {
    api.status(demo).then((r) => setStages(r.stages), showError);
  }, [demo, version, specHash, configVersion]);
  if (stages === null) return null;
  return (
    <section class="card">
      <h3>Pipeline</h3>
      <table class="status">
        <tbody>
          {stages.map((s) => (
            <tr key={s.stage} class={s.state}>
              <td>{s.stage}</td>
              <td>{STATE_LABEL[s.state]}</td>
              <td class="muted">{s.reason}</td>
              <td>
                {s.state !== 'done' && (
                  <button type="button" class="small" disabled={busy} onClick={() => void startJob('run', { demo, to: s.stage })}>
                    Run up to {s.stage}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Preview({ demo }: { demo: string }) {
  const version = useApp((s) => s.previewVersion);
  const [preview, setPreview] = useState<PreviewData | null | undefined>(undefined);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    api.preview(demo).then((p) => setPreview(p.preview), showError);
  }, [demo, version]);

  if (preview === undefined) return <p class="muted">Loading…</p>;
  if (preview === null) return <p class="muted">Nothing to preview yet: run the demo once.</p>;
  const seek = (ms: number): void => {
    const v = video.current;
    if (v === null) return;
    v.currentTime = (ms + preview.syncOffsetMs) / 1000;
    void v.play();
  };
  return (
    <div class="preview">
      {preview.video !== null ? (
        <video ref={video} controls src={`${api.fileUrl(demo, preview.video)}?v=${version}`} />
      ) : (
        <p class="muted">No rendered video yet.</p>
      )}
      <h3>Warnings</h3>
      {preview.issues.length === 0 ? (
        <p class="muted">No lint warnings.</p>
      ) : (
        <ul class="warnings">
          {preview.issues.map((i) => (
            <li>
              [{i.code}] {i.scene}: {i.message}
            </li>
          ))}
        </ul>
      )}
      <h3>Scenes</h3>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Scene</th>
            <th>Narration</th>
            <th>Caption</th>
            <th>Audio</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {preview.narration.scenes.map((s) => {
            const audio = preview.durations?.scenes[s.id];
            const time = preview.timeline?.scenes.find((t) => t.id === s.id);
            return (
              <tr>
                <td>{s.order + 1}</td>
                <td>{s.id}</td>
                <td>{s.narration ?? <span class="muted">(silent)</span>}</td>
                <td>{s.narration === null ? '' : (s.caption ?? s.narration)}</td>
                <td>{audio !== undefined ? <audio controls preload="none" src={`${api.fileUrl(demo, audio.file)}?v=${version}`} /> : '-'}</td>
                <td>
                  {time === undefined ? (
                    '-'
                  ) : (
                    <button type="button" class="link" disabled={preview.video === null} onClick={() => seek(time.startMs)}>
                      ▶ {(time.startMs / 1000).toFixed(1)} s
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RunTab() {
  const detail = useApp((s) => s.detail);
  const busy = useApp((s) => s.current !== null);
  const [draft, setDraft] = useState(true);
  const [mock, setMock] = useState(false);
  const [force, setForce] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const [headed, setHeaded] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  if (detail === null) return <p class="muted">Loading…</p>;
  const demo = detail.name;
  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label class="check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.currentTarget.checked)} /> {label}
    </label>
  );
  return (
    <div class="run">
      <section class="card">
        <div class="row wrap">
          {check('quick draft', draft, setDraft)}
          {check('mock voice (no TTS server)', mock, setMock)}
          {check('narrate first', narrate, setNarrate)}
          {check('show the browser', headed, setHeaded)}
          {check('re-run every stage', force, setForce)}
          <label>
            From
            <select value={from} onChange={(e) => setFrom(e.currentTarget.value)}>
              <option value="">first changed stage</option>
              {STAGES.map((s) => (
                <option value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            To
            <select value={to} onChange={(e) => setTo(e.currentTarget.value)}>
              <option value="">render</option>
              {STAGES.map((s) => (
                <option value={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <div class="row">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void startJob('run', {
                demo,
                draft: draft || undefined,
                mock: mock || undefined,
                force: force || undefined,
                narrate: narrate || undefined,
                headed: headed || undefined,
                from: from === '' ? undefined : from,
                to: to === '' ? undefined : to,
              })
            }
          >
            Run
          </button>
          <button type="button" disabled={busy} onClick={() => void startJob('lint', { demo })}>
            Lint
          </button>
        </div>
      </section>
      <Status demo={demo} busy={busy} />
      <Preview demo={demo} />
    </div>
  );
}
