// While recording, a small script in the page reports where each click, typing and select happens, so that
// the render can move the camera there. It can also draw a ring where a click lands. Nothing else is changed.

export interface PageAction {
  kind: 'click' | 'type' | 'select';
  x: number;
  y: number;
  box: { x: number; y: number; width: number; height: number } | null;
}

export const ACTION_BINDING = '__pdgAction';

export function actionScript(opts: { ripple: boolean; color: string }): string {
  const cfg = JSON.stringify({ ripple: opts.ripple, color: opts.color });
  return String.raw`(() => {
  if (window.__pdgActionsInstalled) return;
  window.__pdgActionsInstalled = true;
  const cfg = ${cfg};
  const TEXT = 'input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]),textarea,[contenteditable=""],[contenteditable="true"]';
  const CONTROL = 'button,a,input,select,textarea,label,summary,[role],[contenteditable=""],[contenteditable="true"],[tabindex]';
  const send = (kind, el, x, y) => {
    try {
      const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      const box = r && r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      const p = window.${ACTION_BINDING} && window.${ACTION_BINDING}({ kind, x, y, box });
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  };
  const ripple = (x, y) => {
    const d = document.createElement('div');
    d.setAttribute('aria-hidden', 'true');
    d.style.cssText = 'position:fixed;left:' + (x - 8) + 'px;top:' + (y - 8) + 'px;width:16px;height:16px;border-radius:50%;' +
      'border:3px solid ' + cfg.color + ';box-sizing:border-box;pointer-events:none;z-index:2147483647;' +
      'transition:transform 450ms ease-out,opacity 450ms ease-out;';
    (document.body || document.documentElement).appendChild(d);
    requestAnimationFrame(() => requestAnimationFrame(() => { d.style.transform = 'scale(3.5)'; d.style.opacity = '0'; }));
    setTimeout(() => d.remove(), 600);
  };
  addEventListener('pointerdown', (e) => {
    const el = e.target && e.target.closest ? e.target.closest(CONTROL) || e.target : e.target;
    send('click', el, e.clientX, e.clientY);
    if (cfg.ripple) ripple(e.clientX, e.clientY);
  }, true);
  addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el || !el.matches || !el.matches(TEXT)) return;
    const r = el.getBoundingClientRect();
    send('type', el, r.x + r.width / 2, r.y + r.height / 2);
  }, true);
  addEventListener('change', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'SELECT') return;
    const r = el.getBoundingClientRect();
    send('select', el, r.x + r.width / 2, r.y + r.height / 2);
  }, true);
})();`;
}

// Moves a point or box reported inside an iframe into the coordinates of the page.
export function offsetAction(action: PageAction, dx: number, dy: number): PageAction {
  return {
    kind: action.kind,
    x: action.x + dx,
    y: action.y + dy,
    box: action.box === null ? null : { ...action.box, x: action.box.x + dx, y: action.box.y + dy },
  };
}

export function isPageAction(value: unknown): value is PageAction {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    (v.kind === 'click' || v.kind === 'type' || v.kind === 'select') &&
    typeof v.x === 'number' &&
    Number.isFinite(v.x) &&
    typeof v.y === 'number' &&
    Number.isFinite(v.y)
  );
}
