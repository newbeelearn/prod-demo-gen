import * as fs from 'node:fs';
import { fileHash, hashText, markerIdOf, parseSpec, unawaitedDemoCall } from './source';

export interface OutlineItem {
  index: number;
  line: number;
  kind: 'marker' | 'statement';
  markerId: string | null;
  text: string;
  summary: string;
  hash: string;
  anchor: string;
  warning?: string;
}

export interface OutlineResult {
  fileHash: string;
  items: OutlineItem[];
}

export function compactText(text: string, max: number = 160): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? collapsed.slice(0, max - 3) + '...' : collapsed;
}

const Q = `(?:'([^']*)'|"([^"]*)")`;

const TARGETS: { re: RegExp; label: (m: RegExpExecArray) => string }[] = [
  {
    re: new RegExp(`getByRole\\('([A-Za-z]+)'(?:,\\s*\\{[^}]*?name:\\s*${Q})?`, 'g'),
    label: (m) => {
      const name = m[2] ?? m[3];
      return name !== undefined ? `${m[1]} "${name}"` : m[1];
    },
  },
  { re: new RegExp(`getByText\\(${Q}`, 'g'), label: (m) => `text "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByLabel\\(${Q}`, 'g'), label: (m) => `field "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByPlaceholder\\(${Q}`, 'g'), label: (m) => `field "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByTitle\\(${Q}`, 'g'), label: (m) => `element titled "${m[1] ?? m[2]}"` },
  { re: new RegExp(`getByTestId\\(${Q}`, 'g'), label: (m) => `element "${m[1] ?? m[2]}"` },
  { re: new RegExp(`locator\\(${Q}`, 'g'), label: (m) => `element "${m[1] ?? m[2]}"` },
];

const VERBS: Record<string, string> = {
  click: 'click',
  dblclick: 'double-click',
  check: 'check',
  uncheck: 'uncheck',
  hover: 'hover over',
  press: 'press a key in',
  pressSequentially: 'type into',
};

export function summarize(statementText: string): string {
  const text = statementText.replace(/\s+/g, ' ').trim();

  let action: { name: string; index: number; end: number } | null = null;
  const actionRe = /\.(goto|click|dblclick|fill|check|uncheck|selectOption|setInputFiles|hover|press|pressSequentially)\(/g;
  for (let m = actionRe.exec(text); m !== null; m = actionRe.exec(text)) {
    action = { name: m[1], index: m.index, end: m.index + m[0].length };
  }
  if (action === null) return compactText(text, 80);

  const argument = new RegExp(`^${Q}`).exec(text.slice(action.end));
  const argValue = argument !== null ? (argument[1] ?? argument[2]) : undefined;
  if (action.name === 'goto') return argValue !== undefined ? `open "${argValue}"` : 'open a page';

  let target: { index: number; label: string } | null = null;
  for (const t of TARGETS) {
    t.re.lastIndex = 0;
    for (let m = t.re.exec(text); m !== null; m = t.re.exec(text)) {
      if (target === null || m.index > target.index) target = { index: m.index, label: t.label(m) };
    }
  }
  const label = target !== null ? target.label : 'the page';

  if (action.name === 'fill') return argValue !== undefined ? `fill ${label} with "${argValue}"` : `fill ${label}`;
  if (action.name === 'selectOption') {
    return argValue !== undefined ? `select "${argValue}" in ${label}` : `select an option in ${label}`;
  }
  if (action.name === 'press') return argValue !== undefined ? `press ${argValue} in ${label}` : `press a key in ${label}`;
  if (action.name === 'setInputFiles') return `upload files to ${label}`;
  return `${VERBS[action.name]} ${label}`;
}

export function outlineSource(source: string, label: string): OutlineResult {
  const spec = parseSpec(source, label);
  const seen = new Map<string, number>();
  const items = spec.statements.map((statement, index): OutlineItem => {
    const raw = source.slice(statement.start, statement.end);
    const hash = hashText(raw);
    const occurrence = (seen.get(hash) ?? 0) + 1;
    seen.set(hash, occurrence);
    const markerId = markerIdOf(statement);
    return {
      index,
      line: statement.loc.start.line,
      kind: markerId !== null ? 'marker' : 'statement',
      markerId,
      text: compactText(raw, 200),
      summary: markerId !== null ? `marker "${markerId}"` : summarize(raw),
      hash,
      anchor: `${occurrence}:${hash.slice(0, 6)}`,
      ...(unawaitedDemoCall(statement) !== null
        ? { warning: `${unawaitedDemoCall(statement)}() is not awaited; add "await" in front of it` }
        : {}),
    };
  });
  return { fileHash: fileHash(source), items };
}

export function outlineSpec(file: string): OutlineResult {
  return outlineSource(fs.readFileSync(file, 'utf8'), file);
}

export function formatOutline(items: OutlineItem[]): string {
  return items
    .map(
      (i) =>
        `[${i.index}] ${i.anchor} L${i.line} ${i.summary}${i.warning !== undefined ? `  !! ${i.warning}` : ''}`,
    )
    .join('\n');
}
