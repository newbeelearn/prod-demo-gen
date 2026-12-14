import { useRef, useState } from 'preact/hooks';
import { setNarrateOpen, startJob, useApp } from '../store';
import { CloseIcon } from './Icons';
import { useDismiss } from './useDismiss';

const LEVELS = ['steps', 'hint', 'text', 'facts', 'images'];

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} /> {label}
    </label>
  );
}

// `pdg narrate`: writes the scenes that have a hint for the AI and no narration yet, plus the scenes picked here.
function Dialog() {
  const detail = useApp((s) => s.detail);
  const busy = useApp((s) => s.current !== null);
  const [level, setLevel] = useState('');
  const [samples, setSamples] = useState('1');
  const [regenerate, setRegenerate] = useState<string[]>([]);
  const [rewrite, setRewrite] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = (): void => setNarrateOpen(false);
  useDismiss(box, true, close);
  if (detail === null) return null;
  const demo = detail.name;
  const scenes = detail.scenes.map((s) => s.id);
  const many = Number(samples) > 1;
  const options = {
    demo,
    level: level === '' ? undefined : level,
    regenerate: regenerate.length > 0 ? regenerate : undefined,
    rewrite: rewrite || undefined,
  };
  const run = (write: boolean): void => {
    void startJob('narrate', write ? options : { ...options, samples: many ? Number(samples) : undefined, dryRun: many ? undefined : true });
    close();
  };
  return (
    <div class="backdrop">
      <div class="dialog" role="dialog" aria-modal="true" aria-label="Write narration" ref={box}>
        <div class="dialog-head">
          <h2>Write narration</h2>
          <button type="button" class="btn icon ghost" aria-label="Close" onClick={close}>
            <CloseIcon />
          </button>
        </div>
        <div class="dialog-body">
          <p class="muted" style={{ margin: 0 }}>
            Writes the scenes that have a hint for the AI and no narration yet, plus the scenes you tick.
          </p>
          <div class="options-grid">
            <label class="field">
              Evidence
              <select value={level} onChange={(e) => setLevel(e.currentTarget.value)}>
                <option value="">from the settings</option>
                {LEVELS.map((l) => (
                  <option value={l}>{l}</option>
                ))}
              </select>
            </label>
            <label class="field">
              Alternatives per scene
              <input inputMode="numeric" value={samples} onInput={(e) => setSamples(e.currentTarget.value)} />
            </label>
          </div>
          <Check label="Also rewrite scenes that have a narration" value={rewrite} onChange={setRewrite} />
          {scenes.length > 0 && (
            <fieldset class="placement" style={{ gap: 12 }}>
              <legend>Also (re)write</legend>
              {scenes.map((id) => (
                <Check label={id} value={regenerate.includes(id)} onChange={(on) => setRegenerate(on ? [...regenerate, id] : regenerate.filter((r) => r !== id))} />
              ))}
            </fieldset>
          )}
        </div>
        <div class="dialog-foot">
          <span style={{ flex: 1 }}>Show narrations only prints them in the job drawer.</span>
          <button type="button" class="btn" disabled={busy || !(Number(samples) >= 1)} onClick={() => run(false)}>
            Show narrations
          </button>
          <button type="button" class="btn primary" disabled={busy || many} onClick={() => run(true)}>
            Write narrations into the spec
          </button>
        </div>
      </div>
    </div>
  );
}

export function NarrateDialog() {
  const open = useApp((s) => s.narrateOpen);
  return open ? <Dialog /> : null;
}
