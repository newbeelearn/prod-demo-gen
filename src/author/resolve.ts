import { isUsable, wordsOf } from './vocabulary';
import { isVisible, type SnapshotEntry } from './snapshot';
import { roleAllows, type AuthorAction } from './statement';

export interface Resolved {
  entry: SnapshotEntry;
  score: number;
  ambiguous: boolean;
}

const ROLE_WORDS: Record<string, string[]> = {
  button: ['button'],
  textbox: ['box', 'field', 'input', 'textbox'],
  searchbox: ['box', 'field', 'search'],
  checkbox: ['checkbox', 'box', 'toggle'],
  combobox: ['dropdown', 'select', 'list', 'combobox'],
  link: ['link'],
  tab: ['tab'],
};

const clean = (text: string): string => text.toLowerCase().replace(/[.…]+$/g, '').replace(/\s+/g, ' ').trim();

const ROLE_HINTS: Record<string, string[]> = {
  button: ['button'],
  link: ['link'],
  textbox: ['textbox', 'searchbox'],
  searchbox: ['searchbox', 'textbox'],
  field: ['textbox', 'searchbox', 'combobox', 'spinbutton'],
  input: ['textbox', 'searchbox', 'spinbutton'],
  checkbox: ['checkbox', 'switch'],
  switch: ['switch', 'checkbox'],
  radio: ['radio'],
  combobox: ['combobox', 'listbox'],
  select: ['combobox', 'listbox'],
  dropdown: ['combobox', 'listbox'],
  listbox: ['listbox'],
  tab: ['tab'],
  cell: ['cell', 'gridcell'],
  option: ['option', 'menuitem'],
  menuitem: ['menuitem'],
  spinbutton: ['spinbutton'],
};

const QUOTES = `"'\u201C\u201D\u2018\u2019\``;

function unquote(text: string): string {
  const t = text.trim();
  if (t.length >= 2 && QUOTES.includes(t[0]) && QUOTES.includes(t[t.length - 1])) return t.slice(1, -1).trim();
  return t;
}

// The model often copies a whole line of the list, for example: checkbox "Compare previous"
export function parseTarget(target: string): { name: string; roles: string[] | null } {
  const t = unquote(target);
  const match = /^([A-Za-z]+)\s*["'\u201C\u2018`](.*)$/.exec(t);
  if (match !== null && ROLE_HINTS[match[1].toLowerCase()] !== undefined) {
    return { name: match[2].replace(/["'\u201D\u2019`]+$/, '').trim(), roles: ROLE_HINTS[match[1].toLowerCase()] };
  }
  return { name: t, roles: null };
}

export function matchScore(entry: SnapshotEntry, target: string): number {
  const n = clean(entry.label);
  const t = clean(target);
  if (n === '' || t === '') return 0;
  if (n === t) return 100;
  const nameWords = new Set(wordsOf(n));
  const targetWords = new Set(wordsOf(t));
  const contains = n.includes(t) || t.includes(n);
  if (nameWords.size === 0 || targetWords.size === 0) return contains ? 40 : 0;
  let shared = 0;
  for (const word of nameWords) if (targetWords.has(word)) shared++;
  if (shared === 0) return 0;
  return (40 * 2 * shared) / (nameWords.size + targetWords.size) + (contains ? 20 : 0);
}

export function resolveTarget(
  entries: SnapshotEntry[],
  action: AuthorAction,
  target: string,
  viewport: { width: number; height: number },
): Resolved | null {
  const parsed = parseTarget(target);
  const found = find(entries, action, parsed.name, parsed.roles, viewport);
  return found !== null || parsed.roles === null ? found : find(entries, action, parsed.name, null, viewport);
}

function find(
  entries: SnapshotEntry[],
  action: AuthorAction,
  target: string,
  roles: string[] | null,
  viewport: { width: number; height: number },
): Resolved | null {
  const wanted = clean(target);
  const scored = entries
    .filter((e) => isUsable(e) && roleAllows(action, e.role) && (roles === null || roles.includes(e.role)))
    .map((entry, order) => {
      const base = matchScore(entry, target);
      const roleBonus = (ROLE_WORDS[entry.role] ?? []).some((w) => wanted.split(' ').includes(w)) ? 5 : 0;
      const visibleBonus = isVisible(entry, viewport.width, viewport.height) ? 3 : 0;
      return { entry, order, base, total: base + roleBonus + visibleBonus };
    })
    .filter((s) => s.base >= 30)
    .sort((a, b) => b.total - a.total || a.order - b.order);
  if (scored.length === 0) return null;
  const [best, second] = scored;
  return { entry: best.entry, score: best.total, ambiguous: second !== undefined && second.base >= best.base - 5 };
}

export function suggestNames(entries: SnapshotEntry[], action: AuthorAction, target: string, limit: number): string[] {
  const rows = entries
    .filter((e) => isUsable(e) && roleAllows(action, e.role))
    .map((entry, order) => ({ entry, order, score: matchScore(entry, parseTarget(target).name) }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows) {
    if (seen.has(row.entry.label)) continue;
    seen.add(row.entry.label);
    names.push(row.entry.label);
    if (names.length >= limit) break;
  }
  return names;
}

export function isRoleWord(text: string): boolean {
  return ROLE_HINTS[text.trim().toLowerCase()] !== undefined;
}

export const TEXT_ROLES = ['textbox', 'searchbox', 'spinbutton'];

export function matchOption(options: string[], value: string): string | null {
  const wanted = value.trim().toLowerCase();
  if (wanted === '') return null;
  const exact = options.find((o) => o.trim().toLowerCase() === wanted);
  if (exact !== undefined) return exact;
  const near = options.filter((o) => {
    const t = o.trim().toLowerCase();
    return wanted.length >= 3 && t.length >= 3 && (t.startsWith(wanted) || wanted.startsWith(t));
  });
  return near.length === 1 ? near[0] : null;
}
