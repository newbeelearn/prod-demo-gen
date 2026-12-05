import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from '../api';
import { reloadDetail, setSpecDirty, showError, showInfo, store, useApp } from '../store';

export function SpecTab() {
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

  if (detail === null) return <p class="muted">Loading…</p>;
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
    <div class="spec">
      <p class="muted">{detail.file}</p>
      {detail.parseError !== null && <p class="error-text">{detail.parseError}</p>}
      {changedOnDisk && (
        <div class="notice error">
          <span>The spec changed on disk while you were editing it.</span>
          <button
            type="button"
            onClick={() => {
              store.setState({ specDirty: false });
              void reloadDetail();
            }}
          >
            Load the file from disk (drop my edits)
          </button>
        </div>
      )}
      <textarea class="code" spellcheck={false} value={text} disabled={locked} onInput={(e) => setText(e.currentTarget.value)} />
      <div class="row">
        <button type="button" disabled={!dirty || saving || locked || changedOnDisk} onClick={() => void save()}>
          Save
        </button>
        <button type="button" class="link" disabled={!dirty || saving} onClick={() => setText(detail.text)}>
          Undo changes
        </button>
      </div>
    </div>
  );
}
