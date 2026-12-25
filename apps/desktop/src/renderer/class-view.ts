// 0.3.0 the class view (approved canvas, board E-flow step 3): a class's properties with their type, their role and the ISA-95 / B2MML
// path the model maps them to — and, as a second tab, the class's file as it is in the model git (read only, the whole text). Everything
// comes from the class's own file; nothing is derived by the Explorer.
import { esc } from './panels.ts';

/** what the class file says about one property, shown next to it in the class view: its data type, its role, the B2MML path it maps to
 *  and whether the file marks it as not part of ISA-95; a field is left out when the file does not state it, so nothing is guessed */
export interface PropDetail { type?: string; role?: string; b2mml?: string; notInIsa95?: boolean }
type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** per property of the file: its dataType, its role (valueType), the B2MML path of isa95.propertyMap, or "not in ISA-95" when the file
 *  lists it in isa95.notInIsa95; a file that is no JSON object gives nothing */
export function propDetails(text: string): Map<string, PropDetail> {
  const out = new Map<string, PropDetail>();
  let j: unknown;
  try { j = JSON.parse(text); } catch { return out; }
  if (!isObj(j)) return out;
  const isa = isObj(j['isa95']) ? j['isa95'] : {};
  const map = isObj(isa['propertyMap']) ? isa['propertyMap'] : {};
  const notIn = new Set(Array.isArray(isa['notInIsa95']) ? isa['notInIsa95'].map((x) => (isObj(x) ? String(x['name'] ?? x['property'] ?? '') : String(x))) : isObj(isa['notInIsa95']) ? Object.keys(isa['notInIsa95']) : []);
  for (const p of Array.isArray(j['properties']) ? j['properties'] : []) {
    if (!isObj(p) || typeof p['name'] !== 'string') continue;
    const d: PropDetail = {};
    if (typeof p['dataType'] === 'string') d.type = p['dataType'];
    if (typeof p['valueType'] === 'string') d.role = p['valueType'];
    const b = Object.prototype.hasOwnProperty.call(map, p['name']) ? map[p['name']] : undefined;
    if (typeof b === 'string') d.b2mml = b;
    if (notIn.has(p['name'])) d.notInIsa95 = true;
    out.set(p['name'], d);
  }
  return out;
}

/** the line under a property: its type and where it sits in ISA-95 / B2MML (or that the norm has no place for it) */
export function propDetailHtml(d: PropDetail | undefined): string {
  if (!d) return '';
  const where = d.b2mml !== undefined ? `<span class="b2mml mono" title="ISA-95 / B2MML path">→ ${esc(d.b2mml)}</span>` : d.notInIsa95 ? '<span class="lvl">not in ISA-95 (the file says why)</span>' : '';
  return `<div class="prop-sub">${d.type !== undefined ? `<span class="lvl">${esc(d.type)}</span> ` : ''}${where}</div>`;
}

export type ClassTab = 'class' | 'file';
/** the two tabs above the class panel */
export const classTabsHtml = (tab: ClassTab): string =>
  `<div class="seg2 cls-tabs"><button type="button" data-ctab="class"${tab === 'class' ? ' class="on"' : ''}>Class</button><button type="button" data-ctab="file"${tab === 'file' ? ' class="on"' : ''}>The file in the git</button></div>`;

/** the class's file: where it lives and its whole text, read only */
export function classFileHtml(f: { path: string; text: string; version: string; commit: string } | undefined): string {
  if (!f) return '<p class="lvl">The model holds no file for this class.</p>';
  return `<div class="mono small lvl">the file of this class in the model, read only</div><div class="mono small lvl">${esc(f.path)} · ${esc(f.version)}${f.commit ? ` · ${esc(f.commit.slice(0, 8))}` : ''}</div><pre class="payload cls-file">${esc(f.text)}</pre>`;
}

/** the head of the Model Explorer: which model state is shown — "Model: main · 85d44789 · 24 Nov 2026 · werk1" when UNS-as-Code sends its
 *  git state (UNSaC 0.9.0), else the site only (an older UNSaC sends a content hash, which says nothing to a person) */
export function modelStateHtml(m: { site: string; git?: { commit: string; date: string; branch: string | null } } | undefined): string {
  if (!m) return '';
  const g = m.git;
  const day = g ? new Date(g.date) : undefined;
  const date = day && !Number.isNaN(day.getTime()) ? day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const parts = g ? [g.branch ?? 'detached', g.commit.slice(0, 8), date, m.site].filter((x) => x !== '') : [m.site];
  return `<span class="mx-state-dot"></span>Model: <b>${esc(parts[0]!)}</b>${parts.slice(1).map((x) => ` · ${esc(x)}`).join('')}`;
}
