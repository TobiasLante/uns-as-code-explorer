// 0.3.0 Process context (recipes) and Use Cases (work records): pure HTML builders for the two views of the Model Explorer.
// Every text from the model goes through esc; no inline style (the page's CSP allows none), the look lives in style.css (pv-*).
import { esc } from './panels.ts';
import type { RecipeBand, RecipeView, ToleranceWeight, WorkRecordView } from '../main/process-views.ts';

export interface RecipeFilter { text: string; cls: string; parked: boolean }

/** the recipes a person asked for: text in article, machine, setup, name or id; one machine class ('' = all); parked ones only when asked */
export function filterRecipes(rows: readonly RecipeView[], f: RecipeFilter): RecipeView[] {
  const q = f.text.trim().toLowerCase();
  return rows.filter((r) => (f.parked || !r.parked)
    && (f.cls === '' || r.equipmentClass === f.cls)
    && (q === '' || [r.article, r.machine, r.setup, r.displayName, r.recipeId, r.equipmentClassName, r.equipmentClass].some((t) => t !== undefined && t.toLowerCase().includes(q))));
}

const classLabel = (r: RecipeView): string => r.equipmentClassName ?? r.equipmentClass ?? '';

/** Builds the search field's placeholder from the first recipe that has a machine or an article, so the hint always shows real values from the listed data and never a hardcoded plant-specific one. Falls back to the generic 'machine or article' when no recipe has either. */
function searchExample(rows: readonly RecipeView[]): string {
  const r = rows.find((x) => x.machine !== undefined || x.article !== undefined);
  const parts = [r?.machine, r?.article].filter((x): x is string => x !== undefined && x !== '');
  return parts.length > 0 ? `e.g. ${parts.join(' or ')}` : 'machine or article';
}

/** the shell of the Process view: head, filter and the two panes; the list and the detail are filled by the functions below */
export function processShellHtml(rows: readonly RecipeView[], f: RecipeFilter): string {
  const classes = [...new Map(rows.filter((r) => r.equipmentClass !== undefined).map((r) => [r.equipmentClass!, classLabel(r)])).entries()].sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const parked = rows.filter((r) => r.parked).length;
  const opts = `<option value="">all machine classes</option>` + classes.map(([id, name]) => `<option value="${esc(id)}"${id === f.cls ? ' selected' : ''}>${esc(name === id ? id : `${name} (${id})`)}</option>`).join('');
  return `<div class="pv-head"><span class="pv-chip on">Recipes · ${rows.length}</span>${parked ? `<span class="pv-chip">parked · ${parked}</span>` : ''}`
    + `<span class="lvl pv-headhint">Set points of an article on a machine class, each band with where its tolerance comes from.</span></div>`
    + `<div class="pv-split pv-split-recipes"><div class="pv-pane pv-list">`
    + `<div class="pv-filter"><label class="pv-grow">Article or machine<input type="text" id="pv-q" value="${esc(f.text)}" placeholder="${esc(searchExample(rows))}" autocomplete="off"></label>`
    + `<label>Machine class<select id="pv-cls">${opts}</select></label>`
    + `<label class="pv-check"><input type="checkbox" id="pv-parked"${f.parked ? ' checked' : ''}> show parked</label></div>`
    + `<div class="pv-scroll" id="pv-recipes"></div></div>`
    + `<div class="pv-pane pv-detail" id="pv-recipe"></div></div>`;
}

/** the recipe list: article × machine class (setup), version, status; the picked one marked */
export function recipeListHtml(all: readonly RecipeView[], f: RecipeFilter, picked: string): string {
  const rows = filterRecipes(all, f);
  if (all.length === 0) return '<p class="hint pv-pad">The model in use has no recipes for this site.</p>';
  const body = rows.map((r) => {
    const sub = [r.setup, r.machine !== undefined ? `machine ${r.machine}` : undefined, r.recipeId].filter((x) => x !== undefined).join(' · ');
    return `<tr data-recipe="${esc(r.file)}"${r.file === picked ? ' class="sel"' : ''}><td><b>${esc(r.article ?? r.machine ?? r.recipeId)}</b> × ${esc(classLabel(r))}`
      + `<div class="pv-sub">${esc(sub)}</div></td><td class="pv-nowrap">${esc(r.version ?? '')}</td>`
      + `<td>${r.parked ? '<span class="pv-status parked">parked</span>' : '<span class="pv-status active">active</span>'}</td></tr>`;
  }).join('');
  return `<p class="lvl pv-pad">${rows.length} of ${all.length} recipes</p>`
    + (rows.length === 0 ? '<p class="hint pv-pad">No recipe matches the filter.</p>'
      : `<table class="pv-table"><thead><tr><th>Article × machine class (setup)</th><th>Version</th><th>Status</th></tr></thead><tbody>${body}</tbody></table>`);
}

const WEIGHT_TEXT: Readonly<Record<ToleranceWeight, string>> = { binding: 'binding', estimate: 'correctable', gap: 'evidence gap' };
const SOURCE_TEXT: Readonly<Record<string, string>> = { drawing: 'drawing', customer_spec: 'customer spec', norm: 'norm', process_estimate: 'process estimate', unknown: 'unknown' };
/** the tolerance source as a chip: binding (drawing, customer spec, norm), correctable (process estimate), evidence gap (unknown) */
export function toleranceChip(b: Pick<RecipeBand, 'toleranceSource' | 'weight'>): string {
  const s = Object.hasOwn(SOURCE_TEXT, b.toleranceSource) ? SOURCE_TEXT[b.toleranceSource]! : b.toleranceSource;
  return `<span class="pv-tol ${b.weight}" title="toleranceSource: ${esc(b.toleranceSource)}">${esc(s)} · ${WEIGHT_TEXT[b.weight]}</span>`;
}

const range = (p: [number, number] | undefined): string => (p ? `${p[0]} – ${p[1]}` : '');
const ORDER: Readonly<Record<ToleranceWeight, number>> = { binding: 0, gap: 1, estimate: 2 };

/** one recipe: what it matches, its version, parked and why, its bands (binding first, then evidence gaps, then estimates) */
export function recipeDetailHtml(r: RecipeView | undefined): string {
  if (!r) return '<p class="hint">Pick a recipe: what it matches, its version and its bands with the source of each tolerance.</p>';
  const match = [r.article !== undefined ? `article ${r.article}` : undefined, r.machine !== undefined ? `machine ${r.machine}` : undefined,
    r.equipmentClass !== undefined ? `class ${classLabel(r)}` : undefined, r.setup !== undefined ? `setup ${r.setup}` : undefined].filter((x) => x !== undefined);
  const head = [r.recipeId, r.version, r.owner !== undefined ? `owner ${r.owner}` : undefined].filter((x) => x !== undefined).join(' · ');
  const parked = r.parked ? `<div class="pv-parked"><b>Parked</b>${r.parkedAt ? ` since ${esc(r.parkedAt)}` : ''}${r.parkedBy ? ` by ${esc(r.parkedBy)}` : ''}`
    + `${r.parkedReason ? `<div class="pv-reason">${esc(r.parkedReason)}</div>` : ''}</div>` : '';
  const bands = [...r.bands].sort((a, b) => ORDER[a.weight] - ORDER[b.weight]);
  const rows = bands.map((b) => `<tr><td>${esc(b.name)}${b.unit ? ` <span class="pv-unit">(${esc(b.unit)})</span>` : ''}</td>`
    + `<td class="pv-nowrap">${esc(b.setpoint ?? '')}</td><td class="pv-nowrap">${b.band ? esc(range(b.band)) : esc(b.other ?? '')}</td>`
    + `<td>${b.warn || b.action ? `${b.warn ? `<span class="pv-lim"><i>warn</i> ${esc(range(b.warn))}</span>` : ''}${b.action ? `<span class="pv-lim"><i>action</i> ${esc(range(b.action))}</span>` : ''}` : '<span class="pv-faint">—</span>'}</td>`
    + `<td>${toleranceChip(b)}</td></tr>`).join('');
  const c = r.counts;
  // a count of zero is no finding: shown quiet, so a real evidence gap stands out
  const count = (n: number, w: ToleranceWeight, text: string) => `<span class="pv-tol ${n === 0 ? 'none' : w}">${n} ${text}</span>`;
  return `<h2 class="pv-title">${esc(r.displayName ?? r.recipeId)}</h2><div class="pv-meta">${esc(head)}</div>`
    + (match.length ? `<div class="pv-meta">match: ${esc(match.join(', '))}</div>` : '')
    + parked
    + `<div class="pv-counts">${count(c.binding, 'binding', 'binding')}${count(c.estimate, 'estimate', 'process estimate')}${count(c.gap, 'gap', `evidence gap${c.gap === 1 ? '' : 's'}`)}<span class="lvl">binding = drawing, customer spec or norm · process estimate = correctable · unknown = no evidence</span></div>`
    + (bands.length === 0 ? '<p class="hint">This recipe holds no bands.</p>'
      : `<table class="pv-table pv-bands"><thead><tr><th>Setpoint band</th><th>Set point</th><th>Band</th><th>Warn / action</th><th>Tolerance source</th></tr></thead><tbody>${rows}</tbody></table>`)
    + (r.equipmentClassNote ? `<p class="lvl pv-note">${esc(r.equipmentClassNote)}</p>` : '')
    + (r.description ? `<p class="lvl pv-note">${esc(r.description)}</p>` : '')
    + `<p class="lvl pv-file mono">${esc(r.file)}</p>`;
}

// ---- Use Cases ----

const chip = (type: string, domain: string, anchor = false): string => `<span class="pv-cls dom-${esc(domain)}${anchor ? ' anchor' : ''}">${esc(type)}</span>`;
const arrow = '<span class="pv-arrow">→</span>';

/** what the record collects from its anchor: the anchor and the objects reached from it, then each path through other classes */
export function chainHtml(w: WorkRecordView): string {
  const direct = w.objects.filter((o) => !o.isAnchor && o.via.length === 0);
  const byVia = new Map<string, WorkRecordView['objects']>();
  for (const o of w.objects) if (!o.isAnchor && o.via.length > 0) { const k = o.via.join(' → '); byVia.set(k, [...(byVia.get(k) ?? []), o]); }
  const first = `<div class="pv-chain">${w.anchor !== undefined ? chip(w.anchor, w.anchorDomain, true) : ''}${direct.map((o) => `<span class="pv-step">${arrow}${chip(o.type, o.domain)}</span>`).join('')}</div>`;
  const rest = [...byVia.entries()].map(([via, os]) => `<div class="pv-chain pv-branch"><span class="pv-arrow">↳ via</span>${via.split(' → ').map((v) => `<span class="pv-via">${esc(v)}</span>`).join(arrow)}`
    + `<span class="pv-step">${arrow}${os.map((o) => chip(o.type, o.domain)).join('<span class="pv-dot">·</span>')}</span></div>`).join('');
  const none = w.objects.filter((o) => !o.isAnchor).length === 0 ? '<p class="lvl">The specification lists no information object besides the anchor.</p>' : '';
  return first + rest + none;
}

const reached = (o: WorkRecordView['objects'][number]): string => {
  const how = o.isAnchor ? 'the anchor' : o.via.length > 0 ? `via ${o.via.join(' → ')}` : 'from the anchor';
  return o.valueRefs ? `${how}, by value reference` : how;
};

/** the shell of the Use Cases view: head, the list on the left, the detail on the right */
export function useCasesHtml(records: readonly WorkRecordView[], picked: string): string {
  const consumers = new Set(records.flatMap((w) => w.usedBy.map((u) => u.consumer)));
  const list = records.length === 0 ? '<p class="hint pv-pad">The model in use has no work record specifications for this site.</p>'
    : records.map((w) => `<button type="button" class="pv-wr${w.id === picked ? ' sel' : ''}" data-wr="${esc(w.id)}"><b>${esc(w.title)}</b>`
      + `<span class="pv-sub">${esc([w.id, w.version, w.anchor !== undefined ? `anchor ${w.anchor}` : undefined].filter((x) => x !== undefined).join(' · '))}</span></button>`).join('');
  return `<div class="pv-head"><span class="pv-chip on">Work Records · ${records.length}</span><span class="pv-chip">Consumers · ${consumers.size}</span>`
    + `<span class="lvl pv-headhint">What a question needs, collected from its anchor along the model (ISA-95 Part 4 work records).</span></div>`
    + `<div class="pv-split pv-split-wr"><div class="pv-pane pv-list"><div class="pv-kicker">WORK RECORD SPECIFICATIONS · ISA-95 PART 4</div><div class="pv-scroll">${list}</div></div>`
    + `<div class="pv-pane pv-detail" id="pv-wr">${workRecordDetailHtml(records.find((w) => w.id === picked))}</div></div>`;
}

/** one work record specification: what it collects from the anchor, each object with its ISA-95 information object, how it is reached
 *  and which sources fill it, the gaps the file names, and the consumer questions that use it */
export function workRecordDetailHtml(w: WorkRecordView | undefined): string {
  if (!w) return '<p class="hint">Pick a work record: what it collects from its anchor, where each part comes from and which question uses it.</p>';
  const tags = [w.activity !== undefined ? `<span class="pv-tag">${esc(w.activity)}</span>` : '',
    ...w.usedBy.map((u) => `<span class="pv-tag used" title="${esc(u.file)}">used by ${esc(u.consumer)} · question “${esc(u.question)}”</span>`)].join('');
  const src = (s: string[]) => (s.length ? esc(s.join(', ')) : '<span class="pv-faint">no source of this site</span>');
  const anchorRow = w.anchor !== undefined && !w.objects.some((o) => o.isAnchor)
    ? `<tr><td class="pv-nowrap"><b>${esc(w.anchor)}</b></td><td>${esc(w.anchorIsa95 ?? '')}</td><td>the anchor</td><td>${src(w.anchorSources)}</td></tr>` : '';
  const rows = w.objects.map((o) => `<tr><td class="pv-nowrap">${o.isAnchor ? `<b>${esc(o.type)}</b>` : esc(o.type)}</td><td>${esc(o.isa95 ?? '')}${o.isAnchor && w.anchorIsa95 ? `<div class="pv-sub">anchor: ${esc(w.anchorIsa95)}</div>` : ''}</td>`
    + `<td>${esc(reached(o))}</td><td>${src(o.sources)}</td></tr>`).join('');
  const gaps = w.gaps.map((g) => `<div class="pv-gap"><b>Gap between ${esc(g.between.join(' and '))}</b>${g.reason ? `<div>${esc(g.reason)}</div>` : ''}${g.waitsFor ? `<div class="lvl">waits for ${esc(g.waitsFor)}</div>` : ''}</div>`).join('');
  return `<h2 class="pv-title">${esc(w.title)}</h2>${w.summary ? `<div class="pv-meta">${esc(w.summary)}</div>` : ''}`
    + (tags ? `<div class="pv-tags">${tags}</div>` : '')
    + `<div class="pv-kicker">WHAT THE RECORD COLLECTS, FROM THE ANCHOR</div>${chainHtml(w)}`
    + `<table class="pv-table"><thead><tr><th>Object</th><th>ISA-95 information object</th><th>Reached</th><th>Source</th></tr></thead><tbody>${anchorRow}${rows}</tbody></table>`
    + (w.views.length ? `<p class="lvl">Views of the record: ${esc(w.views.join(', '))}</p>` : '')
    + gaps
    + (w.isa95 ? `<p class="lvl pv-note">${esc(w.isa95)}</p>` : '')
    + `<p class="lvl pv-file mono">${esc([w.file, w.version].filter((x) => x !== undefined).join(' · '))}</p>`;
}
