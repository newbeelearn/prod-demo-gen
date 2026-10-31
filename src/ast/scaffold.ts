import type { Edit } from './edits';
import type { OutlineItem } from './outline';

export function scaffoldEdits(items: OutlineItem[], every: number): Edit[] {
  if (!Number.isInteger(every) || every < 1) throw new Error('--every must be a positive integer');
  const used = new Set(items.filter((i) => i.markerId !== null).map((i) => i.markerId as string));
  const edits: Edit[] = [];
  let sinceMarker = every;
  let next = 1;
  for (const item of items) {
    if (item.kind === 'marker') {
      sinceMarker = 0;
      continue;
    }
    if (sinceMarker >= every) {
      while (used.has(`step-${next}`)) next++;
      const id = `step-${next}`;
      used.add(id);
      edits.push({ insertBefore: item.index, id });
      sinceMarker = 0;
    }
    sinceMarker++;
  }
  return edits;
}
