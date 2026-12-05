import { useState } from 'preact/hooks';
import type { Placement } from '../api';
import { goalsFromText } from '../lib/format';
import { startJob, useApp } from '../store';
import { PlacementPicker } from './Placement';

const LEVELS = ['steps', 'hint', 'text', 'facts', 'images'];

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} /> {label}
    </label>
  );
}

function optional(text: string): string | undefined {
  return text.trim() === '' ? undefined : text.trim();
}

export function AiTab() {
  const detail = useApp((s) => s.detail);
  const busy = useApp((s) => s.current !== null);
  const [goals, setGoals] = useState('');
  const [url, setUrl] = useState('');
  const [placement, setPlacement] = useState<Placement>({ kind: 'append' });
  const [steps, setSteps] = useState('');
  const [vision, setVision] = useState(false);
  const [headed, setHeaded] = useState(true);
  const [dryRun, setDryRun] = useState(false);
  const [narrateAfter, setNarrateAfter] = useState(false);
  const [loadStorage, setLoadStorage] = useState('');
  const [saveStorage, setSaveStorage] = useState('');
  const [level, setLevel] = useState('');
  const [samples, setSamples] = useState('1');
  const [regenerate, setRegenerate] = useState<string[]>([]);
  const [rewrite, setRewrite] = useState(false);
  if (detail === null) return <p class="muted">Loading…</p>;

  const demo = detail.name;
  const scenes = detail.scenes.map((s) => s.id);
  // without a placement, a spec that already has steps would make the command ask in the terminal
  const where = { placement };
  const goalList = goalsFromText(goals);
  const stepCount = steps.trim() === '' ? undefined : Number(steps);

  return (
    <div class="ai">
      <section class="card">
        <h3>Let the model operate the page (author)</h3>
        <p class="muted">One goal per line; each goal becomes a scene. Write the end state into the goal, for example "set the date range from September 1 to September 30".</p>
        <textarea rows={4} value={goals} placeholder="open the Countries filter and search for united" onInput={(e) => setGoals(e.currentTarget.value)} />
        {scenes.length > 0 && <PlacementPicker value={placement} scenes={scenes} onChange={setPlacement} />}
        <div class="row wrap">
          <label>
            Most steps per goal
            <input class="short" inputMode="numeric" value={steps} placeholder="config" onInput={(e) => setSteps(e.currentTarget.value)} />
          </label>
          <Check label="show the browser" value={headed} onChange={setHeaded} />
          <Check label="give the model screenshots" value={vision} onChange={setVision} />
          <Check label="narrate afterwards" value={narrateAfter} onChange={setNarrateAfter} />
          <Check label="dry run (do not change the spec)" value={dryRun} onChange={setDryRun} />
        </div>
        <button
          type="button"
          disabled={busy || goalList.length === 0 || (stepCount !== undefined && !(Number.isInteger(stepCount) && stepCount >= 1))}
          onClick={() =>
            void startJob('author', {
              demo,
              goals: goalList,
              steps: stepCount,
              vision: vision ? 'screenshot' : undefined,
              headed: headed || undefined,
              loadStorage: optional(loadStorage),
              dryRun: dryRun || undefined,
              narrate: narrateAfter || undefined,
              ...where,
            })
          }
        >
          Author {goalList.length > 0 ? `${goalList.length} goal${goalList.length > 1 ? 's' : ''}` : ''}
        </button>
      </section>

      <section class="card">
        <h3>Record by hand (codegen)</h3>
        <p class="muted">Opens the Playwright recorder in a browser window on your desktop. Close the browser when you are done; the steps are stitched into the spec.</p>
        <label>
          Start URL <span class="muted">(empty: the URL of the spec)</span>
          <input value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        </label>
        {scenes.length > 0 && <PlacementPicker value={placement} scenes={scenes} onChange={setPlacement} />}
        <div class="row wrap">
          <label>
            Start logged in with
            <input value={loadStorage} placeholder="auth.json" onInput={(e) => setLoadStorage(e.currentTarget.value)} />
          </label>
          <label>
            Save the login to
            <input value={saveStorage} placeholder="auth.json" onInput={(e) => setSaveStorage(e.currentTarget.value)} />
          </label>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void startJob('codegen', { demo, url: optional(url), loadStorage: optional(loadStorage), saveStorage: optional(saveStorage), ...where })
          }
        >
          Record
        </button>
      </section>

      <section class="card">
        <h3>Split the steps into scenes (propose)</h3>
        <div class="row">
          <button type="button" disabled={busy} onClick={() => void startJob('propose', { demo, dryRun: true })}>
            Show a proposal
          </button>
          <button type="button" disabled={busy} onClick={() => void startJob('propose', { demo, apply: true })}>
            Propose and insert the markers
          </button>
        </div>
      </section>

      <section class="card">
        <h3>Write the narration (narrate)</h3>
        <p class="muted">Writes scenes that have a hint for the AI and no narration yet, plus the scenes you tick.</p>
        <div class="row wrap">
          <label>
            Evidence
            <select value={level} onChange={(e) => setLevel(e.currentTarget.value)}>
              <option value="">from the settings</option>
              {LEVELS.map((l) => (
                <option value={l}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Alternatives per scene
            <input class="short" inputMode="numeric" value={samples} onInput={(e) => setSamples(e.currentTarget.value)} />
          </label>
          <Check label="also rewrite scenes that have a narration" value={rewrite} onChange={setRewrite} />
        </div>
        {scenes.length > 0 && (
          <fieldset class="row wrap">
            <legend>Also (re)write</legend>
            {scenes.map((id) => (
              <Check
                label={id}
                value={regenerate.includes(id)}
                onChange={(on) => setRegenerate(on ? [...regenerate, id] : regenerate.filter((r) => r !== id))}
              />
            ))}
          </fieldset>
        )}
        <div class="row">
          <button
            type="button"
            disabled={busy || !(Number(samples) >= 1)}
            onClick={() =>
              void startJob('narrate', {
                demo,
                level: level === '' ? undefined : level,
                samples: Number(samples) > 1 ? Number(samples) : undefined,
                regenerate: regenerate.length > 0 ? regenerate : undefined,
                rewrite: rewrite || undefined,
                dryRun: Number(samples) > 1 ? undefined : true,
              })
            }
          >
            Show narrations
          </button>
          <button
            type="button"
            disabled={busy || Number(samples) > 1}
            onClick={() =>
              void startJob('narrate', {
                demo,
                level: level === '' ? undefined : level,
                regenerate: regenerate.length > 0 ? regenerate : undefined,
                rewrite: rewrite || undefined,
              })
            }
          >
            Write narrations into the spec
          </button>
        </div>
      </section>
    </div>
  );
}
