import { useState } from 'preact/hooks';
import { api, type DemoSummary } from '../api';
import { isKebab } from '../lib/format';
import { selectDemo, startJob, useApp } from '../store';
import { PlayIcon, PlusIcon } from './Icons';

function NewDemoForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('http://localhost:3000/');
  const busy = useApp((s) => s.current !== null);
  const valid = isKebab(name) && /^(https?|file):\/\/\S+$/.test(url);
  return (
    <form
      class="card new-demo"
      aria-label="New demo"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        void startJob('new', { demo: name, url }).then((job) => job !== null && onDone());
      }}
    >
      <label class="field">
        Name
        <input value={name} placeholder="my-demo" onInput={(e) => setName(e.currentTarget.value)} />
        <span class={name !== '' && !isKebab(name) ? 'error-text' : 'hint'}>lowercase letters, digits and dashes</span>
      </label>
      <label class="field">
        Start URL
        <input value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        <span class="hint">the page the recording starts on</span>
      </label>
      <div class="row" style={{ paddingBottom: 22 }}>
        <button type="submit" class="btn primary" disabled={!valid || busy}>
          Create
        </button>
        <button type="button" class="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function videoState(d: DemoSummary): { label: string; tone: string } {
  if (!d.hasSpec) return { label: 'No spec', tone: 'warn' };
  if (d.video === 'demo.mp4') return { label: 'Rendered', tone: 'ok' };
  if (d.video !== null) return { label: 'Draft video', tone: 'accent' };
  return { label: 'No video yet', tone: '' };
}

function DemoCard({ demo }: { demo: DemoSummary }) {
  const state = videoState(demo);
  return (
    <button type="button" class="demo-card" aria-label={demo.name} onClick={() => void selectDemo(demo.name)}>
      <div class="demo-thumb">
        {demo.video !== null ? <video muted preload="metadata" src={`${api.fileUrl(demo.name, demo.video)}#t=1`} /> : <PlayIcon size={28} />}
      </div>
      <div class="demo-card-body">
        <strong>{demo.name}</strong>
        <span class={`chip pill ${state.tone}`}>{state.label}</span>
      </div>
    </button>
  );
}

export function Home() {
  const demos = useApp((s) => s.demos);
  const [adding, setAdding] = useState(false);
  return (
    <main class="home">
      <div class="home-inner">
        <div class="row wrap" style={{ alignItems: 'flex-end', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <h1>Demos</h1>
            <p class="muted" style={{ margin: '6px 0 0' }}>
              Each demo is a spec in <code>demos/&lt;name&gt;/</code>. Open one to edit its scenes, preview and render.
            </p>
          </div>
          <button type="button" class="btn primary" onClick={() => setAdding(!adding)}>
            <PlusIcon />
            New demo
          </button>
        </div>
        {adding && <NewDemoForm onDone={() => setAdding(false)} />}
        {demos.length === 0 && !adding && <p class="muted">No demos yet. Create one to start.</p>}
        <div class="demo-grid">
          {demos.map((d) => (
            <DemoCard key={d.name} demo={d} />
          ))}
        </div>
      </div>
    </main>
  );
}
