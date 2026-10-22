function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyPronunciations(text: string, dict: Record<string, string>): string {
  const keys = Object.keys(dict)
    .filter((k) => k.length > 0)
    .sort((a, b) => b.length - a.length);
  if (keys.length === 0) return text;
  const pattern = new RegExp(`(?<![A-Za-z0-9])(?:${keys.map(escapeRegExp).join('|')})(?![A-Za-z0-9])`, 'g');
  return text.replace(pattern, (match) => dict[match]);
}

export function normalizeSpeech(text: string, dict: Record<string, string> = {}): string {
  return applyPronunciations(text, dict)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}