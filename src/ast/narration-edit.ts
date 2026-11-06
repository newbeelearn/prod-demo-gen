import * as fs from 'node:fs';
import { oneLine, tsString } from './edits';
import { markerDetails, parseSpec, type MarkerDetails } from './source';

export interface NarrationEntry {
  id: string;
  narration: string;
}

export interface NarrationEditResult {
  text: string;
  changed: string[];
}

export function setNarrations(
  file: string,
  entries: NarrationEntry[],
  opts: { dryRun?: boolean } = {},
): NarrationEditResult {
  const source = fs.readFileSync(file, 'utf8');
  const spec = parseSpec(source, file);
  const details = new Map<string, MarkerDetails>();
  for (const statement of spec.statements) {
    const d = markerDetails(statement);
    if (d !== null) details.set(d.id, d);
  }

  const splices: { start: number; end: number; text: string }[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const d = details.get(entry.id);
    const text = oneLine(entry.narration);
    if (seen.has(entry.id)) {
      errors.push(`scene "${entry.id}" is given twice`);
      continue;
    }
    seen.add(entry.id);
    if (d === undefined) {
      errors.push(`scene "${entry.id}" not found (it needs an await demo.scene('${entry.id}', ...) marker)`);
    } else if (text === '') {
      errors.push(`scene "${entry.id}": narration is empty`);
    } else if (d.kind === 'other') {
      errors.push(`scene "${entry.id}": its narration is not a plain string; edit it by hand`);
    } else if (d.kind === 'missing') {
      splices.push({ start: d.idEnd, end: d.idEnd, text: `, ${tsString(text)}` });
    } else {
      const range = d.range as [number, number];
      splices.push({ start: range[0], end: range[1], text: tsString(text) });
    }
  }
  if (errors.length > 0) throw new Error(`cannot write the narrations:\n- ${errors.join('\n- ')}`);

  splices.sort((a, b) => b.start - a.start);
  let out = source;
  for (const s of splices) out = out.slice(0, s.start) + s.text + out.slice(s.end);
  if (!opts.dryRun) fs.writeFileSync(file, out);
  return { text: out, changed: entries.map((e) => e.id) };
}
