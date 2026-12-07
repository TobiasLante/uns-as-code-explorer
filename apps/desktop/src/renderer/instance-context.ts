// 0.3.0 the instance view: three cards below the existing ones — the machine limits, the recipes that can bind here and the
// work records that touch this instance — plus two helpers the property table uses (readable units, the end of a topic).
// Every text from the model is escaped.
import type { InstanceContext, LimitRow, RecipeRow, WorkRecordRow } from '../main/instance-context.ts';
import { esc, own } from './panels.ts';

// UN/ECE Recommendation 20 codes as the model files of osf-schemas use them (profiles under standard/profiles, recipes under
// sites/werk1/recipes). Only the codes those files use are mapped; an unknown code is shown unchanged, so no unit is ever guessed.
// Add a code here when a model file starts using it.
const UNITS: Readonly<Record<string, string>> = {
  BAR: 'bar', C16: 'mm/s', C62: 'pcs', CEL: '°C', CMQ: 'cm³', DAY: 'd', GRM: 'g', H81: 'mm/min', HUR: 'h', KGM: 'kg',
  KWH: 'kWh', KWT: 'kW', L2: 'l/min', MIN: 'min', MMT: 'mm', NU: 'N·m', P1: '%', RPM: 'rpm', SEC: 's',
};
/** the unit a person reads (°C for CEL); an unknown code stays as it is */
export const readableUnit = (code: string | undefined): string => (code === undefined ? '' : own(UNITS, code) ?? code);

/** the end of a topic (its last two segments) — the table column is narrow and the start is the same for every row of one instance */
export function topicEnd(topic: string): string {
  const parts = topic.split(/[./]/);
  // a word joiner (U+2060) keeps the ellipsis on the line of the text it shortens: a browser may break after "…" otherwise
  return parts.length <= 2 ? topic : `…\u2060${topic.slice(topic.length - parts.slice(-2).join('.').length)}`;
}

/** the labels of one property's topics: the first by its end, the next ones of the same signal (#0, #1, … — one per cavity) by their
 *  index alone, so three cavities take one line and each stays a link of its own */
export function topicLabels(topics: string[]): string[] {
  const base = topics[0]?.replace(/#\d+$/, '');
  return topics.map((t, i) => (i > 0 && base !== undefined && base !== topics[0] && /^#\d+$/.test(t.slice(base.length)) && t.startsWith(base) ? t.slice(base.length) : topicEnd(t)));
}

const num = (n: number) => String(Math.round(n * 1000) / 1000);
const band = (b: number[] | undefined) => (b === undefined ? '' : b.length === 2 ? `${num(b[0]!)} – ${num(b[1]!)}` : b.map(num).join(', '));

function limitRow(r: LimitRow, withTol: boolean): string {
  const value = r.band !== undefined ? band(r.band)
    : [r.warn ? `warn ${band(r.warn)}` : '', r.action ? `action ${band(r.action)}` : ''].filter(Boolean).join(' · ');
  return `<tr><td class="mono">${esc(r.ref.replace(/^capability:/, ''))}</td><td class="mono brk">${esc(r.attr ?? '')}</td>`
    + `<td class="mono nw">${esc(value || '–')}</td><td class="nw">${esc(readableUnit(r.unit))}</td>`
    + `<td class="nw">${r.from === 'own' ? '<span class="rel-live">own</span>' : '<span class="lvl">class default</span>'}</td>`
    + `<td class="lvl">${esc(r.severity ?? '')}</td>${withTol ? `<td class="lvl">${esc(r.toleranceSource ?? '')}</td>` : ''}</tr>`;
}

/** The "Machine limits" card: one row per limit, marked own or class default, because a person must see where a band comes from.
 *  "resource context" names the layer of the model the limits belong to (the machine as a resource, its settings file). */
export function limitsHtml(c: InstanceContext): string {
  const s = c.settings;
  const cls = c.className ?? c.classId ?? 'its class';
  const head = `<h2>Machine limits <span class="lvl">resource context · ${s ? `settings ${esc(s.version ?? '')}${s.owner ? ` · owner ${esc(s.owner)}` : ''} · <span class="mono">${esc(s.file)}</span>` : 'no settings file for this instance'}</span></h2>`;
  const owns = c.limits.filter((r) => r.from === 'own').length;
  const note = c.limits.length === 0 ? `<p class="lvl">The class ${esc(cls)} defines no machine limits.</p>`
    : owns === 0 ? `<p class="lvl">No own limits: the class defaults of ${esc(cls)} apply.</p>`
      : `<p class="lvl">${owns} own limit${owns === 1 ? '' : 's'} where this machine differs from its class; the others are the class defaults of ${esc(cls)}.</p>`;
  const withTol = c.limits.some((r) => r.toleranceSource !== undefined);
  const table = c.limits.length === 0 ? '' : `<table class="plain ic-table"><tr><th>limit</th><th>guards</th><th>band</th><th>unit</th><th>from</th><th>on breach</th>${withTol ? '<th>tolerance source</th>' : ''}</tr>`
    + c.limits.map((r) => limitRow(r, withTol)).join('') + '</table>';
  return `<div class="card wide ic-card" id="ic-limits">${head}${note}${table}</div>`;
}

const SHOWN = 10;
function recipeRow(r: RecipeRow, cls: string): string {
  const state = r.parked ? `<span class="rel-only" title="${esc(r.parkedReason ?? 'parked')}">parked</span>` : '<span class="rel-live">active</span>';
  return `<tr${r.parked ? ' class="ic-parked"' : ''}><td><span class="mono">${esc(r.recipeId)}</span>${r.name ? `<div class="lvl">${esc(r.name)}</div>` : ''}</td>`
    + `<td class="mono">${esc(r.article ?? 'every article')}</td><td class="mono">${esc(r.setup ?? '')}</td><td class="mono nw">${esc(r.version ?? '')}</td>`
    + `<td class="lvl">${r.scope === 'machine' ? 'this machine' : `every ${esc(cls)}`}</td><td class="nw">${state}</td></tr>`;
}

/** The "Recipes that can bind here" card: the recipes of the site whose match.equipmentClass fits this machine, parked ones marked,
 *  because a person must see which recipe may run here. "process context" names the layer of the model the recipes belong to. */
export function recipesHtml(c: InstanceContext): string {
  const cls = c.className ?? c.classId ?? 'machine of its class';
  const parked = c.recipes.filter((r) => r.parked).length;
  const head = `<h2>Recipes that can bind here <span class="lvl">process context · ${c.recipes.length} by match.equipmentClass${parked ? ` · ${parked} parked` : ''}${c.otherRecipes ? ` · ${c.otherRecipes} more in the site fit other machines` : ''}</span></h2>`;
  if (c.recipes.length === 0) return `<div class="card wide ic-card" id="ic-recipes">${head}<p class="lvl">No recipe of the site matches this machine or its class.</p></div>`;
  const th = '<tr><th>recipe</th><th>article</th><th>setup</th><th>version</th><th>binds to</th><th>state</th></tr>';
  const first = c.recipes.slice(0, SHOWN), rest = c.recipes.slice(SHOWN);
  return `<div class="card wide ic-card" id="ic-recipes">${head}<table class="plain ic-table">${th}${first.map((r) => recipeRow(r, cls)).join('')}</table>`
    + (rest.length ? `<details class="ic-more"><summary class="lvl">${rest.length} more recipes</summary><table class="plain ic-table">${th}${rest.map((r) => recipeRow(r, cls)).join('')}</table></details>` : '')
    + '</div>';
}

function howText(w: WorkRecordRow): string {
  if (w.how === 'anchor') return 'anchored on this machine';
  if (w.how === 'names') return 'its names in the systems';
  return `reaches it through ${(w.via ?? []).map((v) => `<span class="reltag">${esc(v)}</span>`).join('')}`;
}

/** The "Use Cases" card: the work record specifications that touch this instance and how each reaches it (anchor, names or a
 *  relation), because a person must see why a specification is listed for this machine. */
export function workRecordsHtml(c: InstanceContext): string {
  const head = `<h2>Use Cases <span class="lvl">work record specifications that touch this instance (by its class, ${esc(c.classId ?? '')}, or Machine)</span></h2>`;
  const rows = c.workRecords.map((w) => `<li><b class="mono">${esc(w.id)}</b>${w.version ? ` <span class="lvl">${esc(w.version)}</span>` : ''} · ${howText(w)}`
    + `${w.description ? `<div class="lvl">${esc(w.description)}</div>` : ''}</li>`).join('');
  return `<div class="card wide ic-card" id="ic-records">${head}${rows ? `<ul class="mx-list ic-list">${rows}</ul>` : '<p class="lvl">No work record specification touches this instance.</p>'}</div>`;
}

/** the three cards, in the order of the design: limits, recipes, work records */
export function instanceContextHtml(c: InstanceContext | undefined): string {
  if (!c) return '';
  // a line or an area has no limits and no recipes: those two cards only where the model gives the instance a settings file,
  // limits or recipes (a machine without a recipe still says so); the work records card only when one touches it
  const machine = c.settings !== undefined || c.limits.length > 0 || c.recipes.length > 0;
  return (machine ? limitsHtml(c) + recipesHtml(c) : '') + (c.workRecords.length > 0 ? workRecordsHtml(c) : '');
}
