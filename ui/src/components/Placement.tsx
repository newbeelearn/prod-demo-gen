import type { Placement } from '../api';

// Where new steps go: at the end, after a scene, or instead of the steps of a scene.
export function PlacementPicker({ value, scenes, onChange }: { value: Placement; scenes: string[]; onChange: (p: Placement) => void }) {
  const scene = value.kind === 'append' ? (scenes[scenes.length - 1] ?? '') : value.scene;
  const option = (kind: Placement['kind'], label: string) => (
    <button
      type="button"
      aria-pressed={value.kind === kind}
      disabled={kind !== 'append' && scenes.length === 0}
      onClick={() => onChange(kind === 'append' ? { kind } : { kind, scene })}
    >
      {label}
    </button>
  );
  return (
    <fieldset class="placement">
      <legend>Where do the new steps go?</legend>
      {option('append', 'At the end')}
      {option('after', 'After a scene')}
      {option('replace', 'Instead of the steps of a scene')}
      {value.kind !== 'append' && (
        <select aria-label="Scene" value={value.scene} onChange={(e) => onChange({ kind: value.kind, scene: e.currentTarget.value })}>
          {scenes.map((s) => (
            <option value={s}>{s}</option>
          ))}
        </select>
      )}
    </fieldset>
  );
}
