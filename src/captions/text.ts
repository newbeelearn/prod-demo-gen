export function wrapLines(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current === '') {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}

function hardSplit(text: string, fits: (t: string) => boolean): string[] {
  const pieces: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter((w) => w.length > 0)) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (fits(candidate)) {
      current = candidate;
    } else {
      if (current !== '') pieces.push(current);
      current = word;
    }
  }
  if (current !== '') pieces.push(current);
  return pieces;
}

function splitLong(unit: string, fits: (t: string) => boolean): string[] {
  const out: string[] = [];
  let current = '';
  for (const clause of unit.split(/(?<=[,;:])\s+/)) {
    const candidate = current === '' ? clause : `${current} ${clause}`;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current !== '') out.push(current);
    if (fits(clause)) {
      current = clause;
      continue;
    }
    const pieces = hardSplit(clause, fits);
    out.push(...pieces.slice(0, -1));
    current = pieces[pieces.length - 1];
  }
  if (current !== '') out.push(current);
  return out;
}

export function splitIntoCues(text: string, width: number, maxLines: number): string[] {
  const fits = (t: string): boolean => wrapLines(t, width).length <= maxLines;
  const cues: string[] = [];
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const sentence of sentences) {
    if (fits(sentence)) cues.push(sentence);
    else cues.push(...splitLong(sentence, fits));
  }
  return cues;
}

export function mergeShortCues(
  texts: string[],
  totalMs: number,
  minCueMs: number,
  fits: (t: string) => boolean,
): string[] {
  const cues = [...texts];
  let i = 0;
  while (i < cues.length && cues.length > 1) {
    const total = cues.reduce((sum, c) => sum + c.length, 0);
    const durationMs = (totalMs * cues[i].length) / total;
    if (durationMs >= minCueMs) {
      i++;
      continue;
    }
    if (i > 0 && fits(`${cues[i - 1]} ${cues[i]}`)) {
      cues.splice(i - 1, 2, `${cues[i - 1]} ${cues[i]}`);
      i -= 1;
      continue;
    }
    if (i < cues.length - 1 && fits(`${cues[i]} ${cues[i + 1]}`)) {
      cues.splice(i, 2, `${cues[i]} ${cues[i + 1]}`);
      continue;
    }
    i++;
  }
  return cues;
}
