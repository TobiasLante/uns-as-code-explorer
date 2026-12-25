// The Model Explorer: the model as a map (profiles · classes), the plant (entities · instances, live) and the mapping per
// attribute (source tags → profile attributes). HTML and inline SVG only; every text from the model or the broker is escaped.
import type { ModelMap, MapCard, Domain, ProfileGraph, SourceMapping, ProfileCoverage } from '@uns-explorer/ontology';
import type { EntityDetail, MachineJoins, JoinGroup, JoinedRecord, IdentityName } from '@uns-explorer/views';
import { clock, esc, hms, own } from './panels.ts';
import { propDetailHtml } from './class-view.ts';
import type { PropDetail } from './class-view.ts';
import type { ExplorerApi } from '../main/api.ts';
import { readableUnit, topicLabels } from './instance-context.ts';

const DOMAIN_TITLE: Record<Domain, string> = { equipment: 'ISA-95 equipment hierarchy', operations: 'Operations', batch: 'Batch', material: 'Material', quality: 'Quality', personnel: 'Personnel', intelligence: 'Intelligence', other: 'Other' };
// one line style per relation type; everything else is a thin grey line
const LINK_CLASS: Record<string, string> = { PART_OF: 'l-part', IN_SCOPE_OF: 'l-scope', RESPONDS_TO: 'l-resp', TESTED_BY: 'l-test', TESTS: 'l-test', DEFINED_BY: 'l-def', parentType: 'l-parent' };
export const LEGEND: [string, string][] = [['l-part', 'PART_OF'], ['l-scope', 'IN_SCOPE_OF'], ['l-resp', 'RESPONDS_TO'], ['l-test', 'TESTED_BY'], ['l-def', 'DEFINED_BY'], ['l-parent', 'parentType'], ['l-other', 'other relations']];
const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

export function countsHtml(m: ModelMap, topics: number): string {
  const c = m.counts;
  const item = (n: number, label: string) => `<div class="cnt"><b>${n.toLocaleString('en')}</b><span>${esc(label)}</span></div>`;
  return item(c.profiles, 'profiles') + item(c.properties, 'properties') + item(c.withoutProperties, 'without properties') + item(c.relationships, 'relationships')
    + item(c.entities, 'instances') + item(topics, 'topics live');
}

const CW = 168, CH = 34, GAP = 8, COL = 186, BLOCK_GAP = 34, TOP = 46, MAXROWS = 16;
// the map: domain blocks left to right, their columns (long ones split), cards, then the links between the cards
export function mapSvg(m: ModelMap, zoom: number): string {
  // equipment and operations side by side; the smaller domains stacked in one column to their right
  const pos = new Map<string, { x: number; y: number; d: Domain }>();
  const blocks: string[] = [], fronts: string[] = [];
  let x = 0, height = 0, stackX = -1, stackY = 0;
  for (const d of m.domains) {
    const stacked = d.domain !== 'equipment' && d.domain !== 'operations';
    if (stacked && stackX < 0) { stackX = x; stackY = 0; }
    const bx = stacked ? stackX : x, by = stacked ? stackY : 0;
    const cols: { name: string; cards: MapCard[] }[] = [];
    for (const c of d.columns) for (let i = 0; i < c.cards.length; i += MAXROWS) cols.push({ name: i === 0 ? c.name : '', cards: c.cards.slice(i, i + MAXROWS) });
    const heads: string[] = [], cards: string[] = [];
    let cx = bx, bottom = by + TOP;
    for (const c of cols) {
      if (d.domain === 'equipment' && c.name) heads.push(`<text x="${cx + 2}" y="${by + TOP - 10}" class="mx-col">${esc(c.name.toUpperCase())}</text>`);
      c.cards.forEach((card, i) => {
        const y = by + TOP + i * (CH + GAP);
        pos.set(card.profileId, { x: cx, y, d: d.domain });
        cards.push(`<g class="mx-card dom-${d.domain}${card.abstract ? ' abstract' : ''}" data-p="${esc(card.profileId)}"><rect x="${cx}" y="${y}" width="${CW}" height="${CH}" rx="5"/>`
          + `<rect x="${cx}" y="${y}" width="3" height="${CH}" class="mx-bar"/>`
          + `<text x="${cx + 10}" y="${y + 14}" class="mx-name">${esc(cut(card.name, 24))}</text>`
          + `<text x="${cx + 10}" y="${y + 27}" class="mx-om">${esc(cut(card.objectModel ?? card.profileId, 28))}</text>`
          + `<text x="${cx + CW - 6}" y="${y + 14}" text-anchor="end" class="mx-n">${card.attributes}</text></g>`);
        bottom = Math.max(bottom, y + CH);
      });
      cx += COL;
    }
    const w = cx - bx - COL + CW;
    blocks.push(`<g class="dom-${d.domain}"><rect x="${bx - 8}" y="${by}" width="${w + 16}" height="${(stacked ? bottom - by + 10 : -1)}" rx="8" class="mx-block${stacked ? '' : ' tall'}"/>`
      + `<line x1="${bx - 8}" y1="${by}" x2="${bx + w + 8}" y2="${by}" class="mx-top ${d.domain}"/>`
      + `<text x="${bx}" y="${by + 18}" class="mx-dom">${esc((own(DOMAIN_TITLE, d.domain) ?? d.domain).toUpperCase())}</text>${heads.join('')}</g>`);
    fronts.push(`<g class="dom-${d.domain}">${cards.join('')}</g>`);
    height = Math.max(height, bottom);
    if (stacked) { stackY = bottom + 26; x = Math.max(x, stackX + w + BLOCK_GAP); }
    else x = cx + BLOCK_GAP - (COL - CW);
  }
  const H = height + 20, W = x + 16;
  const links = m.links.map((l) => {
    const a = pos.get(l.from), b = pos.get(l.to);
    if (!a || !b) return '';
    const cls = `${own(LINK_CLASS, l.type) ?? 'l-other'} da-${a.d} db-${b.d}`;
    const ay = a.y + CH / 2, by = b.y + CH / 2;
    let d: string;
    if (a.x === b.x) { const r = a.x + CW; d = `M${r},${ay} C${r + 40},${ay} ${r + 40},${by} ${r},${by}`; }
    else if (a.x < b.x) { const s = a.x + CW, e = b.x; d = `M${s},${ay} C${(s + e) / 2},${ay} ${(s + e) / 2},${by} ${e},${by}`; }
    else { const s = a.x, e = b.x + CW; d = `M${s},${ay} C${(s + e) / 2},${ay} ${(s + e) / 2},${by} ${e},${by}`; }
    return `<path d="${d}" class="mx-link ${cls}" data-a="${esc(l.from)}" data-b="${esc(l.to)}"><title>${esc(l.from)} ${esc(l.type)} ${esc(l.to)}</title></path>`;
  }).join('');
  // the tall blocks (equipment, operations) reach down to the bottom of the map; the links lie BEHIND the cards ALWAYS — light while
  // nothing is hovered or picked, the lit ones dark (owner 11.11.: lines over the boxes made the map unreadable, also when one is picked)
  return `<svg class="mx-map" width="${Math.round(W * zoom)}" height="${Math.round(H * zoom)}" viewBox="-12 0 ${W + 12} ${H}">${blocks.join('').replace(/height="-1"/g, `height="${H - 4}"`)}`
    + `<g class="mx-links">${links}</g><g class="mx-cards">${fronts.join('')}</g></svg>`;
}

/** focus the map on one profile: its links and the cards at their other end light up; '' = no focus. The links stay behind the cards. */
export function focusMap(svg: SVGSVGElement, id: string): void {
  svg.classList.toggle('focus', id !== '');
  const near = new Set([id]);
  for (const l of svg.querySelectorAll('.mx-link')) {
    const on = id !== '' && (l.getAttribute('data-a') === id || l.getAttribute('data-b') === id);
    l.classList.toggle('hl', on);
    if (on) { near.add(l.getAttribute('data-a')!); near.add(l.getAttribute('data-b')!); }
  }
  for (const c of svg.querySelectorAll('.mx-card')) c.classList.toggle('hl', id !== '' && near.has(c.getAttribute('data-p')!));
}

const ROLE_TITLE: Record<string, string> = { ID: 'identifier', MD: 'master data', PV: 'measured', SP: 'set point', LIM: 'limit' };
export const roleBadge = (r: string | undefined) => (r ? `<span class="role r-${esc(r)}" title="${esc(own(ROLE_TITLE, r) ?? r)}">${esc(r)}</span>` : '');
/** finding 15: a profile's attributes from mappings().props — own entries only (a profile id "constructor" finds nothing) */
export const propsOf = (props: Readonly<Record<string, { name: string; role?: string }[]>>, profileId: string): { name: string; role?: string }[] => {
  const v = own(props, profileId);
  return Array.isArray(v) ? v : [];
};

// the panel beside the map: what the profile is, its attributes (with type and ISA-95 path when `details` from the class's file is given), its relations declared and inverse
export function profilePanelHtml(g: ProfileGraph, roles: Map<string, string>, details?: Map<string, PropDetail>): string {
  const c = g.card;
  const isa = c.isa95 ? `${c.isa95.objectModel}${c.isa95.part !== undefined ? ` · Part ${c.isa95.part}` : ''}${c.isa95.level !== undefined ? ` · ${c.isa95.level}` : ''}` : '—';
  // a property opens its definition from the model below it (filled by the page when clicked)
  const attrs = c.properties.map((p) => `<li class="prop" data-prop="${esc(p.name)}">${roleBadge(roles.get(p.name))}<span class="mono">${esc(p.name)}</span>${p.unit ? ` <span class="lvl">${esc(p.unit)}</span>` : ''}${p.required ? ' <span class="req">required</span>' : ''}${propDetailHtml(details?.get(p.name))}<div class="prop-def"></div></li>`).join('');
  const rel = (kinds: string[], tag: string) => g.neighbors.filter((n) => kinds.includes(n.kind)).map((n) => `<li><span class="reltag">${esc(n.relation)}</span>`
    + `${n.kind === 'contract-in' || n.kind === 'child' ? 'from ' : '→ '}${n.profileId !== undefined ? `<a href="#" data-p="${esc(n.profileId)}">${esc(n.label)}</a>` : esc(n.label)}`
    + ` <span class="lvl">${tag}</span>${n.detail ? ` <span class="lvl">${esc(n.detail)}</span>` : ''}</li>`).join('');
  return `<div class="mx-panel-head"><span class="dom-tag">${esc(c.category || 'profile')}</span><h2>${esc(c.displayName)}</h2><div class="mono lvl">${esc(c.profileId)}${c.version ? ` · ${esc(c.version)}` : ''}</div></div>`
    + `<p class="muted">${esc(c.description)}</p>`
    + `<div class="kv"><div>ISA-95 object</div><div>${esc(isa)}</div><div>contract node</div><div class="mono">${esc(g.nodes.join(', ') || '—')}</div></div>`
    + `<h3>Properties <span class="lvl">${c.properties.length}</span></h3><ul class="mx-list">${attrs || '<li class="lvl">none</li>'}</ul>`
    + `<h3>Relationships</h3><ul class="mx-list">${rel(['parent'], 'declared')}${rel(['contract-out'], 'declared')}${rel(['contract-in', 'child'], 'inverse · derived')}</ul>`
    + `<h3>Fed by</h3><ul class="mx-list">${rel(['source'], '') || '<li class="lvl">no source</li>'}</ul>`
    + `<h3>Instances</h3><ul class="mx-list">${g.neighbors.filter((n) => n.kind === 'instance').map((n) => `<li><a href="#" data-e="${esc(n.label)}">${esc(n.label)}</a> <span class="lvl">${esc(n.detail ?? '')}</span></li>`).join('') || '<li class="lvl">none</li>'}</ul>`;
}

const LEVEL_ABBR: Record<string, string> = { Enterprise: 'E', Site: 'S', Area: 'A', WorkCenter: 'WC', ProcessCell: 'PC', ProductionUnit: 'PU', ProductionLine: 'PL', StorageZone: 'SZ', Unit: 'U', WorkUnit: 'WU', EquipmentModule: 'EM', ControlModule: 'CM' };
type Inst = { id: string; code?: string; name?: string; level?: string; partOf: string | null; profileId?: string };
// the plant as a tree along partOf; roots are the instances without a known parent
export function entityTreeHtml(list: Inst[], picked: string): string {
  const ids = new Set(list.map((i) => i.id));
  const kids = new Map<string, Inst[]>();
  for (const i of list) { const p = i.partOf !== null && ids.has(i.partOf) ? i.partOf : ''; kids.set(p, [...(kids.get(p) ?? []), i]); }
  const seen = new Set<string>();
  const walk = (p: string, depth: number): string => (kids.get(p) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1)).map((i) => {
    if (seen.has(i.id)) return '';
    seen.add(i.id);
    return `<li data-e="${esc(i.id)}" class="d${Math.min(depth, 8)}${i.id === picked ? ' on' : ''}"><span class="lv">${esc(own(LEVEL_ABBR, i.level ?? '') ?? (i.level ?? '·').slice(0, 2))}</span>`
      // 0.2.16 R0216-CODE (owner 16.11.2026: topics 1:1 like entities): a node is named by its code — the segment of the element path the hub
      // subjects carry from core 6.2.0 — the id beside it when it differs, then the name
      + `<b>${esc(i.code ?? i.id)}</b> <span class="lvl">${esc([i.code !== undefined && i.code !== i.id ? i.id : '', i.name ?? ''].filter((x) => x !== '').join(' · '))}</span></li>${walk(i.id, depth + 1)}`;
  }).join('');
  return walk('', 0);
}

/** a related object type of the entity: a profile its profile (or its parent's) is connected to in the contract */
export interface RelatedObject { profileId: string; name: string; relation: string; inverse: boolean; via?: string; domain: Domain; objectModel?: string; attributes: { name: string; role?: string }[];
  /** no contract edge: its records name this instance in this field (a Link the model keeps as a value) */
  byValue?: string }

export type Joins = Omit<MachineJoins, 'groups'> & { groups: (JoinGroup & { columns: string[]; partial?: { read: number; total: number } })[]; live: boolean };

// how a record reached the instance (UX-P22A): it joins on the element_id its machine reference resolved to — by an edge of the source to
// element_id ("edge · ACTUAL_EQUIPMENT"), or, without one, by a Link value (refOnly) the model resolves ("refOnly · resolved"); the raw
// value the source sent stands next to it, with the name of the model it hit
function joinTag(r: JoinedRecord): string {
  const how = r.how === 'element' ? '<span class="jk edge" title="0.7.2-j: the record carries element_id — that value decides, from the model">element_id · from the record</span>'
    : r.how === 'edge' ? `<span class="jk edge" title="a contract edge of the source to element_id">edge · ${esc(r.field.edge ?? 'element_id')}</span>`
    // F13: a refOnly reference — a value the model declares, no graph path (opt-81 19.11.2026)
    : r.how === 'reference' ? `<span class="jk link" title="${esc(r.field.reason ?? 'a reference the model declares as a value (refOnly): matched by value, no graph path')}">refOnly · matched by value</span>`
    : `<span class="jk link" title="${esc(r.field.reason ?? 'a Link field of the profile, no edge: the value is resolved to the instance')}">${esc(r.field.refStatus ?? 'Link')} · resolved</span>`;
  const via = r.name.via === 'id' || r.name.via === 'element' ? '' : ` <span class="jalias" title="the model names this instance ${esc(r.value)} (${r.name.via === 'code' ? 'its code' : r.name.via === 'erp' ? 'the ERP name in the machine-identity map' : 'an alias in the machine-identity map'})">via ${r.name.via === 'alias' ? 'alias' : r.name.via === 'erp' ? 'ERP name' : 'code'}</span>`;
  return how + via;
}
const joinKey = (r: JoinedRecord) => `<mark>element_id = ${esc(r.elementId)}</mark><div class="jsaid">source said: ${esc(r.field.field)} = ${esc(r.value)}</div>`;

const VIA_TITLE: Record<IdentityName['via'], string> = { bus: 'bus', code: 'code', erp: 'ERP', alias: 'ERP alias', opcua: 'OPC UA machineName' };
// the machine's key and every name the model knows for it, one chip per name with where it comes from
function identityHtml(j: Joins): string {
  const byName = new Map<string, string[]>();
  for (const n of j.identity) byName.set(n.name, [...(byName.get(n.name) ?? []), own(VIA_TITLE, n.via) ?? n.via]);
  const chips = [...byName].map(([n, v]) => `<span class="chip mono">${esc(n)} <span class="lvl">${esc(v.join(' · '))}</span></span>`).join('');
  const key = j.elementId !== undefined ? `<span class="lvl">element_id</span> <b class="mono">${esc(j.elementId)}</b>`
    : '<span class="nc">no element_id</span> <span class="lvl">— the partOf chain of this instance breaks (a code or a parent is missing): no record joins it</span>';
  return `<div class="jident">${key}<div class="chips">${chips}${j.evidenceOn !== undefined ? `<span class="lvl">machine-identity evidence ${esc(j.evidenceOn)}</span>` : ''}</div></div>`;
}

// the business records that name the instance, per profile: the newest five, the join field marked
export function joinsHtml(j: Joins | undefined, pickedRec: string): string {
  if (!j) return '';
  const head = `<h2>Joined records <span class="lvl">business records whose machine reference resolves to this element_id — by an edge to element_id, else a refOnly value; never by the raw name</span></h2>${identityHtml(j)}`;
  if (!j.live) return `<div class="card wide">${head}<p><span class="nc">Not connected</span> <span class="lvl">— the records come from the broker.</span></p></div>`;
  if (j.groups.length === 0) return `<div class="card wide">${head}<p class="lvl">No record on the broker names this instance.</p></div>`;
  const blocks = j.groups.map((g) => {
    const rows = g.records.map((r) => `<tr class="clk${r.key === pickedRec ? ' sel' : ''}" data-j="${esc(r.key)}">`
      + g.columns.map((c) => { const v = own(r.data, c); return `<td class="mono">${esc(v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v)}</td>`; }).join('')
      + `<td class="mono">${joinKey(r)} ${joinTag(r)}</td><td class="lvl">${clock(r.at)}</td><td class="mono small jsubj" title="${esc(r.topic)}"><span class="chip">${esc(g.entity)}</span> ${esc(r.eventType)} · ${esc(r.id)}</td></tr>`).join('');
    return `<div class="jgroup"><h3><a href="#" data-p="${esc(g.profileId)}">${esc(g.profileName)}</a> <span class="jcount">${g.count}</span><span class="lvl">${g.count > g.records.length ? ` · the newest ${g.records.length}` : ''}</span>`
      + `${g.partial ? `<span class="jpart" title="the hub holds more than the Explorer reads at connect; it counts what it read and everything that arrives after">of the records read · ${g.partial.read.toLocaleString('en')} of ${g.partial.total.toLocaleString('en')} on the hub</span>` : ''}</h3>`
      + `<table class="plain"><tr>${g.columns.map((c) => `<th>${esc(c)}</th>`).join('')}<th>join</th><th>at</th><th>subject</th></tr>${rows}</table></div>`;
  }).join('');
  return `<div class="card wide">${head}${blocks}</div>`;
}

// a joined record in "Message": its JSON with the join field marked, and the way into Follow
export function joinedJsonHtml(r: JoinedRecord): string {
  const lines = JSON.stringify(r.data, null, 2).split('\n').map((l) => (l.startsWith(`  ${JSON.stringify(r.field.field)}:`) ? `<mark>${esc(l)}</mark>` : esc(l))).join('\n');
  return `<div class="mono small lvl">${esc(r.topic)}</div><div class="jhow">${joinKey(r)} ${joinTag(r)}</div><pre class="payload">${lines}</pre>`
    + `<button type="button" class="follow-btn" data-follow="${esc(r.key)}">Follow this work order →</button>`;
}

// the page of one entity: its properties with the live value and topics, its data sources, the picked message (or joined record),
// the joined records and the related objects of the contract. The picked topic and record only mark and fill; nothing is read here.
export function entityHtml(e: EntityDetail, picked: string, message: string | undefined, related: RelatedObject[], joins?: Joins, pickedRec = ''): string {
  const crumbs = e.path.map((p) => `<a href="#" data-e="${esc(p)}">${esc(p)}</a>`).join(' › ');
  // a topic opens its last JSON in "Message"
  // 0.3.0: only the end of the topic is shown (the start is the instance's path, the same on every row); the whole topic is the title
  const topic = (t: string, label: string) => `<a href="#" data-t="${esc(t)}" class="${t === picked ? 'on' : ''}" title="${esc(t)}">${esc(label)}</a>`;
  // the whole row of a property on the broker opens its (first) topic
  const rows = e.attributes.map((a) => `<tr class="${[a.topics.includes(picked) ? 'sel' : '', a.topics.length ? 'clk' : ''].join(' ').trim()}"${a.topics[0] !== undefined ? ` data-t="${esc(a.topics[0])}"` : ''}><td>${roleBadge(a.role)}</td><td class="mono">${esc(a.name)}</td><td>${esc(readableUnit(a.unit))}</td>`
    + `<td>${a.delivery ? `<span class="del ${a.delivery === 'telemetry' ? 'T' : 'E'}">${a.delivery === 'telemetry' ? 'T' : 'E'}</span>` : ''}</td>`
    + `<td class="mono">${a.value !== undefined ? esc(a.value) : a.topics.length ? '<span class="lvl">not decodable</span>' : '<span class="nodata">–</span>'}</td>`
    + `<td class="lvl">${a.at ? hms(a.at) : ''}</td><td class="mono small">${topicLabels(a.topics.slice(0, 3)).map((l, i) => topic(a.topics[i]!, l)).join(', ')}${a.topics.length > 3 ? ` +${a.topics.length - 3}` : ''}</td></tr>`).join('');
  const delivered = e.attributes.filter((a) => a.topics.length > 0).length;
  const sources = e.sources.map((s) => `<li class="mono">${esc(s.sourceId)} <span class="lvl">${esc(s.sourceType)} · ${s.mappings} mappings</span></li>`).join('') || '<li class="lvl">no source names this instance</li>';
  const rec = joins?.groups.flatMap((g) => g.records).find((r) => r.key === pickedRec);
  const msg = rec ? joinedJsonHtml(rec) : picked === '' ? '<p class="lvl">Click a property or a joined record: its last message appears here.</p>'
    : `<div class="mono small lvl">${esc(picked)}</div><pre class="payload">${esc(message ?? '(no decodable message)')}</pre>`;
  // the generic hierarchy scope (IN_SCOPE_OF: nearly every operations object) is one line; the real relations are cards,
  // the entity's own first, then those its parent profile gives it
  const scope = related.filter((r) => r.relation === 'IN_SCOPE_OF');
  const real = related.filter((r) => r.relation !== 'IN_SCOPE_OF').sort((a, b) => Number(a.via !== undefined) - Number(b.via !== undefined));
  const byDomain = new Map<Domain, RelatedObject[]>();
  for (const r of real) byDomain.set(r.domain, [...(byDomain.get(r.domain) ?? []), r]);
  // live: how many records of that type name this instance; none on the broker: the relation is a contract only
  const live = (pid: string) => joins?.groups.find((g) => g.profileId === pid)?.count ?? 0;
  const counter = (pid: string) => (!joins?.live ? '' : live(pid) > 0 ? `<span class="rel-live">${live(pid)} live</span>` : '<span class="rel-only">contract only</span>');
  const relCards = [...byDomain].map(([d, list]) => list.map((r) => `<div class="rel-card dom-${esc(d)}${live(r.profileId) > 0 ? ' live' : ''}"><div class="rel-head"><span>${esc((own(DOMAIN_TITLE, d) ?? d).split(' ').at(-1)!.toUpperCase())}</span><span>${esc((r.objectModel ?? '').toUpperCase())}</span></div>`
    + `<div class="rel-body"><a href="#" data-p="${esc(r.profileId)}" class="rel-name">${esc(r.name)}</a>${counter(r.profileId)}`
    + (r.byValue !== undefined ? `<div><span class="reltag byval">← ${esc(r.byValue)}</span>joins by value <span class="lvl">· no contract edge</span></div>`
      : `<div><span class="reltag">${r.inverse ? '← ' : ''}${esc(r.relation)}</span>${r.inverse ? 'points to this' : 'this points to it'}${r.via ? ` <span class="lvl">· via ${esc(r.via)}</span>` : ''}</div>`)
    + `<div class="chips">${r.attributes.slice(0, 6).map((x) => `<span class="chip">${roleBadge(x.role)}${esc(x.name)}</span>`).join('')}${r.attributes.length > 6 ? `<span class="lvl">+${r.attributes.length - 6}</span>` : ''}</div></div></div>`).join('')).join('');
  const scopeLine = scope.length ? `<p class="scope"><span class="reltag">← IN_SCOPE_OF</span>${scope.length} object types take this as their hierarchy scope: `
    + scope.map((r) => `<a href="#" data-p="${esc(r.profileId)}">${esc(r.name.replace(/ \(.*\)$/, ''))}</a>`).join(', ') + '</p>' : '';
  return `<div class="crumbs">${crumbs}</div><div class="mx-ent-head"><span class="lv big">${esc(own(LEVEL_ABBR, e.level ?? '') ?? '·')}</span><div><h2>${esc(e.name ?? e.id)}</h2>`
    + `<div class="lvl">${esc(e.level ?? 'no level')} · profile ${e.profileId ? `<a href="#" data-p="${esc(e.profileId)}">${esc(e.profileName ?? e.profileId)}</a>` : '—'} · ${esc(e.id)}${e.children.length ? ` · ${e.children.length} below` : ''}</div></div></div>`
    + `<div class="mx-ent-grid"><div class="card wide"><h2>Properties <span class="lvl">${delivered} of ${e.attributes.length} on the broker · live — click one for its message</span></h2>`
    + `<table class="plain"><tr><th>role</th><th>property</th><th>unit</th><th></th><th>value</th><th>at</th><th>topic</th></tr>${rows || '<tr><td colspan="7" class="lvl">the profile has no properties</td></tr>'}</table></div>`
    + `<div><div class="card wide"><h2>Data sources</h2><ul class="mx-list">${sources}</ul></div>`
    + `<div class="card wide"><h2>Message <span class="lvl">the last JSON on the broker</span></h2>${msg}</div></div></div>`
    + joinsHtml(joins, pickedRec)
    + `<div class="card wide"><h2>Related objects <span class="lvl">orders, material, quality and more connected to this entity in the contract</span></h2>`
    + `<div class="rel-grid">${relCards || '<p class="lvl">no relation besides the hierarchy scope</p>'}</div>${scopeLine}</div>`;
}

// the mapping per attribute: the tags of the chosen sources on the left, the attributes of the profiles they fill on the right
export function attrMappingSvg(sources: SourceMapping[], coverage: ProfileCoverage[], live: Set<string>, props: Map<string, string[]>, search: string): string {
  const RH = 16, LW = 290, RW = 300, W = 980;
  const q = search.toLowerCase();
  const left: string[] = [], right: string[] = [], lines: string[] = [];
  const at = new Map<string, number>();
  let ly = 24;
  const targets: string[] = [];
  for (const s of sources) {
    const n = s.targets.reduce((k, t) => k + t.rows.length, 0);
    left.push(`<g class="am-head ${s.world}" data-s="${esc(s.sourceId)}"><rect x="0" y="${ly - 12}" width="${LW}" height="${RH + 2}" rx="4"/><text x="8" y="${ly}" class="am-ht">${esc(cut(s.sourceId, 30))}</text><text x="${LW - 6}" y="${ly}" text-anchor="end" class="am-hk">${esc(s.sourceType)} · ${n}</text></g>`);
    ly += RH + 4;
    for (const t of s.targets) {
      if (t.profileId !== '' && !targets.includes(t.profileId)) targets.push(t.profileId);
      for (const r of t.rows) {
        const hit = q !== '' && (r.from.toLowerCase().includes(q) || r.to.toLowerCase().includes(q));
        left.push(`<text x="12" y="${ly}" class="am-row${hit ? ' hit' : ''}${r.known ? '' : ' bad'}">${esc(cut(r.from, 40))}</text>`);
        at.set(`L|${s.sourceId}|${t.profileId}|${r.from}|${r.to}`, ly);
        ly += RH;
      }
    }
    ly += 6;
  }
  let ry = 24;
  for (const pid of targets) {
    const c = coverage.find((x) => x.profileId === pid);
    const names = props.get(pid) ?? [];
    const liveN = names.filter((nm) => live.has(`${pid}/${nm}`)).length;
    right.push(`<g class="am-head prof" data-p="${esc(pid)}"><rect x="${W - RW}" y="${ry - 12}" width="${RW}" height="${RH + 2}" rx="4"/><text x="${W - RW + 8}" y="${ry}" class="am-ht">${esc(cut(c?.profileName ?? pid, 28))}</text>`
      + `<text x="${W - 6}" y="${ry}" text-anchor="end" class="am-hk">${c ? `${c.mapped.length}/${c.properties} fed` : ''} · ${liveN} live</text></g>`);
    ry += RH + 4;
    for (const nm of names) {
      const mapped = c?.mapped.includes(nm) ?? false;
      const on = live.has(`${pid}/${nm}`);
      const hit = q !== '' && nm.toLowerCase().includes(q);
      right.push(`<circle cx="${W - RW + 8}" cy="${ry - 4}" r="3.2" class="am-dot${on ? ' on' : ''}"><title>${on ? 'on the broker now' : 'nothing on the broker'}</title></circle>`
        + `<text x="${W - RW + 18}" y="${ry}" class="am-row${mapped ? '' : ' unmapped'}${hit ? ' hit' : ''}">${esc(cut(nm, 40))}</text>`);
      at.set(`R|${pid}|${nm}`, ry);
      ry += RH;
    }
    ry += 6;
  }
  for (const s of sources) for (const t of s.targets) for (const r of t.rows) {
    const y1 = at.get(`L|${s.sourceId}|${t.profileId}|${r.from}|${r.to}`), y2 = at.get(`R|${t.profileId}|${r.to}`);
    if (y1 === undefined || y2 === undefined) continue;
    const hit = q !== '' && (r.from.toLowerCase().includes(q) || r.to.toLowerCase().includes(q));
    const x1 = LW + 4, x2 = W - RW - 4;
    lines.push(`<path d="M${x1},${y1 - 4} C${(x1 + x2) / 2},${y1 - 4} ${(x1 + x2) / 2},${y2 - 4} ${x2},${y2 - 4}" class="am-line ${s.world}${hit ? ' hit' : ''}"><title>${esc(s.sourceId)}: ${esc(r.from)} → ${esc(r.to)}</title></path>`);
  }
  const H = Math.max(ly, ry) + 10;
  return `<svg class="am" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><text x="0" y="10" class="fh">SOURCE TAGS · COLUMNS, OPC UA NODES, MTCONNECT DATA ITEMS</text><text x="${W}" y="10" text-anchor="end" class="fh">PROFILE PROPERTIES</text>`
    + `<g>${lines.join('')}</g>${left.join('')}${right.join('')}</svg>`;
}

// the definition of a property in the model: the version and file, its JSON, the rules that read it, the line on GitHub
export function propertyDefHtml(d: { path: string; line?: number; json: string; rules: { name: string; json: string }[]; version: string; commit: string; link?: string; noLink?: string }): string {
  const head = `<div class="mono small lvl">${esc(d.path)}${d.line !== undefined ? `:${d.line}` : ''} · ${esc(d.version)} · ${esc(d.commit.slice(0, 7))}</div>`;
  const link = d.link ? `<a href="${esc(d.link)}" class="gh" data-ext="1" target="_blank" rel="noopener">Open on GitHub ↗</a>` : `<span class="lvl">${esc(d.noLink ?? '')}</span>`;
  const rules = d.rules.length ? `<details><summary class="lvl">${d.rules.length} rule${d.rules.length === 1 ? '' : 's'} read it: ${d.rules.map((r) => esc(r.name)).join(', ')}</summary>`
    + d.rules.map((r) => `<pre class="payload">${esc(r.json)}</pre>`).join('') + '</details>' : '<div class="lvl">no rule reads it</div>';
  return `${head}<pre class="payload">${esc(d.json)}</pre>${rules}<div>${link}</div>`;
}

type SourceDetail = NonNullable<Awaited<ReturnType<ExplorerApi['source']>>>;

// a business source: what it reads and how its columns map, the edges the contract gives it, its newest records (one opens its JSON)
type RecordHistoryView = Awaited<ReturnType<ExplorerApi['recordHistory']>>;

// 0.7.2-j J5c (owner 17.11.2026: an order planned on sgm-004, continued on sgm-005 — the plan history stays): the record's versions on the
// broker, oldest first — time, event, what changed; the daily walk's unchanged re-sends folded. No history on the connector: no section.
export function versionsHtml(h: RecordHistoryView): string {
  if (h === undefined) return '';
  const rows = h.versions.map((v) => `<tr><td class="lvl">${new Date(v.at).toISOString().replace('T', ' ').slice(0, 19)}</td><td class="lvl">${esc(v.eventType)}</td>`
    + `<td>${v.changed.length ? v.changed.map((c) => `<span class="mono">${esc(c.field)}</span> <span class="lvl">${esc(c.before)} →</span> <b class="mono">${esc(c.after)}</b>`).join('<br>') : `<span class="lvl">${v === h.versions[0] ? 'first version' : 'no field changed'}</span>`}`
    + `${v.repeats > 0 ? ` <span class="lvl">+${v.repeats} unchanged re-send${v.repeats === 1 ? '' : 's'}</span>` : ''}</td></tr>`).join('');
  const body = h.why ? `<p class="lvl">${esc(h.why)}</p>` : rows ? `<table class="plain src-versions"><tr><th>time (UTC)</th><th>event</th><th>changed</th></tr>${rows}</table>` : '<p class="lvl">no version on the broker</p>';
  return `<div class="card wide"><h2>Versions <span class="lvl">every version the broker keeps of this record, oldest first</span></h2>${body}</div>`;
}

export function sourceHtml(d: SourceDetail, pickedRec: string, history?: RecordHistoryView): string {
  // 0.2.8 UX-C6: a code list (valueMap) under its attribute — the source's words → the profile's
  const codes = (v: Record<string, string> | undefined) => (v ? `<div class="lvl codes">${Object.entries(v).map(([k, x]) => `${esc(k)} → ${esc(x)}`).join(' · ')}</div>` : '');
  const cols = d.columns.map((c) => `<tr><td class="mono">${esc(c.column)}</td><td class="mono">${c.field ? esc(c.field) : '<span class="bad">no attribute</span>'}${codes(c.values)}</td>`
    + `<td class="mono">${c.value !== undefined ? esc(c.value) : '<span class="nodata">–</span>'}</td></tr>`).join('');
  // 0.2.15 R0215-FIRSTOF: an alternative of a firstOf edge says its place — per record the first one with a value draws the edge
  const edges = d.edges.map((e) => `<li><span class="reltag">${esc(e.type)}</span><span class="mono">${esc(e.column)}</span> → <span class="mono">${esc(e.target)}</span>`
    + `${e.alternative !== undefined ? ` <span class="lvl">alternative ${e.alternative} of firstOf</span>` : ''}</li>`).join('')
    || '<li class="lvl">the source declares no edge</li>';
  const recs = d.records.map((r) => `<tr class="clk${r.key === pickedRec ? ' sel' : ''}" data-sr="${esc(r.key)}"><td class="mono">${esc(r.id)}</td><td class="lvl">${esc(r.eventType)}</td>`
    + `<td class="lvl">${clock(r.at)}</td></tr>`).join('');
  const rec = d.records.find((r) => r.key === pickedRec);
  const msg = rec ? `<div class="mono small lvl">${esc(rec.topic)}</div><pre class="payload">${esc(rec.json)}</pre><button type="button" class="follow-btn" data-follow="${esc(rec.key)}">Follow this record →</button>`
    : `<p class="lvl">${d.count > 0 ? 'Click a record: its JSON appears here.' : d.connected ? 'No record of this source on the broker.' : '<span class="nc">Not connected</span> — the records come from the broker.'}</p>`;
  return `<div class="crumbs">business › ${esc(d.sourceId)}</div><div class="mx-ent-head"><span class="lv big biz">IT</span><div><h2>${esc(d.sourceId)}</h2>`
    + `<div class="lvl">${esc(d.sourceType)} source · profile ${d.profileId ? `<a href="#" data-p="${esc(d.profileId)}">${esc(d.profileName ?? d.profileId)}</a>` : '—'} · ${d.count.toLocaleString('en')} records on the broker</div></div></div>`
    + `<div class="mx-ent-grid"><div class="card wide"><h2>Columns <span class="lvl">source column → profile attribute · the value of the newest record</span></h2>`
    + `<table class="plain src-cols"><tr><th>column</th><th>attribute</th><th>newest value</th></tr>${cols || '<tr><td colspan="3" class="lvl">no column mapping</td></tr>'}</table></div>`
    + `<div><div class="card wide"><h2>Source</h2><ul class="mx-list"><li><span class="lvl">reads</span> <span class="mono">${esc(d.read)}</span></li>`
    + `${d.intervalMs !== undefined ? `<li><span class="lvl">every</span> ${Math.round(d.intervalMs / 1000)} s</li>` : ''}${d.idProperty ? `<li><span class="lvl">record id</span> <span class="mono">${esc(d.idProperty)}</span></li>` : ''}`
    + `<li><span class="lvl">file</span> <span class="mono small">${esc(d.file)}</span></li></ul>${d.description ? `<p class="lvl">${esc(d.description)}</p>` : ''}</div>`
    + `<div class="card wide"><h2>Edges <span class="lvl">what its records point to, by the contract</span></h2><ul class="mx-list">${edges}</ul></div>`
    + `<div class="card wide"><h2>Newest records</h2><table class="plain src-recs">${recs || '<tr><td class="lvl">none</td></tr>'}</table></div>`
    + `<div class="card wide"><h2>Message <span class="lvl">the record as the broker holds it</span></h2>${msg}</div></div></div>${rec ? versionsHtml(history) : ''}`;
}
