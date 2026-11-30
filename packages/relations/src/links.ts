// UX-F1 (0.2.13, owner 11.11.2026: Follow shows the links of the data in both directions; a match found only by value is shown,
// marked). The model explains a link in one of three ways — an edge of the source, a relationship of the profile (carried by the field
// that names its targetIdProp), a Link with refStatus.target {node, key}; a Link (or *_ref field) the model gives no target is looked
// up by its value among the keys of all records (basis "value"). A field the model explains is never also a value link.
import type { Instance, Json, JsonObject, Model, Profile, Source } from '@uns-explorer/model-git';
import { alternativesOf, instanceAt } from '@uns-explorer/model-git';
import type { BusinessRecord, RecordIndex } from '@uns-explorer/records';
import type { Link, LinkBasis } from './types.ts';

const isObj = (v: Json | undefined): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: Json | undefined): string | undefined => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
// 0.2.17 R0217-GAPS-FAST: what is read from the model alone is read once per model (a loaded model is never changed) — Gaps asks it for
// every record, ~30,000 on the demo broker
function perModel<K extends object, V>(f: (k: K) => V): (k: K) => V {
  const memo = new WeakMap<K, V>();
  return (k) => { let v = memo.get(k); if (v === undefined) { v = f(k); memo.set(k, v); } return v; };
}

function fieldOf(source: Source, column: string): string | undefined {
  const cm = source.json['columnMappings'];
  if (!Array.isArray(cm)) return undefined;
  for (const m of cm) {
    if (isObj(m) && m['column'] === column) {
      const a = m['smAttribute'];
      if (typeof a === 'string') return a;
    }
  }
  return undefined;
}
const unmapped = (fkColumn: string) => `fkColumn ${fkColumn} has no column mapping`;

/** 0.2.15 R0215-FIRSTOF: one alternative of a firstOf edge — the field its fkColumn maps to (the fkColumn itself, with problem, when no
 *  column mapping names it) and the key property it names */
interface Alternative { field: string; targetIdProp: string; problem?: string }

/** one link the model declares for the records of a source: which field carries it, what it points to, on what basis.
 *  targets (basis target): the concrete contract nodes it may point to, each with its key; targetBy: the property whose value names the
 *  node; external: a target outside the model; alternatives (0.2.15 R0215-FIRSTOF): a firstOf edge — its alternatives in priority
 *  order, field and targetIdProp are the first one's (linksOf draws the link per record) */
interface Declared { field: string; relation: string; targetIdProp: string; basis: Exclude<LinkBasis, 'value'>; declaredIn: string; reverse?: boolean; problem?: string;
  targets?: { node: string; key: string }[]; targetBy?: string; external?: string; alternatives?: Alternative[] }

interface Node { key: string; profile?: string; parentType?: string; abstract?: boolean }
const nodesOf = perModel((model: Model): Map<string, Node> => {
  const out = new Map<string, Node>();
  const nodes = model.contract?.json['nodes'];
  if (isObj(nodes)) for (const [label, n] of Object.entries(nodes)) if (isObj(n) && typeof n['key'] === 'string')
    out.set(label, { key: n['key'], ...(typeof n['profile'] === 'string' ? { profile: n['profile'] } : {}), ...(typeof n['parentType'] === 'string' ? { parentType: n['parentType'] } : {}), ...(n['abstract'] === true ? { abstract: true } : {}) });
  return out;
});
// UX-F1b: a target node and every concrete node below it (parentType chain) — an abstract node (Machine, Tooling) stands for those
function concrete(nodes: Map<string, Node>, label: string): string[] {
  const out: string[] = [];
  const walk = (l: string, depth: number) => {
    if (depth > 8) return;
    if (nodes.get(l)?.abstract !== true) out.push(l);
    for (const [k, n] of nodes) if (n.parentType === l) walk(k, depth + 1);
  };
  walk(label, 0);
  return [...new Set(out)];
}
// UX-F1b: the reference target of a property, in the form agreed with the 0.7.x session (owner 11.11.2026): contract.refTargets first,
// else refStatus on the property; undefined when the model names none
function refTarget(model: Model, nodes: Map<string, Node>, ownLabel: string | undefined, p: JsonObject & { name: string }): (Omit<Declared, 'field' | 'declaredIn' | 'basis' | 'targetIdProp'> & { refOnly?: true }) | undefined {
  const rt = model.contract?.json['refTargets'];
  const fromContract = ownLabel !== undefined && isObj(rt) ? rt[`${ownLabel}.${p.name}`] : undefined;
  const spec = isObj(fromContract) ? fromContract : isObj(p['refStatus']) ? p['refStatus'] : undefined;
  if (spec === undefined) return undefined;
  const raw = Array.isArray(spec['targets']) ? spec['targets'] : [];
  const ext = spec['external'];
  if (raw.length === 0 && !isObj(ext)) return undefined;
  const targets: { node: string; key: string }[] = [];
  for (const t of raw) {
    const node = typeof t === 'string' ? t : isObj(t) && typeof t['node'] === 'string' ? t['node'] : undefined;
    if (node === undefined) continue;
    for (const c of concrete(nodes, node)) {
      const key = isObj(t) && typeof t['key'] === 'string' && c === node ? t['key'] : nodes.get(c)?.key;
      if (key !== undefined && !targets.some((x) => x.node === c)) targets.push({ node: c, key });
    }
  }
  return {
    ...(spec['kind'] === 'refOnly' ? { refOnly: true } : {}),
    relation: typeof spec['relationship'] === 'string' ? spec['relationship'] : 'field',
    ...(spec['direction'] === 'in' ? { reverse: true } : {}),
    targets,
    ...(typeof spec['targetBy'] === 'string' ? { targetBy: spec['targetBy'] } : {}),
    ...(isObj(ext) ? { external: `${String(ext['system'] ?? '')} ${String(ext['object'] ?? '')}.${String(ext['key'] ?? '')}`.trim() } : {}),
  };
}

const profileOf = (model: Model, source: Source): Profile | undefined => model.profiles.find((p) => p.profileId === source.json['profileRef']);
const nodeKeys = perModel((model: Model): Map<string, string> => {
  const out = new Map<string, string>();
  const nodes = model.contract?.json['nodes'];
  if (isObj(nodes)) for (const [label, n] of Object.entries(nodes)) if (isObj(n) && typeof n['key'] === 'string') out.set(label, n['key']);
  return out;
});
const nodeKeysByProfile = perModel((model: Model): Map<string, string> => {
  const out = new Map<string, string>();
  const nodes = model.contract?.json['nodes'];
  if (isObj(nodes)) for (const n of Object.values(nodes)) if (isObj(n) && typeof n['key'] === 'string' && typeof n['profile'] === 'string') out.set(n['profile'], n['key']);
  return out;
});
// the field that carries a relationship: the property named like its targetIdProp, else <stem>_ref for <stem>_no / <stem>_id
function carrier(profile: Profile, targetIdProp: string): string | undefined {
  if (profile.properties.some((p) => p.name === targetIdProp)) return targetIdProp;
  const m = /^(.*)_(no|id)$/.exec(targetIdProp);
  return m && profile.properties.some((p) => p.name === `${m[1]}_ref`) ? `${m[1]}_ref` : undefined;
}
const isLinkField = (p: JsonObject & { name: string }) => p['category'] === 'Link' || p.name.endsWith('_ref');

const declaredMemo = new WeakMap<Model, WeakMap<Source, { links: Declared[]; valueFields: string[] }>>();
function declared(model: Model, source: Source): { links: Declared[]; valueFields: string[] } {
  let m = declaredMemo.get(model);
  if (m === undefined) { m = new WeakMap(); declaredMemo.set(model, m); }
  let d = m.get(source);
  if (d === undefined) { d = declaredOnce(model, source); m.set(source, d); }
  return d;
}
function declaredOnce(model: Model, source: Source): { links: Declared[]; valueFields: string[] } {
  const links: Declared[] = [];
  const covered = new Set<string>();
  const e = source.json['edges'];
  for (const x of Array.isArray(e) ? e : []) {
    if (!isObj(x) || typeof x['type'] !== 'string') continue;
    const reverse = x['direction'] === 'in' ? { reverse: true } : {};
    // 0.2.15 R0215-FIRSTOF (core 6.2.0): a firstOf edge is ONE link that keeps its alternatives in priority order — linksOf draws it per
    // record on the first alternative with a value. Every alternative's field is covered: the profile gives none of them a link of its own
    const alts = alternativesOf(x);
    if (alts !== undefined) {
      const alternatives = alts.map((a): Alternative => {
        const field = fieldOf(source, a.fkColumn);
        return field === undefined ? { field: a.fkColumn, targetIdProp: a.targetIdProp, problem: unmapped(a.fkColumn) } : { field, targetIdProp: a.targetIdProp };
      });
      const fields = alternatives.filter((a) => a.problem === undefined).map((a) => a.field);
      // as a plain edge: not drawn again on what earlier edges already carry
      if (fields.length > 0 && fields.every((f) => covered.has(f))) continue;
      for (const f of fields) covered.add(f);
      links.push({ field: alternatives[0]!.field, relation: x['type'], targetIdProp: alternatives[0]!.targetIdProp, basis: 'edge', declaredIn: source.path, ...reverse, alternatives });
      continue;
    }
    if (typeof x['fkColumn'] !== 'string' || typeof x['targetIdProp'] !== 'string') continue;
    const field = fieldOf(source, x['fkColumn']);
    if (field === undefined) {
      links.push({ field: x['fkColumn'], relation: x['type'], targetIdProp: x['targetIdProp'], basis: 'edge', declaredIn: source.path, ...reverse, problem: unmapped(x['fkColumn']) });
      continue;
    }
    if (covered.has(field)) continue;
    covered.add(field);
    links.push({ field, relation: x['type'], targetIdProp: x['targetIdProp'], basis: 'edge', declaredIn: source.path, ...reverse });
  }
  const profile = profileOf(model, source);
  const valueFields: string[] = [];
  if (profile) {
    // the record's own key never carries an outgoing relationship (ASSEMBLED_FROM MaterialLot.material_lot_no is another lot)
    const ownKey = [...nodeKeysByProfile(model)].find(([pid]) => pid === profile.profileId)?.[1];
    if (ownKey !== undefined) covered.add(ownKey);
    // UX-F1b: what the model says explicitly about a property's target (contract.refTargets, refStatus) comes before any name rule
    const nodes = nodesOf(model);
    const ownLabel = [...nodes].find(([, n]) => n.profile === profile.profileId)?.[0];
    for (const p of profile.properties) {
      if (covered.has(p.name)) continue;
      const t = refTarget(model, nodes, ownLabel, p);
      if (t === undefined) continue;
      covered.add(p.name);
      const keys = [...new Set((t.targets ?? []).map((x) => x.key))];
      // F11: a refOnly target is a value reference (basis reference), a kind "edge" target a declared relation (basis target)
      const { refOnly, ...decl } = t;
      links.push({ field: p.name, basis: refOnly === true ? 'reference' : 'target', declaredIn: profile.path, targetIdProp: keys.length === 1 ? keys[0]! : '', ...decl });
    }
    const rels = profile.json['relationships'];
    for (const r of Array.isArray(rels) ? rels : []) {
      if (!isObj(r) || typeof r['type'] !== 'string' || typeof r['targetIdProp'] !== 'string') continue;
      const field = carrier(profile, r['targetIdProp']);
      if (field === undefined || covered.has(field)) continue;
      covered.add(field);
      links.push({ field, relation: r['type'], targetIdProp: r['targetIdProp'], basis: 'relationship', declaredIn: profile.path });
    }
    for (const p of profile.properties) {
      if (covered.has(p.name) || !isLinkField(p)) continue;
      covered.add(p.name);
      valueFields.push(p.name);
    }
  }
  return { links, valueFields };
}

// 0.2.15 R0215-FIRSTOF (core 6.2.0): the alternative of a firstOf edge a record draws — the first whose field holds a value (not null,
// not ''); an alternative no column maps ends the search (its value never reaches the record: the edge cannot be decided past it). None
// holds one ⇒ the first alternative, a link with an empty value as a plain edge whose field is empty
const filled = (v: Json | undefined): boolean => v !== undefined && v !== null && v !== '';
function drawn(alternatives: Alternative[], record: BusinessRecord): Alternative {
  return alternatives.find((a) => a.problem !== undefined || filled(record.data[a.field])) ?? alternatives[0]!;
}
// 0.2.15 R0215-FIRSTOF: a declared link as the links that can point at a record — a firstOf edge once per alternative, each from the
// records that draw that alternative only (drawnBy); any other link as it is
type Way = Declared & { drawnBy?: (r: BusinessRecord) => boolean };
const perAlternative = (d: Declared): Way[] => d.alternatives === undefined ? [d]
  : d.alternatives.map((a, _, all) => ({ ...d, ...a, drawnBy: (r: BusinessRecord) => drawn(all, r) === a }));
// 0.3.0 (QA compare runs 27.11.2026, an 8D's order_context: seconds per call): the ways of a source's declared links, made once per
// source of the model — they were made anew for every source and every record a follow reached
const waysMemo = new WeakMap<{ links: Declared[] }, Way[]>();
const waysOf = (d2: { links: Declared[] }): Way[] => { let w = waysMemo.get(d2); if (w === undefined) { w = d2.links.flatMap(perAlternative); waysMemo.set(d2, w); } return w; };
const keysMemo = new WeakMap<Map<string, string>, string[]>();

// by id or code; 0.7.2-j J5: else a value that is exactly an element id of the site (codes along partOf, from the model)
const findInstances = (model: Model, site: string, instances: Instance[], value: string): Instance[] => {
  const hit = instances.filter((i) => i.id === value || i['code'] === value);
  if (hit.length > 0) return hit;
  const el = instanceAt(model, site, value);
  return el === undefined ? [] : [el];
};

// UX-F2 (0.2.14): the sources of the site whose records are of these contract nodes (by the node's profile) — where a missing target
// would come from; undefined when none
// 0.3.0: remembered per model, site and labels — asked for each link a follow does not find, record by record
const sourcesMemo = new WeakMap<Model, WeakMap<object, Map<string, string[] | undefined>>>();
function sourcesOfNodes(model: Model, site: { sources: Source[] }, labels: string[]): string[] | undefined {
  let bySite = sourcesMemo.get(model);
  if (bySite === undefined) { bySite = new WeakMap(); sourcesMemo.set(model, bySite); }
  let m = bySite.get(site);
  if (m === undefined) { m = new Map(); bySite.set(site, m); }
  const k = labels.join('\u0000');
  if (m.has(k)) { const r = m.get(k); return r === undefined ? undefined : [...r]; }
  const r = sourcesOfNodes0(model, site, labels);
  m.set(k, r);
  return r === undefined ? undefined : [...r];
}
function sourcesOfNodes0(model: Model, site: { sources: Source[] }, labels: string[]): string[] | undefined {
  const nodes = nodesOf(model);
  const profiles = new Set(labels.map((l) => nodes.get(l)?.profile).filter((p): p is string => p !== undefined));
  const out = [...new Set(site.sources.filter((x) => profiles.has(String(x.json['profileRef']))).map((x) => x.sourceId))];
  return out.length > 0 ? out : undefined;
}
// the nodes whose key the field's name ends with: sales_order_ref → order_no, production_order_ref → production_order_no and order_no,
// parent_inspection_lot_ref → lot_no (a plant instance's element_id is no record)
function nodesByName(model: Model, field: string): string[] {
  const parts = field.replace(/_(ref|no|id)$/, '').split('_');
  const want = new Set(parts.flatMap((_, i) => { const x = parts.slice(i).join('_'); return [`${x}_no`, `${x}_id`]; }));
  return [...nodeKeys(model)].filter(([, k]) => want.has(k) && k !== 'element_id').map(([label]) => label);
}

/** 0.2.17 R0217-GAPS-FAST: declaredOut — only what the record points to by what the model declares (edge, relationship, model target),
 *  without where a missing target would come from (loadFrom); no links by value, nothing pointing here. What Gaps needs per record. */
export interface LinksOptions { declaredOut?: boolean }

export function linksOf(record: BusinessRecord, index: RecordIndex, model: Model, site: string, opts: LinksOptions = {}): Link[] {
  const s = model.sites.find((x) => x.name === site);
  const source = s?.sources.find((x) => x.sourceId === record.sourceId);
  if (!s || !source) return [];
  const links: Link[] = [];
  const notSelf = (rs: BusinessRecord[]) => rs.filter((r) => r !== record);
  const own = declared(model, source);

  // out: what this record points to
  for (const decl of own.links) {
    // 0.2.15 R0215-FIRSTOF: a firstOf edge as the alternative this record draws — its field and targetIdProp (its problem: no column)
    const d = decl.alternatives === undefined ? decl : { ...decl, ...drawn(decl.alternatives, record) };
    const value = d.problem || d.external ? '' : text(record.data[d.field]) ?? '';
    let records: BusinessRecord[] = [];
    let instances: Instance[] = [];
    let targetIdProp = d.targetIdProp;
    // UX-F1b: the declared target nodes (targetBy: the one the record names); each looked up by its own key and kind
    const named = d.targets !== undefined && d.targetBy !== undefined ? text(record.data[d.targetBy]) : undefined;
    const tg = d.targets === undefined ? undefined : named !== undefined ? d.targets.filter((t) => t.node === named || concrete(nodesOf(model), named).includes(t.node)) : d.targets;
    if (value !== '' && tg !== undefined) {
      for (const t of tg) {
        if (t.key === 'element_id') { const hit = findInstances(model, s.name, s.instances, value).filter((i) => !instances.includes(i)); if (hit.length) { instances.push(...hit); targetIdProp = 'element_id'; } continue; }
        const hit = notSelf(index.byKey(t.key, value)).filter((r) => r.label === t.node && !records.includes(r));
        if (hit.length) { records.push(...hit); if (targetIdProp === '' || records.length === hit.length) targetIdProp = t.key; }
      }
      if (targetIdProp === '' && tg.length > 0 && new Set(tg.map((t) => t.key)).size === 1) targetIdProp = tg[0]!.key;
    } else if (value !== '') {
      if (d.targetIdProp === 'element_id') instances = findInstances(model, s.name, s.instances, value);
      else records = notSelf(index.byKey(d.targetIdProp, value));
    }
    const found = records.length + instances.length > 0;
    // UX-F2 (0.2.14): not found — where its target would come from (the nodes the model names; a targetIdProp: the nodes with that key)
    const loadFrom = found || value === '' || opts.declaredOut ? undefined : sourcesOfNodes(model, s, tg !== undefined
      ? tg.filter((t) => t.key !== 'element_id').map((t) => t.node)
      : d.targetIdProp === 'element_id' ? [] : [...nodeKeys(model)].filter(([, k]) => k === d.targetIdProp).map(([l]) => l));
    links.push({ basis: d.basis, relation: d.relation, direction: 'out', field: d.field, value: d.external ? text(record.data[d.field]) ?? '' : value, targetIdProp, records, instances, found, declaredIn: d.declaredIn,
      ...(d.reverse ? { reverse: true } : {}), ...(d.problem ? { problem: d.problem } : {}), ...(d.external ? { external: d.external } : {}), ...(loadFrom ? { loadFrom } : {}) });
  }
  if (opts.declaredOut) return links;
  // by value: the Links the model gives no target, and *_ref fields of the payload no property names
  const nk = nodeKeys(model);
  let keys = keysMemo.get(nk);
  if (keys === undefined) { keys = [...new Set(nk.values())]; keysMemo.set(nk, keys); }
  // 0.2.15 R0215-FIRSTOF: a firstOf edge explains the fields of all its alternatives
  const explained = new Set(own.links.flatMap((d) => d.alternatives?.map((a) => a.field) ?? [d.field]));
  const valueFields = [...own.valueFields, ...Object.keys(record.data).filter((f) => f.endsWith('_ref') && !explained.has(f) && !own.valueFields.includes(f))];
  for (const f of valueFields) {
    const value = text(record.data[f]) ?? '';
    let records: BusinessRecord[] = [];
    let instances: Instance[] = [];
    let targetIdProp = '';
    if (value !== '') {
      // the key the field's name suggests (<stem>_ref → <stem>_no / <stem>_id) first, then every other key of the contract
      const stem = f.replace(/_ref$/, '');
      const named = keys.filter((k) => k === `${stem}_no` || k === `${stem}_id`);
      for (const k of [...named, ...keys.filter((k) => !named.includes(k))]) {
        const hit = notSelf(index.byKey(k, value));
        if (hit.length === 0) continue;
        if (targetIdProp === '') targetIdProp = k;
        records.push(...hit.filter((r) => !records.includes(r)));
      }
      if (records.length === 0) {
        instances = findInstances(model, s.name, s.instances, value);
        if (instances.length > 0) targetIdProp = 'element_id';
      }
    }
    const found = records.length + instances.length > 0;
    // UX-F2 (0.2.14): not found — the nodes whose key the field's name ends with (not every key: a question per source per value)
    const loadFrom = found || value === '' ? undefined : sourcesOfNodes(model, s, nodesByName(model, f));
    links.push({ basis: 'value', relation: 'field', direction: 'out', field: f, value, targetIdProp, records, instances, found, declaredIn: '', ...(loadFrom ? { loadFrom } : {}) });
  }

  // in: the records of every source that point to this one — by what their model declares, else by value
  if (record.key !== undefined && record.keyValue !== '') {
    for (const s2 of s.sources) {
      const d2 = declared(model, s2);
      // 0.2.15 R0215-FIRSTOF: a firstOf edge points here through each of its alternatives, from the records that draw that one only
      for (const d of waysOf(d2)) {
        if (d.problem || d.external) continue;
        // a declared target: this record's kind must be one of its nodes, by that node's key (targetBy: the referring record names it)
        if (d.targets !== undefined) { if (!d.targets.some((t) => t.node === record.label && t.key === record.key)) continue; }
        else if (d.targetIdProp !== record.key) continue;
        let records = notSelf(index.where(s2.sourceId, d.field, record.keyValue));
        if (d.targetBy !== undefined) records = records.filter((r) => text(r.data[d.targetBy!]) === record.label);
        if (d.drawnBy !== undefined) records = records.filter(d.drawnBy);
        if (records.length === 0) continue;
        links.push({ basis: d.basis, relation: d.relation, direction: 'in', field: d.field, value: record.keyValue, targetIdProp: record.key, records, instances: [], found: true, declaredIn: d.declaredIn, ...(d.reverse ? { reverse: true } : {}) });
      }
      for (const f of d2.valueFields) {
        const records = notSelf(index.where(s2.sourceId, f, record.keyValue));
        if (records.length === 0) continue;
        links.push({ basis: 'value', relation: 'field', direction: 'in', field: f, value: record.keyValue, targetIdProp: record.key, records, instances: [], found: true, declaredIn: '' });
      }
    }
  }
  return links;
}

/** 0.3.0 (QA journey on rc1: the first order_context over ~245 k records held the app ~0.8 s, ~0.5 s of it making the index's lists on
 *  the first ask): the lists linksOf asks the index for — byKey, and where() per source and field that can point to a record — made
 *  ahead, one list at a time with the event loop let through in between. The answers stay the same; only the first ask is no longer long. */
export async function warmLinks(index: RecordIndex, model: Model, site: string): Promise<void> {
  const breathe = () => new Promise<void>((ok) => setImmediate(ok));
  await index.warm?.();
  const s = model.sites.find((x) => x.name === site);
  for (const s2 of s?.sources ?? []) {
    const d2 = declared(model, s2);
    const fields = new Set([...waysOf(d2).filter((d) => !d.problem && !d.external).map((d) => d.field), ...d2.valueFields]);
    for (const f of fields) { index.where(s2.sourceId, f, ''); await breathe(); }
  }
}
