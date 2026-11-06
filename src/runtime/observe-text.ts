export interface TextBox {
  text: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export const FULL_TEXT_SCRIPT = 'document.body ? document.body.innerText : ""';

export const VISIBLE_TEXT_SCRIPT = String.raw`(() => {
  const out = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => !el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const inView = (r) => r.width >= 1 && r.height >= 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  const uncovered = (el, r) => {
    const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), vh - 1);
    const hit = document.elementFromPoint(x, y);
    return !hit || el.contains(hit) || hit.contains(el);
  };
  const root = document.body || document.documentElement;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    const el = node.parentElement;
    if (!text || !el || !visible(el) || el.closest('select')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (inView(r) && uncovered(el, r)) out.push({ text: text, top: r.top, left: r.left, width: r.width, height: r.height });
  }
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'password' || type === 'hidden' || type === 'button' || type === 'submit' || type === 'reset' || type === 'file') continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (!inView(r) || !uncovered(el, r)) continue;
    const name = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
    const labelled = !!(el.labels && el.labels.length > 0);
    let text = '';
    if (type === 'checkbox' || type === 'radio') {
      text = (el.checked ? '[x]' : '[ ]') + (!labelled && name ? ' ' + name : '');
    } else {
      let value = el.value || '';
      if (el.tagName === 'SELECT') {
        value = el.selectedOptions && el.selectedOptions[0] ? el.selectedOptions[0].text.trim() : '';
      }
      const label = labelled ? '' : name;
      if (label) text = '[' + label + (value ? ': ' + value : '') + ']';
      else if (value) text = '[' + value + ']';
    }
    if (text) out.push({ text: text, top: r.top, left: r.left, width: r.width, height: r.height });
  }
  return out;
})()`;

export function rowsFromBoxes(boxes: TextBox[]): string {
  const sorted = [...boxes].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: { center: number; height: number; items: TextBox[] }[] = [];
  for (const box of sorted) {
    const center = box.top + box.height / 2;
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(center - row.center) <= Math.max(4, Math.min(box.height, row.height) * 0.6)) {
      row.items.push(box);
      row.center = (row.center * (row.items.length - 1) + center) / row.items.length;
    } else {
      rows.push({ center, height: box.height, items: [box] });
    }
  }
  return rows
    .map((row) => {
      const items = [...row.items].sort((a, b) => a.left - b.left);
      let line = items[0].text;
      for (let i = 1; i < items.length; i++) {
        const gap = items[i].left - (items[i - 1].left + items[i - 1].width);
        line += (gap > -2 && gap < 1.5 ? '' : ' | ') + items[i].text;
      }
      return line;
    })
    .join('\n');
}
