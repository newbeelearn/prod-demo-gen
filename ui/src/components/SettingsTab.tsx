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
import { showError, showInfo, useApp } from '../store';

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
    input = (
      <input
        id={id}
        value={text}
        placeholder={placeholder}
        list={field.path === 'tts.voice' ? 'pdg-voices' : undefined}
        onInput={(e) => commit(e.currentTarget.value)}
      />
    );
  }

  return (
    <div class={set ? 'setting set' : 'setting'}>
      <label for={id}>
        <code>{field.path}</code>
        {set && (
          <button type="button" class="link small" onClick={onReset}>
            reset
          </button>
        )}
      </label>
      {input}
      <p class="muted">{field.description}</p>
      {error !== null && <p class="error-text">{error}</p>}
    </div>
  );
}

export function SettingsTab() {
  const selected = useApp((s) => s.selected);
  const configVersion = useApp((s) => s.configVersion);
  const [scope, setScope] = useState<'demo' | 'global'>(selected === null ? 'global' : 'demo');
  const [schema, setSchema] = useState<SchemaNode | null>(null);
  const [data, setData] = useState<ConfigData | null>(null);
  const [draft, setDraft] = useState<Settings>({});
  const [filter, setFilter] = useState('');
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
  if (schema === null || data === null) return <p class="muted">Loading…</p>;
  if (data.error !== null) return <p class="error-text">{data.error}</p>;

  const saved = (effectiveScope === 'global' ? data.global : data.demo) ?? {};
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const shown = fields.filter((f) => matchesFilter(f, filter));
  const groups = [...new Set(shown.map((f) => f.group))];

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const next = await api.saveConfig(effectiveScope, selected, draft);
      setData(next);
      setDraft((effectiveScope === 'global' ? next.global : next.demo) ?? {});
      showInfo(effectiveScope === 'global' ? 'pdg.config.json saved' : `demos/${selected}/demo.config.json saved`);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="settings">
      <div class="row sticky">
        {selected !== null && (
          <select value={scope} onChange={(e) => setScope(e.currentTarget.value as 'demo' | 'global')} aria-label="Which settings">
            <option value="demo">This demo ({selected})</option>
            <option value="global">All demos (pdg.config.json)</option>
          </select>
        )}
        <input class="grow" placeholder="Filter settings" value={filter} onInput={(e) => setFilter(e.currentTarget.value)} />
        <button type="button" disabled={!dirty || saving} onClick={() => void save()}>
          Save
        </button>
        <button type="button" class="link" disabled={!dirty || saving} onClick={() => setDraft(saved)}>
          Undo changes
        </button>
      </div>
      <p class="muted">Empty fields are inherited; the grey value is what the demo uses now. Only the values you set are written to the file.</p>
      {groups.map((group) => (
        <details open={filter !== '' || group === 'general'}>
          <summary>{group}</summary>
          {shown
            .filter((f) => f.group === group)
            .map((f) => (
              <FieldInput
                key={f.path}
                field={f}
                own={getPath(draft, f.path)}
                effective={getPath(data.effective, f.path)}
                onChange={(value) => setDraft(setPath(draft, f.path, value))}
                onReset={() => setDraft(unsetPath(draft, f.path))}
              />
            ))}
        </details>
      ))}
    </div>
  );
}
