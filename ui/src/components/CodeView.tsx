import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from '../api';
import { reloadDetail, setSpecDirty, showError, showInfo, store, useApp } from '../store';

// The whole spec file as text. Save is refused when the file changed on disk since it was opened.
export function CodeView() {
  const detail = useApp((s) => s.detail);
  const changedOnDisk = useApp((s) => s.specChangedOnDisk);
  const current = useApp((s) => s.current);
  const [text, setText] = useState(detail?.text ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setText(detail?.text ?? '');
  }, [detail?.fileHash]);

  const dirty = detail !== null && text !== detail.text;
  useEffect(() => {
    setSpecDirty(dirty);
    return () => setSpecDirty(false);
  }, [dirty]);

  if (detail === null) {
    return (
      <main class="code-view">
        <p class="muted">Loading…</p>
      </main>
    );
  }
  const locked = current !== null && current.demo === detail.name;

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await api.saveSpec(detail.name, text, detail.fileHash);
      store.setState({ specDirty: false });
      await reloadDetail();
      showInfo('spec saved');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.body.fileHash !== undefined) store.setState({ specChangedOnDisk: true });
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <main class="code-view" aria-label="Code">
      {changedOnDisk && (
        <div class="banner warn" role="alert">
          <span style={{ flex: 1 }}>
            <strong>The file changed on disk</strong> while you were editing it. Saving now would overwrite that change.
          </span>
          <button
            type="button"
            class="btn"
            onClick={() => {
              store.setState({ specDirty: false });
              void reloadDetail();
            }}
          >
            Load the file from disk (drop my edits)
          </button>
        </div>
      )}
      {detail.parseError !== null && <div class="banner error">{detail.parseError}</div>}
      <div class="row wrap">
        <code class="muted" style={{ flex: 1 }}>
          {detail.file}
        </code>
        {locked && <span class="muted">A job is running for this demo.</span>}
        <button type="button" class="btn" disabled={!dirty || saving} onClick={() => setText(detail.text)}>
          Undo changes
        </button>
        <button type="button" class="btn primary" disabled={!dirty || saving || locked || changedOnDisk} onClick={() => void save()}>
          Save
        </button>
      </div>
      <textarea class="code" aria-label="Spec" spellcheck={false} value={text} disabled={locked} onInput={(e) => setText(e.currentTarget.value)} />
    </main>
  );
}
