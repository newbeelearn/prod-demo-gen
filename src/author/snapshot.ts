export interface SnapshotEntry {
  index: number;
  depth: number;
  role: string;
  name: string;
  ref: string | null;
  frame: string;
  attrs: string[];
  pointer: boolean;
  value: string | null;
}

const LINE = /^(\s*)- (.*)$/;
const KEY = /^([a-zA-Z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)$/;
const FLAGS = ['checked', 'disabled', 'expanded', 'selected', 'pressed', 'active'];

export function frameOf(ref: string): string {
  const match = /^(f\d+)e\d+$/.exec(ref);
  return match === null ? '' : match[1];
}

function splitKey(rest: string): { key: string; after: string } {
  if (rest.startsWith("'")) {
    let key = '';
    let i = 1;
    for (; i < rest.length; i++) {
      if (rest[i] === "'") {
        if (rest[i + 1] === "'") {
          key += "'";
          i++;
          continue;
        }
        break;
      }
      key += rest[i];
    }
    return { key, after: rest.slice(i + 1) };
  }
  const colon = rest.search(/:(\s|$)/);
  return colon < 0 ? { key: rest, after: '' } : { key: rest.slice(0, colon), after: rest.slice(colon) };
}

function unquoteValue(text: string): string {
  if (text.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // keep the raw text
    }
  }
  return text;
}

export function parseSnapshot(text: string): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  for (const line of text.split('\n')) {
    const match = LINE.exec(line);
    if (match === null) continue;
    const { key, after } = splitKey(match[2]);
    const parts = KEY.exec(key);
    if (parts === null) continue;
    const attrs: string[] = [];
    let ref: string | null = null;
    let pointer = false;
    for (const attr of parts[3].matchAll(/\[([^\]=]+)(?:=([^\]]*))?\]/g)) {
      if (attr[1] === 'ref') ref = attr[2] ?? null;
      else if (attr[1] === 'cursor') pointer = attr[2] === 'pointer';
      else if (attr[1] === 'level') attrs.push(`level=${attr[2]}`);
      else if (FLAGS.includes(attr[1])) attrs.push(attr[1]);
    }
    let name = '';
    if (parts[2] !== undefined) {
      try {
        name = JSON.parse(parts[2]) as string;
      } catch {
        name = parts[2].slice(1, -1);
      }
    }
    entries.push({
      index: entries.length,
      depth: Math.floor(match[1].length / 2),
      role: parts[1],
      name,
      ref,
      frame: ref === null ? '' : frameOf(ref),
      attrs,
      pointer,
      value: after.startsWith(': ') ? unquoteValue(after.slice(2)) : null,
    });
  }
  return entries;
}

const CONTEXT_ROLES = ['heading', 'dialog', 'alertdialog', 'tabpanel'];

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export interface ElementsView {
  text: string;
  refs: string[];
  shown: number;
  total: number;
}

export function elementsView(entries: SnapshotEntry[], maxElements: number): ElementsView {
  const lines: string[] = [];
  const refs: string[] = [];
  let total = 0;
  for (const entry of entries) {
    const isRef = entry.ref !== null;
    if (isRef && entry.name === '' && (entry.role === 'generic' || entry.role === 'iframe')) continue;
    if (!isRef && !CONTEXT_ROLES.includes(entry.role)) continue;
    total++;
    if (lines.length >= maxElements) continue;
    const name = entry.name === '' ? '' : ` "${shorten(entry.name, 80)}"`;
    if (isRef) {
      const flags = entry.attrs.filter((a) => FLAGS.includes(a)).map((a) => ` [${a}]`).join('');
      const value = entry.value !== null && entry.value !== '' ? ` = "${shorten(entry.value, 60)}"` : '';
      lines.push(`${entry.ref} ${entry.role}${name}${flags}${value}`);
      refs.push(entry.ref as string);
    } else {
      lines.push(`(${entry.role}${name})`);
    }
  }
  if (total > lines.length) lines.push(`... (${total - lines.length} more elements not shown)`);
  return { text: lines.join('\n'), refs, shown: refs.length, total: total - entries.filter((e) => e.ref === null && CONTEXT_ROLES.includes(e.role)).length };
}
