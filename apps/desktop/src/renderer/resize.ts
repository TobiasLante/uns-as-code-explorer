// Two-column areas get their width by mouse: drag the gap between the columns, a double click there gives the default back.
// The width is a CSS variable on :root (the CSP allows no inline style; set through the CSSOM it is fine), so areas the
// renderer draws again later keep it. Remembered per viewer in localStorage — a convenience, the page works without it.

export interface Split { selector: string; key: string; side: 'left' | 'right' }
// the fixed column of each area; its default width stays in style.css (var(--rz-<key>, default))
export const SPLITS: Split[] = [
  { selector: '.split', key: 'follow', side: 'left' },
  { selector: '.with-panel', key: 'topics', side: 'right' },
  { selector: '.mx-split', key: 'mx-panel', side: 'right' },
  { selector: '.mx-ent-split', key: 'mx-plant', side: 'left' },
  { selector: '.mx-ent-grid', key: 'mx-ent', side: 'left' },
];
export const MIN = 160;
const STORE = 'explorer.widths';

/** the width of the fixed column when the gap is dragged to x; both columns keep at least MIN */
export function widthAt(side: Split['side'], x: number, box: { left: number; right: number }, gap: number): number {
  const w = side === 'left' ? x - box.left - gap / 2 : box.right - x - gap / 2;
  const max = box.right - box.left - gap - MIN;
  return Math.round(Math.max(MIN, Math.min(max, w)));
}

// the two visible columns of an area and whether x lies in the gap between them
function gapAt(el: Element, x: number): boolean {
  const cols = [...el.children].filter((c) => (c as HTMLElement).offsetParent !== null);
  if (cols.length !== 2) return false;
  const a = cols[0]!.getBoundingClientRect(), b = cols[1]!.getBoundingClientRect();
  return a.width > 0 && b.width > 0 && x >= a.right - 2 && x <= b.left + 2;
}

function load(): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(STORE) ?? '{}'); return typeof v === 'object' && v !== null ? v : {}; } catch { return {}; }
}
function save(w: Record<string, number>): void {
  try { localStorage.setItem(STORE, JSON.stringify(w)); } catch { /* no storage: the width lasts until the window closes */ }
}

export function initResize(doc: Document): void {
  const root = doc.documentElement;
  const widths = load();
  const apply = (key: string) => (widths[key] ? root.style.setProperty(`--rz-${key}`, `${widths[key]}px`) : root.style.removeProperty(`--rz-${key}`));
  for (const s of SPLITS) apply(s.key);
  // the area under the mouse whose gap it is on (the gap belongs to the area itself, not to a column)
  const hit = (e: MouseEvent): { el: HTMLElement; s: Split } | undefined => {
    const el = e.target as HTMLElement;
    const s = SPLITS.find((x) => el.matches?.(x.selector));
    return s && gapAt(el, e.clientX) ? { el, s } : undefined;
  };
  let drag: { el: HTMLElement; s: Split } | undefined;
  doc.addEventListener('mousemove', (e) => {
    if (drag) {
      const box = drag.el.getBoundingClientRect();
      widths[drag.s.key] = widthAt(drag.s.side, e.clientX, box, parseFloat(getComputedStyle(drag.el).columnGap) || 0);
      apply(drag.s.key);
      return;
    }
    doc.querySelectorAll('.rz-hot').forEach((x) => x.classList.remove('rz-hot'));
    hit(e)?.el.classList.add('rz-hot');
  });
  doc.addEventListener('mousedown', (e) => {
    const h = e.button === 0 ? hit(e) : undefined;
    if (!h) return;
    e.preventDefault();
    drag = h;
    doc.body.classList.add('rz-drag');
  });
  doc.addEventListener('mouseup', () => {
    if (!drag) return;
    drag = undefined;
    doc.body.classList.remove('rz-drag');
    save(widths);
  });
  doc.addEventListener('dblclick', (e) => {
    const h = hit(e);
    if (!h) return;
    delete widths[h.s.key];
    apply(h.s.key);
    save(widths);
  });
}
