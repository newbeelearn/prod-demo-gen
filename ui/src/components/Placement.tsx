import type { Placement } from '../api';

export function PlacementPicker({
  value,
  scenes,
  onChange,
}: {
  value: Placement;
  scenes: string[];
  onChange: (p: Placement) => void;
}) {
  const scene = value.kind === 'append' ? (scenes[scenes.length - 1] ?? '') : value.scene;
  return (
    <div class="row">
      <label>
        Put the new steps
        <select
          value={value.kind}
          onChange={(e) => {
            const kind = e.currentTarget.value as Placement['kind'];
            onChange(kind === 'append' ? { kind } : { kind, scene });
          }}
        >
          <option value="append">at the end</option>
          <option value="after" disabled={scenes.length === 0}>
            after the scene
          </option>
          <option value="replace" disabled={scenes.length === 0}>
            instead of the steps of the scene
          </option>
        </select>
      </label>
      {value.kind !== 'append' && (
        <select aria-label="Scene" value={value.scene} onChange={(e) => onChange({ kind: value.kind, scene: e.currentTarget.value })}>
          {scenes.map((s) => (
            <option value={s}>{s}</option>
          ))}
        </select>
      )}
    </div>
  );
}
