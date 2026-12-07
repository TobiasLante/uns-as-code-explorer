// 0.3.0 view D: every class of the model in the three layers the owner names — Use Cases (what it is for), Process context (how it
// connects), Resource context (what exists). A click on a class lights it and everything it connects to in every layer; beside it the
// links are told in words. The layout follows the approved canvas (board D-all). Layers are not git folders: a class's own `layer`
// field (0.3.0 P1) decides, else the table in layer-table.ts. The toggle shows the same classes the way the norm sorts them: ISA-95 by
// part, ISA-88, and the extensions the norm does not have (owner 27.11.: the norm is right, a user thinks in layers — show both).
import type { ModelMap, MapLink, MapCard, Domain } from '@uns-explorer/ontology';
import { esc, own } from './panels.ts';
import { LAYER_GROUP_OF } from './layer-table.ts';

export type LayerKey = 'uc' | 'pc' | 'rc';
export type LayerView = 'layers' | 'norm';
interface LayerDef { key: LayerKey; kicker: string; title: string; text: string; groups: [string, string][] }
// the groups in the canvas's order; "new" (a class the table does not know yet) is added to a layer only when one exists
export const LAYERS: readonly LayerDef[] = [
  { key: 'uc', kicker: 'USE CASES', title: 'What it is for', text: 'The questions, and the checks that keep the model honest.', groups: [['wr', 'Work records'], ['intel', 'Model care']] },
  { key: 'pc', kicker: 'PROCESS CONTEXT', title: 'How it connects', text: 'What is planned, what is ordered, what ran and what came out of it.',
    groups: [['plan', 'Plan and define'], ['exec', 'Order and dispatch'], ['resp', 'What came back'], ['batch', 'Batch (ISA-88)'], ['qual', 'Quality']] },
  { key: 'rc', kicker: 'RESOURCE CONTEXT', title: 'What exists', text: 'The plant, material and people, and how resources are networked.',
    groups: [['eq', 'Equipment'], ['mat', 'Material'], ['per', 'Personnel'], ['rrn', 'Resource network (RRN)']] },
];
const NEW_GROUP = 'new';
const LAYER_OF_GROUP = new Map(LAYERS.flatMap((l) => l.groups.map(([g]) => [g, l.key] as [string, LayerKey])));
// a class the table does not know: the layer its folder (domain) belongs to
const LAYER_OF_DOMAIN: Record<Domain, LayerKey> = { equipment: 'rc', material: 'rc', personnel: 'rc', operations: 'pc', batch: 'pc', quality: 'pc', intelligence: 'uc', other: 'pc' };
const LAYER_OF_FIELD: Record<NonNullable<MapCard['layer']>, LayerKey> = { 'use-case': 'uc', process: 'pc', resource: 'rc' };

/** the layer and group of a class: the model's own layer field wins (its group from the table when the table puts it in the same layer);
 *  without the field the table; a class neither knows goes to "new" in the layer of its domain */
export function layerOf(profileId: string, domain: Domain, field?: MapCard['layer']): { layer: LayerKey; group: string } {
  const g = own(LAYER_GROUP_OF, profileId);
  const tableLayer = g !== undefined ? LAYER_OF_GROUP.get(g) : undefined;
  if (field !== undefined) { const layer = LAYER_OF_FIELD[field]; return { layer, group: tableLayer === layer && g !== undefined ? g : NEW_GROUP }; }
  return g !== undefined && tableLayer !== undefined ? { layer: tableLayer, group: g } : { layer: LAYER_OF_DOMAIN[domain] ?? 'pc', group: NEW_GROUP };
}

/** where the norm puts a class: 'p<n>' for ISA-95 Part n, 'isa88' for a batch class, 'ext' for an extension the norm does not have */
export const normOf = (c: Pick<MapCard, 'norm'>): string => (c.norm?.standard === 'ISA-88' ? 'isa88' : c.norm?.part !== undefined ? `p${c.norm.part}` : 'ext');
const NORM_TEXT: Record<string, [string, string, string]> = {
  p2: ['ISA-95 PART 2', 'Objects and attributes', 'The resources — equipment, material, personnel — and how production is defined, scheduled and answered.'],
  p4: ['ISA-95 PART 4', 'Operations management', 'The objects of manufacturing operations management: job orders, work masters, work records, the resource network.'],
  isa88: ['ISA-88', 'Batch control', 'Recipes and batch records, as BatchML names them.'],
  ext: ['EXTENSIONS', 'Not in the norm', 'What the model adds where the norm has no object — each with its reason in the file.'],
};
const DOMAIN_NAME: Record<Domain, string> = { equipment: 'Equipment', material: 'Material', personnel: 'Personnel', operations: 'Operations', batch: 'Batch', quality: 'Quality', intelligence: 'Model care', other: 'Other' };

/** one link of a class as seen from that class: 'out' when the class is the source, 'in' when it is the target; `type` is the relation
 *  and `id` the class on the other end — so the side panel can tell the links in words without knowing which end it started from */
export interface LayerLink { dir: 'out' | 'in'; type: string; id: string }
/** what a class connects to: its links in both directions, never itself, each (direction, relation, class) once, in the map's order */
export function layerNeighbors(links: readonly MapLink[], id: string): LayerLink[] {
  if (id === '') return [];
  const out: LayerLink[] = [], seen = new Set<string>();
  const add = (l: LayerLink) => { const k = `${l.dir}|${l.type}|${l.id}`; if (!seen.has(k)) { seen.add(k); out.push(l); } };
  for (const l of links) {
    if (l.from === id && l.to !== id) add({ dir: 'out', type: l.type, id: l.to });
    if (l.to === id && l.from !== id) add({ dir: 'in', type: l.type, id: l.from });
  }
  return out;
}

interface Placed { profileId: string; name: string; domain: Domain; layer: LayerKey; group: string; norm: string; normLabel: string }
function place(m: ModelMap): Placed[] {
  return m.domains.flatMap((d) => d.columns.flatMap((c) => c.cards.map((card) => ({ profileId: card.profileId, name: card.name, domain: d.domain,
    ...layerOf(card.profileId, d.domain, card.layer), norm: normOf(card),
    normLabel: card.norm ? `${card.norm.standard}${card.norm.part !== undefined ? ` Part ${card.norm.part}` : ''}` : 'Extension' }))));
}
/** the chip shows the name without its explanation in brackets ("Production Order (manufacturing order / …)" → "Production Order"); the full name is its title */
export const shortName = (name: string): string => name.replace(/\s*\(.*$/, '').trim() || name;
const LAYER_TITLE = (k: LayerKey) => ({ uc: 'Use Cases', pc: 'Process context', rc: 'Resource context' })[k];

type Group = [title: string, inGroup: (p: Placed) => boolean];
interface Band { key: string; cls: string; kicker: string; title: string; text: string; groups: Group[] }
// the bands of a view: the three layers in the canvas's order, or the norm in its order (ISA-95 by part, ISA-88, the extensions)
function bandsOf(view: LayerView, all: Placed[]): Band[] {
  if (view === 'layers') return LAYERS.map((L) => {
    const groups: [string, string][] = [...L.groups, ...(all.some((p) => p.layer === L.key && p.group === NEW_GROUP) ? [[NEW_GROUP, 'New in the model'] as [string, string]] : [])];
    return { key: L.key, cls: `lx-${L.key}`, kicker: L.kicker, title: L.title, text: L.text, groups: groups.map(([g, t]): Group => [t, (p) => p.layer === L.key && p.group === g]) };
  });
  const parts = [...new Set(all.map((p) => p.norm).filter((k) => /^p\d+$/.test(k)))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return [...parts, 'isa88', 'ext'].filter((k) => all.some((p) => p.norm === k)).map((k) => {
    const [kicker, title, text] = own(NORM_TEXT, k) ?? [`ISA-95 PART ${k.slice(1)}`, '', ''];
    const domains = [...new Set(all.filter((p) => p.norm === k).map((p) => p.domain))];
    return { key: k, cls: `lx-n lx-${k}`, kicker, title, text, groups: domains.map((d): Group => [DOMAIN_NAME[d] ?? d, (p) => p.norm === k && p.domain === d]) };
  });
}

/** the bands with their groups and chips — the three layers, or the norm (view 'norm'); picked = the profile in focus ('' = none) */
export function layersHtml(m: ModelMap, picked: string, view: LayerView = 'layers', path: readonly string[] = []): string {
  const all = place(m);
  const near = new Set(layerNeighbors(m.links, picked).map((l) => l.id));
  // a question's path (view C) lights its classes while no class is picked; a picked class takes over
  const onPath = new Set(path);
  const state = (id: string) => (picked === '' ? (onPath.size === 0 ? '' : onPath.has(id) ? ' path' : ' far') : id === picked ? ' picked' : near.has(id) ? ' near' : ' far');
  return bandsOf(view, all).map((B) => {
    const cells = B.groups.map(([title, inGroup]) => {
      const items = all.filter(inGroup).sort((a, b) => a.name.localeCompare(b.name, 'en'));
      const hits = picked === '' ? 0 : items.filter((p) => p.profileId === picked || near.has(p.profileId)).length;
      const onIt = picked === '' ? items.filter((p) => onPath.has(p.profileId)).length : 0;
      const count = picked !== '' && hits > 0 ? `${hits} of ${items.length} connected` : onIt > 0 ? `${onIt} of ${items.length} on the path` : `${items.length} classes`;
      return `<div class="lx-group"><div class="lx-gh"><b>${esc(title)}</b><span class="lvl">${count}</span></div><div class="lx-chips">`
        + items.map((p) => `<button type="button" class="lx-chip${state(p.profileId)}" data-p="${esc(p.profileId)}" title="${esc(`${p.name} · ${p.profileId}`)}">${esc(shortName(p.name))}</button>`).join('')
        + '</div></div>';
    }).join('');
    return `<section class="lx-band ${B.cls}" data-layer="${esc(B.key)}"><div class="lx-side"><div class="lx-kicker">${esc(B.kicker)}</div><div class="lx-title">${esc(B.title)}</div>`
      + `<p class="lvl">${esc(B.text)}</p></div><div class="lx-grid">${cells}</div></section>`;
  }).join('');
}

/** the links of the picked class told in words: "this → relation → that (layer · norm)", each a link to that class */
export function linksInWordsHtml(m: ModelMap, picked: string): string {
  if (picked === '') return '';
  const byId = new Map(place(m).map((p) => [p.profileId, p]));
  const links = layerNeighbors(m.links, picked);
  const me = byId.get(picked);
  const row = (l: LayerLink) => {
    const p = byId.get(l.id);
    return `<li><span class="reltag">${l.dir === 'out' ? '→ ' : '← '}${esc(l.type)}</span><a href="#" data-p="${esc(l.id)}">${esc(p?.name ?? l.id)}</a>`
      + `${p ? ` <span class="lvl">${esc(LAYER_TITLE(p.layer))} · ${esc(p.normLabel)}</span>` : ''}</li>`;
  };
  const outs = links.filter((l) => l.dir === 'out'), ins = links.filter((l) => l.dir === 'in');
  return `<div class="lx-words"><div class="lx-picked"><b>${esc(me?.name ?? picked)}</b>`
    + `${me ? ` <span class="lx-tag lx-${me.layer}">${esc(LAYER_TITLE(me.layer))}</span> <span class="lx-tag lx-normtag">${esc(me.normLabel)}</span>` : ''}</div>`
    + `<h3>Points to <span class="lvl">${outs.length}</span></h3><ul class="mx-list">${outs.map(row).join('') || '<li class="lvl">nothing</li>'}</ul>`
    + `<h3>Pointed to by <span class="lvl">${ins.length}</span></h3><ul class="mx-list">${ins.map(row).join('') || '<li class="lvl">nothing</li>'}</ul></div>`;
}
