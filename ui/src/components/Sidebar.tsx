import { useState } from 'preact/hooks';
import { isKebab } from '../lib/format';
import { selectDemo, setTab, startJob, useApp } from '../store';

function NewDemoForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('http://localhost:3000/');
  const busy = useApp((s) => s.current !== null);
  const valid = isKebab(name) && /^(https?|file):\/\/\S+$/.test(url);
  return (
    <form
      class="new-demo"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        void startJob('new', { demo: name, url }).then((job) => job !== null && onDone());
      }}
    >
      <label>
        Name
        <input value={name} placeholder="my-demo" onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <label>
        Start URL
        <input value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
      </label>
      {name !== '' && !isKebab(name) && <p class="error-text">Use kebab-case: lowercase letters, digits and dashes.</p>}
      <div class="row">
        <button type="submit" disabled={!valid || busy}>
          Create
        </button>
        <button type="button" class="link" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Sidebar() {
  const demos = useApp((s) => s.demos);
  const selected = useApp((s) => s.selected);
  const detail = useApp((s) => s.detail);
  const [adding, setAdding] = useState(false);
  return (
    <nav class="sidebar" aria-label="Demos">
      <div class="sidebar-head">
        <h2>Demos</h2>
        <button type="button" class="small" onClick={() => setAdding(!adding)}>
          + New
        </button>
      </div>
      {adding && <NewDemoForm onDone={() => setAdding(false)} />}
      <ul class="demo-list">
        {demos.map((d) => (
          <li>
            <button type="button" class={d.name === selected ? 'demo active' : 'demo'} onClick={() => void selectDemo(d.name)}>
              {d.name}
              {d.video !== null && <span class="badge">video</span>}
            </button>
            {d.name === selected && detail !== null && (
              <ul class="scene-list">
                {detail.scenes.map((s) => (
                  <li>
                    <a
                      href={`#scene-${s.id}`}
                      onClick={() => setTab('scenes')}
                      class={s.fields !== null && s.fields.narration === null ? 'muted' : ''}
                    >
                      {s.id}
                    </a>
                  </li>
                ))}
                {detail.scenes.length === 0 && <li class="muted">no scenes yet</li>}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <button type="button" class="link settings-link" onClick={() => setTab('settings')}>
        Settings
      </button>
    </nav>
  );
}
