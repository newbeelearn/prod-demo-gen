export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
  box: Box | null;
  absBox: Box | null;
  placeholder: string | null;
  label: string;
  options: string[] | null;
  optionsInfo: string | null;
  line: number;
}

const LINE = /^(\s*)- (.*)$/;
const KEY = /^([a-zA-Z][\w-]*)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)$/;
export const FLAGS = ['checked', 'disabled', 'expanded', 'selected', 'pressed', 'active'];
export const INPUT_ROLES = ['textbox', 'searchbox', 'combobox', 'spinbutton', 'checkbox', 'radio', 'switch', 'slider', 'listbox'];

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

function parseBox(text: string | undefined): Box | null {
  if (text === undefined) return null;
  const parts = text.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

export function parseSnapshot(text: string): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  const stack: SnapshotEntry[] = [];
  const rawLines = text.split('\n');
  for (let lineNo = 0; lineNo < rawLines.length; lineNo++) {
    const line = rawLines[lineNo];
    const match = LINE.exec(line);
    if (match === null) continue;
    const { key, after } = splitKey(match[2]);
    if (key === '/placeholder') {
      const owner = stack[Math.floor(match[1].length / 2) - 1];
      if (owner !== undefined && after.startsWith(': ')) owner.placeholder = unquoteValue(after.slice(2));
      continue;
    }
    const parts = KEY.exec(key);
    if (parts === null) continue;
    const attrs: string[] = [];
    let ref: string | null = null;
    let pointer = false;
    let box: Box | null = null;
    for (const attr of parts[3].matchAll(/\[([^\]=]+)(?:=([^\]]*))?\]/g)) {
      if (attr[1] === 'ref') ref = attr[2] ?? null;
      else if (attr[1] === 'cursor') pointer = attr[2] === 'pointer';
      else if (attr[1] === 'box') box = parseBox(attr[2]);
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
    const depth = Math.floor(match[1].length / 2);
    stack.length = depth;
    let absBox: Box | null = box;
    if (box !== null) {
      for (const ancestor of stack) {
        if (ancestor !== undefined && ancestor.role === 'iframe' && ancestor.box !== null) {
          absBox = { ...absBox!, x: absBox!.x + ancestor.box.x, y: absBox!.y + ancestor.box.y };
        }
      }
    }
    const entry: SnapshotEntry = {
      index: entries.length,
      depth,
      role: parts[1],
      name,
      ref,
      frame: ref === null ? '' : frameOf(ref),
      attrs,
      pointer,
      value: after.startsWith(': ') ? unquoteValue(after.slice(2)) : null,
      box,
      absBox,
      placeholder: null,
      label: '',
      options: null,
      optionsInfo: null,
      line: lineNo,
    };
    if (parts[1] === 'option' && name !== '') {
      const owner = stack[depth - 1];
      if (owner !== undefined && (owner.role === 'combobox' || owner.role === 'listbox')) {
        (owner.options ??= []).push(name);
      }
    }
    entries.push(entry);
    stack[depth] = entry;
  }
  const unnamed = new Map<string, number>();
  for (const entry of entries) {
    if (entry.name !== '') entry.label = entry.name;
    else if (entry.placeholder !== null) entry.label = entry.placeholder;
    else if (entry.ref !== null && INPUT_ROLES.includes(entry.role)) {
      const k = (unnamed.get(entry.role) ?? 0) + 1;
      unnamed.set(entry.role, k);
      entry.label = `${entry.role} ${k}`;
    }
  }
  return entries;
}

export function isVisible(entry: SnapshotEntry, width: number, height: number): boolean {
  const box = entry.absBox;
  if (box === null) return true;
  return box.width > 0 && box.height > 0 && box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0;
}
