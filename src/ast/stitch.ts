import { applyInsertions, insertionPoint } from './insert';
import { outlineSource, type OutlineItem } from './outline';
import { isGotoStatement } from './recorded';
import { parseSpec } from './source';

export type StitchMode = { kind: 'append' } | { kind: 'after'; scene: string } | { kind: 'replace'; scene: string };

export interface StitchChoice {
  label: string;
  mode: StitchMode;
}

export interface StitchResult {
  text: string;
  inserted: number;
  removed: number;
  droppedGoto: boolean;
}

const isEnd = (item: OutlineItem): boolean => item.kind === 'statement' && /^await demo\.end\(/.test(item.text);
const isWait = (item: OutlineItem): boolean => item.kind === 'statement' && /^await demo\.wait\(/.test(item.text);
const isOpen = (item: OutlineItem): boolean => item.kind === 'statement' && item.summary.startsWith('open ');

export function realStatementCount(items: OutlineItem[]): number {
  return items.filter((item) => item.kind === 'statement' && !isEnd(item) && !isWait(item) && !isOpen(item)).length;
}

export function stitchChoices(items: OutlineItem[]): StitchChoice[] {
  const choices: StitchChoice[] = [{ label: 'append before demo.end()', mode: { kind: 'append' } }];
  for (const item of items) {
    if (item.markerId === null) continue;
    choices.push({ label: `after the scene "${item.markerId}"`, mode: { kind: 'after', scene: item.markerId } });
    choices.push({
      label: `replace the statements of the scene "${item.markerId}"`,
      mode: { kind: 'replace', scene: item.markerId },
    });
  }
  return choices;
}

export function describeMode(mode: StitchMode): string {
  if (mode.kind === 'append') return 'before demo.end()';
  if (mode.kind === 'after') return `after the scene "${mode.scene}"`;
  return `replacing the statements of scene "${mode.scene}"`;
}

function endOfScene(items: OutlineItem[], markerIndex: number): number {
  for (let i = markerIndex + 1; i < items.length; i++) {
    if (items[i].kind === 'marker' || isEnd(items[i])) return i;
  }
  return items.length;
}

export function stitchSource(source: string, recorded: string[][], mode: StitchMode, label: string): StitchResult {
  const spec = parseSpec(source, label);
  const items = outlineSource(source, label).items;

  let statements = recorded;
  let droppedGoto = false;
  if (items.some(isOpen) && statements.length > 0 && isGotoStatement(statements[0])) {
    statements = statements.slice(1);
    droppedGoto = true;
  }
  if (statements.length === 0) {
    throw new Error('nothing to insert: the recorded file has no statements besides the page opening');
  }
  const lines = statements.flat();
  const inserted = statements.length;

  if (mode.kind === 'append') {
    let index = items.length;
    while (index > 0 && isEnd(items[index - 1])) index--;
    return { text: applyInsertions(spec, new Map([[index, lines]])), inserted, removed: 0, droppedGoto };
  }

  const markerIndex = items.findIndex((item) => item.markerId === mode.scene);
  if (markerIndex < 0) {
    const ids = items.map((item) => item.markerId).filter((id): id is string => id !== null);
    throw new Error(`scene "${mode.scene}" not found (scenes: ${ids.join(', ') || 'none'})`);
  }
  const boundary = endOfScene(items, markerIndex);
  const from = markerIndex + 1;

  if (mode.kind === 'after' || boundary === from) {
    return { text: applyInsertions(spec, new Map([[boundary, lines]])), inserted, removed: 0, droppedGoto };
  }

  const first = insertionPoint(spec, from);
  const last = spec.statements[boundary - 1];
  let lineEnd = source.indexOf('\n', last.end);
  lineEnd = lineEnd === -1 ? source.length : lineEnd + 1;
  const rest = source.slice(last.end, lineEnd).trim();
  if (rest !== '' && !rest.startsWith('//')) {
    throw new Error(`cannot replace: the last statement of scene "${mode.scene}" shares its line with other code`);
  }
  const text =
    source.slice(0, first.offset) + lines.map((line) => first.indent + line + spec.eol).join('') + source.slice(lineEnd);
  return { text, inserted, removed: boundary - from, droppedGoto };
}
