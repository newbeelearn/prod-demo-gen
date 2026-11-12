import type { Brief } from './brief';

const STOP = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'you', 'your', 'have', 'was', 'will', 'what', 'when',
  'then', 'into', 'our', 'not', 'can', 'all', 'but', 'they', 'their', 'them', 'its', 'also', 'each', 'more', 'some',
  'which', 'about', 'here', 'there', 'were', 'been', 'just', 'like', 'one', 'two', 'now', 'how', 'who', 'why',
]);

export function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function contentWords(text: string): string[] {
  return words(text).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared / (a.size + b.size - shared);
}

export function hardProblems(text: string, rules: { minChars: number; maxChars: number }): string[] {
  const problems: string[] = [];
  const t = text.trim();
  if (t.length < rules.minChars) problems.push(`too short (${t.length} characters, at least ${rules.minChars})`);
  if (t.length > rules.maxChars) problems.push(`too long (${t.length} characters, at most ${rules.maxChars})`);
  if (/\n/.test(t)) problems.push('must be one paragraph without line breaks');
  if (/[*_`#]|^\s*[-\u2022]\s|^\s*\d+\.\s/.test(t)) problems.push('must be plain text without markdown');
  if (/\p{Extended_Pictographic}/u.test(t)) problems.push('must not contain emoji');
  if (/^["\u201C'\u2018].*["\u201D'\u2019]$/.test(t)) problems.push('must not be wrapped in quotation marks');
  if (/todo|lorem ipsum|\.\.\./i.test(t)) problems.push('must not contain placeholders');
  if (!/[.!?]["')\u201D\u2019]?$/ .test(t)) problems.push('must end with a complete sentence (it ends without . ! or ?)');
  if (
    /[A-Za-z]/.test(t) &&
    /[\u0400-\u04FF\u0590-\u06FF\u0900-\u097F\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(t)
  ) {
    problems.push('mixes English with characters of another script');
  }
  if (/[{}<>]|=>|::|nth-child|locator|css selector|\bdiv\b|\.[a-z]+-[a-z]+/i.test(t)) {
    problems.push('must not mention code, selectors or element names');
  }
  return problems;
}

export function groundingTokens(b: Brief): Set<string> {
  const parts: string[] = [];
  for (const step of b.steps) for (const m of step.matchAll(/"([^"]*)"/g)) parts.push(m[1]);
  if (b.ai) parts.push(b.ai.hint ?? '', b.ai.context ?? '');
  if (b.change) parts.push(...b.change.added, ...b.change.removed);
  if (b.facts) parts.push(...b.facts.facts, b.facts.change);
  return new Set(parts.flatMap(contentWords));
}

function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/,/g, ''));
}

function sceneTexts(b: Brief): string[] {
  const texts: string[] = [...b.steps, b.title ?? '', b.description ?? '', b.context ?? '', b.textAfter ?? ''];
  if (b.ai) texts.push(b.ai.hint ?? '', b.ai.context ?? '', b.ai.instructions ?? '');
  if (b.change) texts.push(...b.change.added, ...b.change.removed);
  if (b.facts) texts.push(...b.facts.facts, b.facts.change);
  for (const p of b.previous) texts.push(p.narration);
  return texts;
}

export function exampleVocabulary(examples: { user: string }[]): string[] {
  const out = new Set<string>();
  for (const example of examples) {
    for (const match of example.user.matchAll(/^Product:\s*(.+)$/gm)) {
      for (const word of contentWords(match[1])) out.add(word);
    }
  }
  return [...out];
}

export function softProblems(text: string, b: Brief, foreignWords: string[] = []): string[] {
  const problems: string[] = [];

  const tokens = groundingTokens(b);
  const narrationWords = new Set(contentWords(text));
  if (tokens.size > 0 && ![...narrationWords].some((w) => tokens.has(w))) {
    problems.push('does not refer to anything from this scene');
  }

  const texts = sceneTexts(b);
  const allowed = new Set<string>(texts.flatMap(numbersIn));
  for (const n of new Set(numbersIn(text))) {
    if (!allowed.has(n)) problems.push(`mentions the number ${n}, which is not in the scene information`);
  }

  const vocabulary = new Set(texts.flatMap(contentWords));
  for (const word of foreignWords) {
    if (narrationWords.has(word) && !vocabulary.has(word)) {
      problems.push(`mentions "${word}", which comes from the prompt examples and not from this scene`);
    }
  }

  const previous = b.previous[b.previous.length - 1];
  if (previous !== undefined) {
    const mine = words(text);
    const theirs = words(previous.narration);
    if (mine.length >= 3 && theirs.length >= 3 && mine.slice(0, 3).join(' ') === theirs.slice(0, 3).join(' ')) {
      problems.push('starts like the previous narration');
    }
    if (jaccard(new Set(contentWords(text)), new Set(contentWords(previous.narration))) > 0.5) {
      problems.push('is very similar to the previous narration');
    }
  }
  return problems;
}

export function narrationProblems(text: string, b: Brief): { hard: string[]; soft: string[] } {
  return { hard: hardProblems(text, b), soft: softProblems(text, b) };
}

export function trimToSentences(text: string, maxChars: number, minChars: number): string | null {
  const t = text.trim();
  if (t.length <= maxChars) return null;
  const parts = t.split(/(?<=[.!?]["')\u201D\u2019]?)\s+/);
  let out = '';
  for (const part of parts) {
    const candidate = out === '' ? part : `${out} ${part}`;
    if (candidate.length > maxChars) break;
    out = candidate;
  }
  return out.length >= minChars && out.length < t.length ? out : null;
}
