export interface TextChange {
  added: string[];
  removed: string[];
  truncated: boolean;
}

export function clipLine(line: string, max: number = 120): string {
  return line.length > max ? line.slice(0, max - 3) + '...' : line;
}

function linesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function diffText(before: string, after: string, maxLines: number): TextChange {
  const beforeLines = linesOf(before);
  const afterLines = linesOf(after);
  const beforeSet = new Set(beforeLines);
  const afterSet = new Set(afterLines);
  const added = unique(afterLines.filter((line) => !beforeSet.has(line)));
  const removed = unique(beforeLines.filter((line) => !afterSet.has(line)));
  const removedLimit = Math.max(1, Math.floor(maxLines / 3));
  return {
    added: added.slice(0, maxLines).map((line) => clipLine(line)),
    removed: removed.slice(0, removedLimit).map((line) => clipLine(line)),
    truncated: added.length > maxLines || removed.length > removedLimit,
  };
}

export function trimText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const newline = cut.lastIndexOf('\n');
  const base = newline > maxChars * 0.5 ? cut.slice(0, newline) : cut;
  return base.trimEnd() + '\n[...]';
}
