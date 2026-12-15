import { useRef, useState } from 'preact/hooks';
import { goalsFromText } from '../lib/format';
import { closeAddScenes, startJob, store, useApp, type AddScenesRequest } from '../store';
import { ChevronRightIcon, CloseIcon } from './Icons';
import { PlacementPicker } from './Placement';
import { useDismiss } from './useDismiss';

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

// New steps for the demo: `pdg author` (the model operates the page, one scene per goal) or `pdg codegen` (record by hand).
function Dialog({ request }: { request: AddScenesRequest }) {
  const detail = useApp((s) => s.detail);
  const busy = useApp((s) => s.current !== null);
  const [url, setUrl] = useState('');
  const [more, setMore] = useState(false);
  const [steps, setSteps] = useState('');
  const [vision, setVision] = useState(false);
  const [headed, setHeaded] = useState(true);
  const [dryRun, setDryRun] = useState(false);
  const [narrateAfter, setNarrateAfter] = useState(false);
  const [loadStorage, setLoadStorage] = useState('');
  const [saveStorage, setSaveStorage] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, true, closeAddScenes);
  if (detail === null) return null;

  const demo = detail.name;
  const scenes = detail.scenes.map((s) => s.id);
  const update = (change: Partial<AddScenesRequest>): void => store.setState({ addScenes: { ...request, ...change } });
  const replacing = request.placement.kind === 'replace';
  // Redoing the steps of a scene takes exactly one goal (it becomes the scene's hint); otherwise one goal per line.
  const oneGoal = request.goals.trim().replace(/\s*\n\s*/g, ' ');
  const goals = replacing ? (oneGoal === '' ? [] : [oneGoal]) : goalsFromText(request.goals);
  const stepCount = steps.trim() === '' ? undefined : Number(steps);
  const stepsOk = stepCount === undefined || (Number.isInteger(stepCount) && stepCount >= 1);
  const ai = request.mode === 'ai';

  const go = (): void => {
    if (ai) {
      void startJob('author', {
        demo,
        goals,
        steps: stepCount,
        vision: vision ? 'screenshot' : undefined,
        headed: headed || undefined,
        loadStorage: optional(loadStorage),
        dryRun: dryRun || undefined,
        narrate: narrateAfter || undefined,
        placement: request.placement,
      });
    } else {
      void startJob('codegen', { demo, url: optional(url), loadStorage: optional(loadStorage), saveStorage: optional(saveStorage), placement: request.placement });
    }
    closeAddScenes();
  };

  return (
    <div class="backdrop">
      <div class="dialog" role="dialog" aria-modal="true" aria-label="Add scenes" ref={box}>
        <div class="dialog-head">
          <h2>{request.placement.kind === 'replace' ? `Redo the steps of ${request.placement.scene}` : `Add scenes to ${demo}`}</h2>
          <button type="button" class="btn icon ghost" aria-label="Close" onClick={closeAddScenes}>
            <CloseIcon />
          </button>
        </div>
        <div class="dialog-body">
          <div class="choices" role="group" aria-label="How">
            <button type="button" class="choice" aria-pressed={ai} onClick={() => update({ mode: 'ai' })}>
              <strong>Describe it</strong>
              <span>The AI operates the page to reach each goal and records the steps.</span>
            </button>
            <button type="button" class="choice" aria-pressed={!ai} onClick={() => update({ mode: 'record' })}>
              <strong>Record it yourself</strong>
              <span>Click through the product in a browser window on your desktop; your clicks become steps.</span>
            </button>
          </div>

          {ai ? (
            <label class="field">
              <span>
                What should happen?{' '}
                <span class="hint">
                  {replacing
                    ? 'One goal for this scene; it becomes its hint for the AI. Say the end state, e.g. "search for united and scroll so the chart is visible".'
                    : 'One goal per line; each becomes a scene. Say the end state, e.g. "set the date range from September 1 to September 30".'}
                </span>
              </span>
              <textarea rows={4} value={request.goals} placeholder="open the Countries filter and search for united" onInput={(e) => update({ goals: e.currentTarget.value })} />
            </label>
          ) : (
            <>
              <p class="muted" style={{ margin: 0 }}>
                The Playwright recorder opens in a browser window on your desktop. Close the window when you are done; the steps are stitched into the spec.
              </p>
              <label class="field">
                <span>
                  Start URL <span class="hint">empty: the URL of the spec</span>
                </span>
                <input value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
              </label>
            </>
          )}

          {scenes.length > 0 && <PlacementPicker value={request.placement} scenes={scenes} onChange={(placement) => update({ placement })} />}

          <button type="button" class="disclosure" aria-expanded={more} onClick={() => setMore(!more)}>
            <ChevronRightIcon />
            More options
          </button>
          {more && ai && (
            <div class="options-grid">
              <label class="field">
                Most steps per goal
                <input inputMode="numeric" value={steps} placeholder="from the settings" onInput={(e) => setSteps(e.currentTarget.value)} />
              </label>
              <label class="field">
                Start logged in with
                <input value={loadStorage} placeholder="auth.json" onInput={(e) => setLoadStorage(e.currentTarget.value)} />
              </label>
              <Check label="Show the browser while it works" value={headed} onChange={setHeaded} />
              <Check label="Give the model screenshots" value={vision} onChange={setVision} />
              <Check label="Write narration afterwards" value={narrateAfter} onChange={setNarrateAfter} />
              <Check label="Dry run (do not change the spec)" value={dryRun} onChange={setDryRun} />
            </div>
          )}
          {more && !ai && (
            <div class="options-grid">
              <label class="field">
                Start logged in with
                <input value={loadStorage} placeholder="auth.json" onInput={(e) => setLoadStorage(e.currentTarget.value)} />
              </label>
              <label class="field">
                Save the login to
                <input value={saveStorage} placeholder="auth.json" onInput={(e) => setSaveStorage(e.currentTarget.value)} />
              </label>
            </div>
          )}
        </div>
        <div class="dialog-foot">
          <span style={{ flex: 1 }}>{ai ? 'Runs as a job; the output shows in the job drawer.' : 'Close the browser window when you are done.'}</span>
          <button type="button" class="btn" onClick={closeAddScenes}>
            Cancel
          </button>
          <button type="button" class="btn primary" disabled={busy || (ai && (goals.length === 0 || !stepsOk))} onClick={go}>
            {ai ? (replacing ? 'Redo steps' : `Author ${goals.length === 1 ? '1 goal' : `${goals.length} goals`}`) : 'Open the recorder'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AddScenesDialog() {
  const request = useApp((s) => s.addScenes);
  return request === null ? null : <Dialog request={request} />;
}
