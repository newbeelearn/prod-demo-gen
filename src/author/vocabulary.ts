import { FLAGS, isVisible, type SnapshotEntry } from './snapshot';

export interface VocabularyView {
  text: string;
  entries: SnapshotEntry[];
  total: number;
  visible: number;
  shown: number;
  hidden: number;
}

const FILL_WORDS = ['type', 'search', 'enter', 'write', 'fill', 'find', 'filter', 'name'];
const CHECK_WORDS = ['check', 'enable', 'toggle', 'compare', 'turn'];

function stem(word: string): string {
  return word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
}

export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]{3,}|[0-9]+/g) ?? []).map(stem);
}

export function relevance(entry: SnapshotEntry, goalWords: Set<string>): number {
  const words = new Set(wordsOf(`${entry.label} ${entry.value ?? ''}`));
  let score = 0;
  for (const word of words) if (goalWords.has(word)) score += 2;
  if (['textbox', 'searchbox', 'combobox'].includes(entry.role) && FILL_WORDS.some((w) => goalWords.has(w))) score += 1;
  if (['checkbox', 'switch'].includes(entry.role) && CHECK_WORDS.some((w) => goalWords.has(w))) score += 1;
  return score;
}

export const TARGET_ROLES = [
  'button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'switch', 'combobox', 'listbox', 'option',
  'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'spinbutton', 'slider', 'treeitem', 'cell', 'gridcell', 'row',
];
const NEEDS_POINTER = ['cell', 'gridcell', 'row'];

export function isUsable(entry: SnapshotEntry): boolean {
  return (
    entry.ref !== null &&
    entry.label.trim() !== '' &&
    TARGET_ROLES.includes(entry.role) &&
    (!NEEDS_POINTER.includes(entry.role) || entry.pointer)
  );
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function describeElement(entry: SnapshotEntry): string {
  const name = entry.label === '' ? '' : ` "${shorten(entry.label, 80)}"`;
  const flags = entry.attrs.filter((a) => FLAGS.includes(a)).map((a) => ` [${a}]`).join('');
  const value = entry.value !== null && entry.value !== '' ? ` = "${shorten(entry.value, 60)}"` : '';
  const options =
    entry.options !== null && entry.options.length > 0
      ? ` [options: ${entry.options.slice(0, 15).map((o) => shorten(o, 30)).join(' | ')}${entry.options.length > 15 ? ' | ...' : ''}]`
      : '';
  return `${entry.role}${name}${flags}${value}${options}`;
}

export function renderVocabularyText(entries: SnapshotEntry[], hidden: number): string {
  const lines = entries.map(describeElement);
  if (hidden > 0) lines.push(`... (${hidden} less likely elements not shown)`);
  return lines.join('\n');
}

export function buildVocabulary(
  entries: SnapshotEntry[],
  viewport: { width: number; height: number },
  goalText: string,
  maxElements: number,
): VocabularyView {
  const usable = entries.filter(isUsable);
  const goalWords = new Set(wordsOf(goalText));
  const ranked = usable
    .map((entry, order) => ({
      entry,
      order,
      score: relevance(entry, goalWords) * 10 + (isVisible(entry, viewport.width, viewport.height) ? 3 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, maxElements);
  const chosen = ranked.map((r) => r.entry);
  const hidden = usable.length - chosen.length;
  return {
    text: renderVocabularyText(chosen, hidden),
    hidden,
    entries: chosen,
    total: usable.length,
    visible: usable.filter((e) => isVisible(e, viewport.width, viewport.height)).length,
    shown: chosen.length,
  };
}
