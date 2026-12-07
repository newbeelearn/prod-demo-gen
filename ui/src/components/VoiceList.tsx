import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { useApp } from '../store';

// The voices of the speech server as suggestions for every voice field (list="pdg-voices").
// When the server does not list its voices the fields stay plain text fields.
export function VoiceList() {
  const selected = useApp((s) => s.selected);
  const configVersion = useApp((s) => s.configVersion);
  const [voices, setVoices] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api.voices(selected).then(
      (r) => live && setVoices(r.voices),
      () => live && setVoices([]),
    );
    return () => {
      live = false;
    };
  }, [selected, configVersion]);
  return (
    <datalist id="pdg-voices">
      {voices.map((v) => (
        <option value={v} key={v} />
      ))}
    </datalist>
  );
}
