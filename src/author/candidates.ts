import { FLAGS, isVisible, type SnapshotEntry } from './snapshot';

export interface Candidate {
  n: number;
  entry: SnapshotEntry;
}

export interface CandidateView {
  text: string;
  candidates: Candidate[];
  total: number;
  visible: number;
  shown: number;
}

const CONTEXT_ROLES = ['heading', 'dialog', 'alertdialog', 'tabpanel'];
const FILL_WORDS = ['type', 'search', 'enter', 'write', 'fill', 'find', 'filter', 'name'];
const CHECK_WORDS = ['check', 'enable', 'toggle', 'compare', 'turn'];

function stem(word: string): string {
  return word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
}

export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).map(stem);
}

export function relevance(entry: SnapshotEntry, goalWords: Set<string>): number {
  const words = new Set(wordsOf(`${entry.name} ${entry.value ?? ''}`));
  let score = 0;
  for (const word of words) if (goalWords.has(word)) score += 2;
  if (['textbox', 'searchbox', 'combobox'].includes(entry.role) && FILL_WORDS.some((w) => goalWords.has(w))) score += 1;
  if (['checkbox', 'switch'].includes(entry.role) && CHECK_WORDS.some((w) => goalWords.has(w))) score += 1;
  return score;
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function buildCandidates(
  entries: SnapshotEntry[],
  viewport: { width: number; height: number },
  goalText: string,
  maxElements: number,
): CandidateView {
  const usable = entries.filter(
    (e) => e.ref !== null && !(e.name === '' && (e.role === 'generic' || e.role === 'iframe')),
  );
  const visible = usable.filter((e) => isVisible(e, viewport.width, viewport.height));
  let chosen = visible;
  if (visible.length > maxElements) {
    const goalWords = new Set(wordsOf(goalText));
    const ranked = visible
      .map((entry, order) => ({ entry, order, score: relevance(entry, goalWords) }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, maxElements)
      .sort((a, b) => a.order - b.order);
    chosen = ranked.map((r) => r.entry);
  }
  const candidates: Candidate[] = chosen.map((entry, i) => ({ n: i + 1, entry }));
  const byIndex = new Map(candidates.map((c) => [c.entry.index, c]));

  const lines: string[] = [];
  const contexts = entries.filter((e) => e.ref === null && CONTEXT_ROLES.includes(e.role) && isVisible(e, viewport.width, viewport.height)).slice(0, 10);
  const merged = [...chosen.map((entry) => ({ entry, candidate: byIndex.get(entry.index) })), ...contexts.map((entry) => ({ entry, candidate: undefined }))].sort(
    (a, b) => a.entry.index - b.entry.index,
  );
  for (const { entry, candidate } of merged) {
    const name = entry.name === '' ? '' : ` "${shorten(entry.name, 80)}"`;
    if (candidate !== undefined) {
      const flags = entry.attrs.filter((a) => FLAGS.includes(a)).map((a) => ` [${a}]`).join('');
      const value = entry.value !== null && entry.value !== '' ? ` = "${shorten(entry.value, 60)}"` : '';
      lines.push(`${candidate.n} ${entry.role}${name}${flags}${value}`);
    } else {
      lines.push(`(${entry.role}${name})`);
    }
  }
  if (visible.length > chosen.length) lines.push(`... (${visible.length - chosen.length} less likely elements not shown)`);
  return { text: lines.join('\n'), candidates, total: usable.length, visible: visible.length, shown: candidates.length };
}
