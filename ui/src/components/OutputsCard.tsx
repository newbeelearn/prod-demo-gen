import { useEffect, useState } from 'preact/hooks';
import { api, type ConfigData, type OutputsData } from '../api';
import { ASPECTS, choiceProblems, choicesOf, newFormat, outputLabel, withChoices, type FormatRow, type OutputChoices } from '../lib/outputs';
import { showError, showInfo, startJob, store, useApp } from '../store';

// What is made besides demo.mp4 (other shapes, GIF, poster, review sheet), the choice of it, and the review sheet.
export function OutputsCard({ demo, locked }: { demo: string; locked: boolean }) {
  const version = useApp((s) => s.previewVersion);
  const configVersion = useApp((s) => s.configVersion);
  const busy = useApp((s) => s.current !== null);
  const [outputs, setOutputs] = useState<OutputsData | null>(null);
  const [config, setConfig] = useState<ConfigData | null>(null);
  const [choices, setChoices] = useState<OutputChoices | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.outputs(demo).then((r) => setOutputs(r.outputs), showError);
  }, [demo, version]);
  useEffect(() => {
    api.config(demo).then((c) => {
      setConfig(c);
      if (!editing) setChoices(choicesOf(c.effective));
    }, showError);
  }, [demo, configVersion]);

  const problems = choices === null ? [] : choiceProblems(choices);
  const setRow = (i: number, change: Partial<FormatRow>): void => {
    if (choices === null) return;
    setChoices({ ...choices, formats: choices.formats.map((r, j) => (j === i ? { ...r, ...change } : r)) });
  };
  const save = async (): Promise<void> => {
    if (choices === null || config === null) return;
    setSaving(true);
    try {
      const saved = await api.saveConfig('demo', demo, withChoices(config.demo, choices));
      setConfig(saved);
      setChoices(choicesOf(saved.effective));
      setEditing(false);
      store.setState({ configVersion: store.getState().configVersion + 1 });
      showInfo('Outputs saved in demo.config.json; render to make them');
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const made = outputs?.items.filter((i) => i.kind !== 'review') ?? [];
  const review = outputs?.review ?? null;
  return (
    <section class="card outputs" aria-label="Outputs">
      <div class="row">
        <h3 style={{ margin: 0, flex: 1 }}>Outputs</h3>
        {!editing && (
          <button type="button" class="btn" disabled={locked || choices === null} onClick={() => setEditing(true)}>
            Choose outputs
          </button>
        )}
        <button
          type="button"
          class="btn"
          disabled={busy || editing}
          title="Run the pipeline up to the outputs (the main video is rendered first when it is out of date)"
          onClick={() => void startJob('run', { demo, to: 'outputs' })}
        >
          Make outputs
        </button>
      </div>

      {editing && choices !== null && (
        <div class="outputs-editor" role="group" aria-label="Choose outputs">
          {choices.formats.length === 0 && <p class="muted">No other shapes. Add one for a vertical or square video.</p>}
          {choices.formats.map((r, i) => (
            <div class="row wrap format-row" role="group" aria-label={`Format ${r.name || i + 1}`}>
              <label class="field">
                Name
                <input aria-label="Name" style={{ width: 140 }} value={r.name} onInput={(e) => setRow(i, { name: e.currentTarget.value.trim() })} />
              </label>
              <label class="field">
                Shape
                <select aria-label="Shape" value={r.aspect} onChange={(e) => setRow(i, { aspect: e.currentTarget.value })}>
                  {[...new Set([...ASPECTS, r.aspect])].map((a) => (
                    <option value={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label class="field">
                How
                <select aria-label="How" value={r.mode} onChange={(e) => setRow(i, { mode: e.currentTarget.value as FormatRow['mode'] })}>
                  <option value="reframe">Cut from the recording</option>
                  <option value="record">Record again in this shape</option>
                </select>
              </label>
              {r.mode === 'reframe' ? (
                <label class="field">
                  Fit
                  <select aria-label="Fit" value={r.fit} onChange={(e) => setRow(i, { fit: e.currentTarget.value as FormatRow['fit'] })}>
                    <option value="crop">Crop, following the actions</option>
                    <option value="pad">Whole page, with space around</option>
                  </select>
                </label>
              ) : (
                <>
                  <label class="field">
                    Window <span class="hint">width × height, empty for the default</span>
                    <span class="row">
                      <input
                        inputMode="numeric"
                        aria-label="Window width"
                        style={{ width: 70 }}
                        value={r.viewportWidth}
                        onInput={(e) => setRow(i, { viewportWidth: e.currentTarget.value.trim() })}
                      />
                      ×
                      <input
                        inputMode="numeric"
                        aria-label="Window height"
                        style={{ width: 70 }}
                        value={r.viewportHeight}
                        onInput={(e) => setRow(i, { viewportHeight: e.currentTarget.value.trim() })}
                      />
                    </span>
                  </label>
                  <label class="check">
                    <input type="checkbox" checked={r.mobile} onChange={(e) => setRow(i, { mobile: e.currentTarget.checked })} /> Phone (touch, mobile layout)
                  </label>
                </>
              )}
              <button
                type="button"
                class="btn ghost"
                aria-label={`Remove ${r.name || 'format'}`}
                onClick={() => setChoices({ ...choices, formats: choices.formats.filter((_, j) => j !== i) })}
              >
                Remove
              </button>
            </div>
          ))}
          <div class="row wrap">
            <button type="button" class="btn" onClick={() => setChoices({ ...choices, formats: [...choices.formats, newFormat(choices.formats)] })}>
              Add a shape
            </button>
          </div>
          <div class="row wrap">
            <label class="check">
              <input type="checkbox" checked={choices.gif} onChange={(e) => setChoices({ ...choices, gif: e.currentTarget.checked })} /> GIF
            </label>
            <label class="check">
              <input type="checkbox" checked={choices.poster} onChange={(e) => setChoices({ ...choices, poster: e.currentTarget.checked })} /> Poster picture
            </label>
            <label class="check">
              <input
                type="checkbox"
                checked={choices.sheet}
                onChange={(e) => setChoices({ ...choices, sheet: e.currentTarget.checked, vision: e.currentTarget.checked && choices.vision })}
              />{' '}
              Review sheet
            </label>
            <label class="check">
              <input
                type="checkbox"
                checked={choices.vision}
                disabled={!choices.sheet}
                onChange={(e) => setChoices({ ...choices, vision: e.currentTarget.checked })}
              />{' '}
              Check it with the vision model
            </label>
          </div>
          {problems.length > 0 && (
            <ul class="warnings" aria-label="Problems">
              {problems.map((p) => (
                <li>{p}</li>
              ))}
            </ul>
          )}
          <div class="row">
            <span class="hint muted" style={{ flex: 1 }}>
              Saved in demos/{demo}/demo.config.json (outputs and review); the other settings stay.
            </span>
            <button
              type="button"
              class="btn ghost"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setChoices(config === null ? null : choicesOf(config.effective));
              }}
            >
              Cancel
            </button>
            <button type="button" class="btn primary" disabled={saving || problems.length > 0} onClick={() => void save()}>
              Save
            </button>
          </div>
        </div>
      )}

      {made.length === 0 && review === null ? (
        <p class="muted" style={{ margin: 0 }}>
          {outputs === null ? 'Nothing made yet.' : 'Only the main video; choose outputs to add other shapes, a GIF, a poster or a review sheet.'}
        </p>
      ) : (
        <ul class="output-list" aria-label="Made outputs">
          {made.map((item) => (
            <li>
              <a href={api.fileUrl(demo, item.file)} target="_blank" rel="noreferrer">
                {outputLabel(item)}
              </a>{' '}
              <span class="muted">{item.file.replace(/^outputs\//, '')}</span>
            </li>
          ))}
        </ul>
      )}

      {outputs !== null && outputs.warnings.length > 0 && (
        <ul class="warnings" aria-label="Output warnings">
          {outputs.warnings.map((w) => (
            <li>{w}</li>
          ))}
        </ul>
      )}

      {review !== null && (
        <div class="review-sheet" role="group" aria-label="Review sheet">
          {review.map((r) => (
            <figure>
              <img src={`${api.fileUrl(demo, r.image)}?v=${version}`} alt={r.scene} loading="lazy" />
              <figcaption>
                <strong>{r.scene}</strong> <span class="muted">{(r.atMs / 1000).toFixed(1)} s</span>{' '}
                {r.verdict !== null && <span class={r.verdict.fits ? 'chip ok' : 'chip warn'}>{r.verdict.fits ? 'fits' : 'check this'}</span>}
                <p>{r.narration ?? <em class="muted">(silent)</em>}</p>
                {r.verdict !== null && !r.verdict.fits && <p class="problem">{r.verdict.problem}</p>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
