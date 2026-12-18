import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type StageStatus } from '../api';
import { duration, jobTitle } from '../lib/format';
import { selectDemo, setUiOption, setView, showError, startJob, toggleLog, useApp } from '../store';
import { ChevronDownIcon, GearIcon, MoonIcon, PlayIcon, SunIcon } from './Icons';
import { useDismiss } from './useDismiss';

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render', 'outputs'];
const STATE_LABEL = { done: 'up to date', stale: 'out of date', 'not-run': 'not run' } as const;

// The stages of `pdg run` and whether each is up to date; a stage that is not runs the pipeline up to it.
function Pipeline({ demo, busy }: { demo: string; busy: boolean }) {
  const version = useApp((s) => s.previewVersion);
  const specHash = useApp((s) => s.detail?.fileHash);
  const configVersion = useApp((s) => s.configVersion);
  const [stages, setStages] = useState<StageStatus[] | null>(null);
  useEffect(() => {
    api.status(demo).then((r) => setStages(r.stages), showError);
  }, [demo, version, specHash, configVersion]);
  if (stages === null) return <span class="spacer" />;
  return (
    <ol class="pipeline" aria-label="Pipeline">
      {stages.map((s) => (
        <li key={s.stage}>
          {s.state === 'done' ? (
            <span class="stage done" title={`${s.stage}: up to date`}>
              {s.stage}
            </span>
          ) : (
            <button
              type="button"
              class={`stage ${s.state}`}
              disabled={busy}
              aria-label={`Run up to ${s.stage}`}
              title={`${s.stage}: ${STATE_LABEL[s.state]} (${s.reason}). Click to run up to ${s.stage}.`}
              onClick={() => void startJob('run', { demo, to: s.stage })}
            >
              {s.stage}
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

function JobPill() {
  const current = useApp((s) => s.current);
  const open = useApp((s) => s.logOpen);
  const [, tick] = useState(0);
  useEffect(() => {
    if (current === null) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [current?.id]);
  return (
    <button type="button" class={current !== null ? 'btn pill job-pill running' : 'btn pill job-pill'} aria-expanded={open} onClick={() => toggleLog()}>
      <span class="dot" />
      {current !== null ? `${jobTitle(current)} · ${duration(current.startedAt, null)}` : 'No job running'}
    </button>
  );
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} /> {label}
    </label>
  );
}

// `pdg run` with its options, and `pdg lint`.
function RenderMenu({ demo, busy }: { demo: string; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(true);
  const [mock, setMock] = useState(false);
  const [force, setForce] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const [headed, setHeaded] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const run = (): void => {
    setOpen(false);
    void startJob('run', {
      demo,
      draft: draft || undefined,
      mock: mock || undefined,
      force: force || undefined,
      narrate: narrate || undefined,
      headed: headed || undefined,
      from: from === '' ? undefined : from,
      to: to === '' ? undefined : to,
    });
  };
  return (
    <div class="split" ref={box}>
      <button type="button" class="btn primary" disabled={busy} onClick={run}>
        <PlayIcon />
        {draft ? 'Render draft' : 'Render'}
      </button>
      <button type="button" class="btn primary caret" aria-label="Render options" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDownIcon />
      </button>
      {open && (
        <div class="popover" role="dialog" aria-label="Render options" style={{ right: 0, top: 40, width: 300 }}>
          <h3>Render options</h3>
          <Check label="Quick draft (faster, lower quality)" value={draft} onChange={setDraft} />
          <Check label="Mock voice (no speech server)" value={mock} onChange={setMock} />
          <Check label="Write narration first" value={narrate} onChange={setNarrate} />
          <Check label="Show the browser" value={headed} onChange={setHeaded} />
          <Check label="Re-run every stage" value={force} onChange={setForce} />
          <div class="row">
            <label class="field">
              From
              <select value={from} onChange={(e) => setFrom(e.currentTarget.value)}>
                <option value="">first changed stage</option>
                {STAGES.map((s) => (
                  <option value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label class="field">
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
            <button type="button" class="btn primary" style={{ flex: 1, justifyContent: 'center' }} disabled={busy} onClick={run}>
              Run
            </button>
            <button
              type="button"
              class="btn"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                void startJob('lint', { demo });
              }}
            >
              Lint
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const demos = useApp((s) => s.demos);
  const selected = useApp((s) => s.selected);
  const view = useApp((s) => s.view);
  const theme = useApp((s) => s.theme);
  const busy = useApp((s) => s.current !== null);
  const inDemo = selected !== null && view !== 'settings';
  return (
    <header class="topbar">
      <button type="button" class="logo" aria-label="All demos" title="All demos" onClick={() => void selectDemo(null)}>
        <PlayIcon />
      </button>
      {selected === null ? (
        <strong>pdg</strong>
      ) : (
        <select class="demo-select" aria-label="Demo" value={selected} onChange={(e) => void selectDemo(e.currentTarget.value)}>
          {demos.map((d) => (
            <option value={d.name}>{d.name}</option>
          ))}
        </select>
      )}
      {inDemo && (
        <div class="segmented" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'scenes'} onClick={() => setView('scenes')}>
            Scenes
          </button>
          <button type="button" aria-pressed={view === 'code'} onClick={() => setView('code')}>
            Code
          </button>
        </div>
      )}
      {inDemo ? <Pipeline demo={selected} busy={busy} /> : <span class="spacer" />}
      <JobPill />
      {inDemo && <RenderMenu demo={selected} busy={busy} />}
      <button
        type="button"
        class="btn icon"
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        onClick={() => setUiOption({ theme: theme === 'dark' ? 'light' : 'dark' })}
      >
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
      <button
        type="button"
        class={view === 'settings' ? 'btn icon on' : 'btn icon'}
        aria-label="Settings"
        title="Settings"
        onClick={() => setView(view === 'settings' ? 'scenes' : 'settings')}
      >
        <GearIcon />
      </button>
    </header>
  );
}
