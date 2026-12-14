import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, type ConfigData } from '../api';
import {
  formatValue,
  getPath,
  matchesFilter,
  parseInput,
  setPath,
  settingFields,
  unsetPath,
  type SchemaNode,
  type SettingField,
  type Settings,
} from '../lib/settings';
import { setView, showError, showInfo, useApp } from '../store';
import { BackIcon } from './Icons';

const GROUP_LABEL: Record<string, string> = {
  general: 'General',
  tts: 'Voice (text to speech)',
  video: 'Video',
  captions: 'Captions',
  audio: 'Audio mix',
  lint: 'Lint',
  ai: 'AI',
};

function groupLabel(group: string): string {
  return GROUP_LABEL[group] ?? group.replace(/^ai\./, 'AI: ');
}

function FieldInput({
  field,
  own,
  effective,
  onChange,
  onReset,
}: {
  field: SettingField;
  own: unknown;
  effective: unknown;
  onChange: (value: unknown) => void;
  onReset: () => void;
}) {
  const [text, setText] = useState(formatValue(field, own));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(formatValue(field, own));
    setError(null);
  }, [JSON.stringify(own)]);

  const commit = (value: string): void => {
    setText(value);
    if (value === '') {
      setError(null);
      onReset();
      return;
    }
    const parsed = parseInput(field, value);
    if (parsed.ok) {
      setError(null);
      onChange(parsed.value);
    } else setError(parsed.error);
  };
  const placeholder = formatValue(field, effective);
  const set = own !== undefined;
  const id = `setting-${field.path}`;

  let input;
  if (field.kind === 'boolean' || field.kind === 'enum') {
    const options = field.kind === 'boolean' ? ['true', 'false'] : field.options;
    input = (
      <select id={id} value={text} onChange={(e) => commit(e.currentTarget.value)}>
        <option value="">inherited ({placeholder})</option>
        {options.map((o) => (
          <option value={o}>{o}</option>
        ))}
      </select>
    );
  } else if (field.kind === 'lines' || field.kind === 'json') {
    input = (
      <textarea id={id} class="code" rows={Math.min(8, Math.max(2, placeholder.split('\n').length))} value={text} placeholder={placeholder} onInput={(e) => commit(e.currentTarget.value)} />
    );
  } else {
    input = <input id={id} value={text} placeholder={placeholder} list={field.path === 'tts.voice' ? 'pdg-voices' : undefined} onInput={(e) => commit(e.currentTarget.value)} />;
  }

  return (
    <div class="setting">
      <div class="setting-text">
        <span class="row">
          <label for={id}>
            <code>{field.path}</code>
          </label>
          <span class={set ? 'chip accent' : 'chip'}>{set ? 'set here' : 'inherited'}</span>
        </span>
        <span>{field.description}</span>
      </div>
      <div class="setting-input">
        <div class="row">
          {input}
          {set && (
            <button type="button" class="btn" onClick={onReset}>
              Reset
            </button>
          )}
        </div>
        {error !== null && <span class="error-text">{error}</span>}
      </div>
    </div>
  );
}

// Every setting with its description, for this demo (demo.config.json) or for all demos (pdg.config.json).
export function SettingsView() {
  const selected = useApp((s) => s.selected);
  const configVersion = useApp((s) => s.configVersion);
  const [scope, setScope] = useState<'demo' | 'global'>(selected === null ? 'global' : 'demo');
  const [schema, setSchema] = useState<SchemaNode | null>(null);
  const [data, setData] = useState<ConfigData | null>(null);
  const [draft, setDraft] = useState<Settings>({});
  const [filter, setFilter] = useState('');
  const [group, setGroup] = useState('general');
  const [saving, setSaving] = useState(false);
  const effectiveScope = selected === null ? 'global' : scope;

  useEffect(() => {
    api.schema().then((s) => setSchema(s as SchemaNode), showError);
  }, []);
  useEffect(() => {
    api.config(selected).then((d) => {
      setData(d);
      setDraft((effectiveScope === 'global' ? d.global : d.demo) ?? {});
    }, showError);
  }, [selected, effectiveScope, configVersion]);

  const fields = useMemo(() => (schema === null ? [] : settingFields(schema)), [schema]);
  const groups = [...new Set(fields.map((f) => f.group))];
  const saved = (effectiveScope === 'global' ? data?.global : data?.demo) ?? {};
  const dirty = data !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const shown = filter !== '' ? fields.filter((f) => matchesFilter(f, filter)) : fields.filter((f) => f.group === group);
  const shownGroups = [...new Set(shown.map((f) => f.group))];
  const file = effectiveScope === 'global' ? 'pdg.config.json' : `demos/${selected}/demo.config.json`;

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const next = await api.saveConfig(effectiveScope, selected, draft);
      setData(next);
      setDraft((effectiveScope === 'global' ? next.global : next.demo) ?? {});
      showInfo(`${file} saved`);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="settings" aria-label="Settings">
      <div class="settings-head">
        <button type="button" class="btn" onClick={() => setView('scenes')}>
          <BackIcon />
          {selected === null ? 'Back to demos' : `Back to ${selected}`}
        </button>
        <h1>Settings</h1>
        {selected !== null && (
          <div class="segmented" role="group" aria-label="Which settings">
            <button type="button" aria-pressed={scope === 'demo'} onClick={() => setScope('demo')}>
              This demo
            </button>
            <button type="button" aria-pressed={scope === 'global'} onClick={() => setScope('global')}>
              All demos
            </button>
          </div>
        )}
        <code class="muted">{file}</code>
        <span class="spacer" />
        <input aria-label="Search settings" placeholder="Search settings" value={filter} onInput={(e) => setFilter(e.currentTarget.value)} />
      </div>
      <div class="settings-body">
        {schema === null || data === null ? (
          <p class="muted" style={{ padding: 24 }}>
            Loading…
          </p>
        ) : data.error !== null ? (
          <p class="error-text" style={{ padding: 24 }}>
            {data.error}
          </p>
        ) : (
          <div class="settings-inner">
            <nav class="settings-nav" aria-label="Sections">
              {groups.map((g) => (
                <button
                  type="button"
                  aria-current={filter === '' && g === group}
                  onClick={() => {
                    setFilter('');
                    setGroup(g);
                  }}
                >
                  {groupLabel(g)}
                  <span>{fields.filter((f) => f.group === g).length}</span>
                </button>
              ))}
            </nav>
            <div class="settings-main">
              <p class="muted" style={{ margin: 0 }}>
                Empty fields are inherited; the grey value is what is in use now. Only the values you set are written to the file.
              </p>
              {shownGroups.length === 0 && <p class="muted">No setting matches "{filter}".</p>}
              {shownGroups.map((g) => (
                <section class="card" style={{ padding: '4px 20px' }} aria-label={groupLabel(g)}>
                  <h2 style={{ margin: '16px 0 4px' }}>{groupLabel(g)}</h2>
                  {shown
                    .filter((f) => f.group === g)
                    .map((f) => (
                      <FieldInput
                        key={`${effectiveScope}:${f.path}`}
                        field={f}
                        own={getPath(draft, f.path)}
                        effective={getPath(data.effective, f.path)}
                        onChange={(value) => setDraft(setPath(draft, f.path, value))}
                        onReset={() => setDraft(unsetPath(draft, f.path))}
                      />
                    ))}
                </section>
              ))}
            </div>
          </div>
        )}
      </div>
      {dirty && (
        <div class="sticky-foot" role="group" aria-label="Unsaved settings">
          <span style={{ flex: 1 }}>Unsaved changes to {file}</span>
          <button type="button" class="btn" disabled={saving} onClick={() => setDraft(saved)}>
            Undo changes
          </button>
          <button type="button" class="btn primary" disabled={saving} onClick={() => void save()}>
            Save
          </button>
        </div>
      )}
    </div>
  );
}
