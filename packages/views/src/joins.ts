import type { JsonObject, Model, Instance, Profile } from '@uns-explorer/model-git';
import { alternativesOf, elementIdOf, instanceAt } from '@uns-explorer/model-git';
import { mergedSteps } from '@uns-explorer/records';
import type { Session } from '@uns-explorer/session';
import type { BrokenJoin, IdentityName, JoinField, JoinGroup, JoinName, JoinedRecord, MachineJoins } from './joins-types.ts';
import { drain } from './stepped.ts';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function edgeFields(json: JsonObject): JoinField[] {
  const out: JoinField[] = [];
  const cms = Array.isArray(json['columnMappings']) ? json['columnMappings'].filter((c): c is JsonObject => isObj(c)) : [];
  for (const e of Array.isArray(json['edges']) ? json['edges'].filter((c): c is JsonObject => isObj(c)) : []) {
    // 0.2.15 R0215-FIRSTOF (core 6.2.0): each alternative of a firstOf edge is read as a plain edge (its fkColumn → its targetIdProp)
    for (const { fkColumn, targetIdProp: t } of alternativesOf(e) ?? [{ fkColumn: e['fkColumn'], targetIdProp: e['targetIdProp'] }]) {
      if (t !== 'element_id' && !(Array.isArray(t) && t.includes('element_id'))) continue;
      const f = str(cms.find((c) => c['column'] === fkColumn)?.['smAttribute']);
      if (f === undefined || out.some((x) => x.field === f)) continue;
      const type = str(e['type']);
      out.push(type !== undefined ? { field: f, kind: 'edge', edge: type } : { field: f, kind: 'edge' });
    }
  }
  return out;
}

export function joinFields(model: Model, site: string, sourceId: string): JoinField[] {
  const s = model.sites.find((x) => x.name === site);
  const src = s?.sources.find((x) => x.sourceId === sourceId);
  if (!s || !src) return [];
  const machineFields = new Set<string>();
  for (const x of s.sources) for (const f of edgeFields(x.json)) machineFields.add(f.field);
  const out = edgeFields(src.json);
  const prof = model.profiles.find((p) => p.profileId === src.json['profileRef']);
  // F13: the contract's refTargets of the profile's node win over the property's refStatus (as in relations); a reference whose target key
  // is element_id names a machine too
  const nodes = isObj(model.contract?.json['nodes']) ? model.contract.json['nodes'] : {};
  const label = Object.entries(nodes).find(([, n]) => isObj(n) && n['profile'] === prof?.profileId)?.[0];
  const rts = model.contract?.json['refTargets'];
  for (const p of prof?.properties ?? []) {
    if (p['category'] !== 'Link' || out.some((x) => x.field === p.name)) continue;
    const ct = label !== undefined && isObj(rts) ? rts[`${label}.${p.name}`] : undefined;
    const rs = isObj(ct) ? ct : p['refStatus'];
    const toElement = isObj(rs) && Array.isArray(rs['targets']) && rs['targets'].some((t) => isObj(t) && t['key'] === 'element_id');
    if (!machineFields.has(p.name) && !toElement) continue;
    const f: JoinField = { field: p.name, kind: 'link' };
    if (isObj(rs)) {
      const k = str(rs['kind']);
      const r = str(rs['reason']) ?? (isObj(p['refStatus']) ? str(p['refStatus']['reason']) : undefined);
      if (k !== undefined) f.refStatus = k;
      if (r !== undefined) f.reason = r;
      if (toElement) { const t = (rs['targets'] as unknown[]).find((x) => isObj(x) && x['key'] === 'element_id') as JsonObject; f.target = str(t['node']) ?? ''; }
    }
    out.push(f);
  }
  return out;
}

function namesOf(model: Model, site: string, inst: Instance): JoinName[] {
  const out: JoinName[] = [{ name: inst.id, via: 'id' }];
  const push = (n: unknown, via: JoinName['via']) => {
    const s = str(n);
    if (s !== undefined && !out.some((x) => x.name === s)) out.push({ name: s, via });
  };
  push(inst['code'], 'code');
  // core 6.6.0 / werk1 0.7.9: an alias recorded on the instance itself — { name, measured, on } with its evidence (own comparison run 22.11.:
  // HB760 → cnc-12 resolved in UNS-as-Code but not here, the Explorer read only machine-identity.json)
  for (const a of Array.isArray(inst['aliases']) ? inst['aliases'] : []) push(isObj(a) ? a['name'] : a, 'alias');
  for (const f of model.sites.find((x) => x.name === site)?.files ?? []) {
    if (f.json['mapId'] !== 'machine-identity' || !Array.isArray(f.json['machines'])) continue;
    for (const m of f.json['machines'] as JsonObject[]) {
      if (m['busMachineId'] !== inst.id) continue;
      push(m['erpMachineRef'], 'erp');
      if (Array.isArray(m['erpMachineRefAliases'])) for (const a of m['erpMachineRefAliases'] as unknown[]) push(a, 'alias');
    }
  }
  return out;
}

// UX-P22A: element_id (the codes of the partOf chain) — one implementation, in model-git (model-match reads OT subjects by it, decisions the OT envelope)
export { elementIdOf };

export function identityOf(model: Model, site: string, inst: Instance): { identity: IdentityName[]; evidenceOn?: string } {
  const out: IdentityName[] = [];
  const push = (n: unknown, via: IdentityName['via']) => {
    const s = str(n);
    if (s !== undefined && !out.some((x) => x.name === s && x.via === via)) out.push({ name: s, via });
  };
  push(inst.id, 'bus');
  push(inst['code'], 'code');
  const s = model.sites.find((x) => x.name === site);
  let evidenceOn: string | undefined;
  // core 6.6.0: aliases on the instance, each with its measured evidence and date
  for (const a of Array.isArray(inst['aliases']) ? inst['aliases'] : []) {
    push(isObj(a) ? a['name'] : a, 'alias');
    if (evidenceOn === undefined && isObj(a)) evidenceOn = str(a['on']);
  }
  for (const f of s?.files ?? []) {
    if (f.json['mapId'] !== 'machine-identity' || !Array.isArray(f.json['machines'])) continue;
    for (const m of f.json['machines'] as unknown[]) {
      if (!isObj(m) || m['busMachineId'] !== inst.id) continue;
      push(m['erpMachineRef'], 'erp');
      if (Array.isArray(m['erpMachineRefAliases'])) for (const a of m['erpMachineRefAliases']) push(a, 'alias');
      const ev = m['evidence'];
      if (evidenceOn === undefined && isObj(ev)) evidenceOn = str(ev['on']);
    }
  }
  for (const x of s?.sources ?? []) if (x.json['instanceRef'] === inst.id) push(x.json['machineName'], 'opcua');
  return evidenceOn !== undefined ? { identity: out, evidenceOn } : { identity: out };
}

// the field that decides a record's machine: the first edge field with a value, else the first Link field with one (0.2.20: exported for
// the linked exports of the desktop app — the same decision as machineJoins)
export function decide(fs: JoinField[], data: JsonObject): { f: JoinField; v: string } | undefined {
  for (const kind of ['edge', 'link'] as const) for (const f of fs) {
    if (f.kind !== kind) continue;
    const v = str(data[f.field]);
    if (v !== undefined && v !== '') return { f, v };
  }
  return undefined;
}

/** feat/mcp: opts — only records whose time on the broker is in [from, to] (ms since epoch), at most limit per group (default 5, as the
 *  UI shows); without opts exactly as before */
export function machineJoins(session: Session, id: string, opts: { from?: number; to?: number; limit?: number } = {}): MachineJoins | undefined {
  return drain(machineJoinSteps(session, id, opts));
}
// the newest record first; the key decides between records of the same time
const newestFirst = (a: JoinedRecord, b: JoinedRecord) => b.at - a.at || (a.key < b.key ? -1 : 1);
// the join yields after this many records: well under a millisecond of work, and less overhead than a pause after each one
const JOIN_STEP = 500;
/** the same join as a pass that yields between pieces of work (drain, drainAsync): it goes over every record of the session, which in one go
 *  held the app's main process for up to a second. A caller that lets the event loop through awaits the index's settle() first */
export function* machineJoinSteps(session: Session, id: string, opts: { from?: number; to?: number; limit?: number } = {}): Generator<void, MachineJoins | undefined> {
  const m = session.model();
  const site = m?.model.sites.find((x) => x.name === m.site);
  const inst = site?.instances.find((x) => x.id === id);
  if (!m || !site || !inst) return undefined;
  const names = namesOf(m.model, m.site, inst);
  const elementId = elementIdOf(m.model, m.site, id);
  const fields = new Map<string, JoinField[]>();
  const all = session.records()?.all() ?? [];
  const groups = new Map<string, { count: number; recs: JoinedRecord[]; reference?: { field: string; target: string } }>();
  let read = 0;
  for (const r of all) {
    if (++read % JOIN_STEP === 0) yield;
    if ((opts.from !== undefined && r.receivedAt < opts.from) || (opts.to !== undefined && r.receivedAt > opts.to)) continue;
    // 0.7.2-j J5: a record carrying element_id joins over exactly that value (element id → instance); its data's names do not decide.
    // The site element (or any element other than this machine) joins it nowhere here.
    // F13 (opt-81 19.11.2026): an envelope element that is not a machine (it has parts — the site, an area) does not decide; the record's
    // own field does, below
    const envInst = r.elementId !== undefined ? instanceAt(m.model, m.site, r.elementId) : undefined;
    const envDecides = r.elementId !== undefined && !(envInst !== undefined && site.instances.some((i) => i['partOf'] === envInst.id));
    if (envDecides && r.elementId !== undefined) {
      if (elementId === undefined || envInst?.id !== id) continue;
      const src = site.sources.find((x) => x.sourceId === r.sourceId);
      const pid = String(src?.json['profileRef']);
      const g = groups.get(pid) ?? { count: 0, recs: [] };
      g.count++;
      g.recs.push({ key: `${r.sourceId}/${r.id}`, sourceId: r.sourceId, id: r.id, topic: r.topic, eventType: r.eventType, at: r.receivedAt,
        field: { field: 'element_id', kind: 'element' }, value: r.elementId, name: { name: r.elementId, via: 'element' }, data: r.data, elementId, how: 'element' });
      groups.set(pid, g);
      continue;
    }
    let fs = fields.get(r.sourceId);
    if (!fs) { fs = joinFields(m.model, m.site, r.sourceId); fields.set(r.sourceId, fs); }
    // UX-P22A: one field decides (an edge first); its value must resolve to this instance, which must have an element_id
    const d = decide(fs, r.data);
    const name = d ? names.find((n) => n.name === d.v) : undefined;
    if (elementId === undefined || !d || !name) continue;
    const src = site.sources.find((x) => x.sourceId === r.sourceId);
    const pid = String(src?.json['profileRef']);
    // F13 (opt-81 19.11.2026): a refOnly reference is a value, never a join — its records in a group of their own (how "reference", the
    // field and the target node), so the app still lists them and MCP counts them apart (byReference)
    if (d.f.kind === 'link' && d.f.refStatus === 'refOnly') {
      const gk = `${pid}\u0000reference`;
      const g = groups.get(gk) ?? { count: 0, recs: [], reference: { field: d.f.field, target: d.f.target ?? '' } };
      g.count++;
      g.recs.push({ key: `${r.sourceId}/${r.id}`, sourceId: r.sourceId, id: r.id, topic: r.topic, eventType: r.eventType, at: r.receivedAt, field: d.f, value: d.v, name, data: r.data, elementId, how: 'reference' });
      groups.set(gk, g);
      continue;
    }
    const g = groups.get(pid) ?? { count: 0, recs: [] };
    g.count++;
    g.recs.push({ key: `${r.sourceId}/${r.id}`, sourceId: r.sourceId, id: r.id, topic: r.topic, eventType: r.eventType, at: r.receivedAt, field: d.f, value: d.v, name, data: r.data,
      elementId, how: d.f.kind === 'edge' ? 'edge' : 'resolved' });
    groups.set(pid, g);
  }
  const out: JoinGroup[] = [];
  for (const [gk, g] of groups) {
    const pid = gk.split('\u0000')[0]!;
    const prof = m.model.profiles.find((p) => p.profileId === pid);
    // F3 (0.7.2-j): the code-list values over all joined records of the profile
    const values = codeListCounts(prof, g.recs.map((r) => r.data));
    yield;
    const recs = yield* mergedSteps(newestFirst, [], new Set(), g.recs);
    out.push({
      profileId: pid,
      profileName: str(prof?.json['displayName']) ?? pid,
      entity: str(prof?.json['kgNodeLabel']) ?? pid,
      count: g.count,
      values,
      records: recs.slice(0, opts.limit ?? 5),
      ...(g.reference !== undefined ? { reference: g.reference, ids: [...new Set(recs.map((r) => r.id))] } : {}),
    });
  }
  out.sort((a, b) => b.count - a.count || (a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0) || (a.reference ? 1 : 0) - (b.reference ? 1 : 0));
  return { id, names, ...(elementId !== undefined ? { elementId } : {}), ...identityOf(m.model, m.site, inst), groups: out };
}

// F3 (0.7.2-j): per property of the profile with an enum (a code list in git) the counts of its values in these records; a property
// without any value is left out
export function codeListCounts(prof: Profile | undefined, datas: JsonObject[]): Record<string, Record<string, number>> {
  const values: Record<string, Record<string, number>> = {};
  for (const p of prof?.properties ?? []) {
    if (!Array.isArray(p['enum'])) continue;
    const c: Record<string, number> = {};
    for (const d of datas) { const v = d[p.name]; if (typeof v === 'string' && v !== '') c[v] = (c[v] ?? 0) + 1; }
    if (Object.keys(c).length > 0) values[p.name] = Object.fromEntries(Object.entries(c).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  return values;
}

export function brokenJoins(session: Session): BrokenJoin[] {
  const g = brokenJoinSteps(session);
  for (let r = g.next(); ; r = g.next()) if (r.done === true) return r.value;
}
/** 0.3.0 (QA journey on rc2: stalls right after the work record, while the gaps are made for the tools): the same, with the event loop let
 *  through every 5,000 records */
export async function brokenJoinsAsync(session: Session): Promise<BrokenJoin[]> {
  await session.records()?.settle?.();
  const g = brokenJoinSteps(session);
  for (let r = g.next(); ; r = g.next()) { if (r.done === true) return r.value; await new Promise<void>((ok) => setImmediate(ok)); }
}
function* brokenJoinSteps(session: Session): Generator<void, BrokenJoin[]> {
  const m = session.model();
  const site = m?.model.sites.find((x) => x.name === m.site);
  if (!m || !site) return [];
  const all = new Set<string>();
  for (const inst of site.instances) for (const n of namesOf(m.model, m.site, inst)) all.add(n.name);
  const fields = new Map<string, JoinField[]>();
  const counts = new Map<string, BrokenJoin>();
  let n = 0;
  for (const r of session.records()?.all() ?? []) {
    if (++n % 5000 === 0) yield;
    // 0.7.2-j J5: a record's element_id is broken only when it names no element of the site
    if (r.elementId !== undefined) {
      if (instanceAt(m.model, m.site, r.elementId) !== undefined) continue;
      const key = `${r.sourceId}\u0000element_id\u0000${r.elementId}`;
      const c = counts.get(key);
      if (c) c.count++;
      else counts.set(key, { sourceId: r.sourceId, field: 'element_id', kind: 'element', value: r.elementId, count: 1 });
      continue;
    }
    let fs = fields.get(r.sourceId);
    if (!fs) { fs = joinFields(m.model, m.site, r.sourceId); fields.set(r.sourceId, fs); }
    // UX-P22A: the deciding value names no instance — unresolved, joined nowhere
    const d = decide(fs, r.data);
    if (!d || all.has(d.v)) continue;
    const key = `${r.sourceId}\u0000${d.f.field}\u0000${d.v}`;
    const c = counts.get(key);
    if (c) c.count++;
    else counts.set(key, { sourceId: r.sourceId, field: d.f.field, kind: d.f.kind, value: d.v, count: 1 });
  }
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return [...counts.values()].sort((a, b) => cmp(a.sourceId, b.sourceId) || cmp(a.field, b.field) || b.count - a.count || cmp(a.value, b.value));
}
