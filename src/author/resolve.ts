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

export function matchScore(entry: SnapshotEntry, target: string): number {
  const n = clean(entry.name);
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
  const wanted = clean(target);
  const scored = entries
    .filter((e) => isUsable(e) && roleAllows(action, e.role))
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
    .filter((e) => isUsable(e) && e.name !== '' && roleAllows(action, e.role))
    .map((entry, order) => ({ entry, order, score: matchScore(entry, target) }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows) {
    if (seen.has(row.entry.name)) continue;
    seen.add(row.entry.name);
    names.push(row.entry.name);
    if (names.length >= limit) break;
  }
  return names;
}
