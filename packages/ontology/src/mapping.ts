import type { Model, Profile } from '@uns-explorer/model-git';
import { alternativesOf } from '@uns-explorer/model-git';
import type { MappingRow, MappingTarget, ProfileCoverage, SourceMapping } from './mapping-types.ts';

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function rows(list: unknown, p: Profile | undefined): MappingRow[] {
  if (!Array.isArray(list)) return [];
  const out: MappingRow[] = [];
  for (const m of list) {
    if (!isObj(m)) continue;
    // 0.2.8 UX-C6 (core 6.0.0): a fixed value (const) maps too — before, it was dropped and the attribute counted as unmapped
    const fixed = m['const'] === undefined || m['const'] === null || typeof m['const'] === 'object' ? undefined : String(m['const']);
    const from = str(m['column']) ?? str(m['opcuaNodeId']) ?? str(m['dataItemId']) ?? (fixed !== undefined ? `= ${fixed}` : undefined);
    const to = str(m['smAttribute']);
    if (from === undefined || to === undefined) continue;
    const row: MappingRow = { from, to, known: p !== undefined && p.properties.some((q) => q.name === to) };
    if (fixed !== undefined && str(m['column']) === undefined) row.const = fixed;
    const vm = m['valueMap'];
    if (isObj(vm)) row.values = Object.fromEntries(Object.entries(vm).map(([k, v]) => [k, String(v)]));
    out.push(row);
  }
  return out;
}

export function mappingIndex(model: Model, site: string): SourceMapping[] {
  const s = model.sites.find((x) => x.name === site);
  if (s === undefined) return [];
  const nodes = isObj(model.contract?.json['nodes']) ? model.contract.json['nodes'] as Record<string, unknown> : {};
  const target = (profileId: string, list: unknown): MappingTarget => {
    const p = model.profiles.find((x) => x.profileId === profileId);
    const ns: string[] = [];
    for (const [label, n] of Object.entries(nodes)) if (isObj(n) && str(n['profile']) === profileId) ns.push(label);
    return { profileId, profileName: str(p?.json['displayName']) ?? profileId, nodes: ns, rows: rows(list, p) };
  };
  const out: SourceMapping[] = [];
  for (const src of s.sources) {
    const j = src.json;
    const main = Array.isArray(j['columnMappings']) ? j['columnMappings'] : Array.isArray(j['nodeMappings']) ? j['nodeMappings'] : j['dataItemMappings'];
    const targets = [target(str(j['profileRef']) ?? '', main)];
    if (Array.isArray(j['objects'])) for (const o of j['objects']) {
      if (!isObj(o)) continue;
      const ref = str(o['profileRef']);
      if (ref === undefined) continue;
      const list = Array.isArray(o['nodeMappings']) ? o['nodeMappings'] : Array.isArray(o['dataItemMappings']) ? o['dataItemMappings'] : o['columnMappings'];
      targets.push(target(ref, list));
    }
    const edges: SourceMapping['edges'] = [];
    const mapped = (column: string) => targets[0]!.rows.some((r) => r.from === column);
    if (Array.isArray(j['edges'])) for (const e of j['edges']) {
      if (!isObj(e)) continue;
      // 0.2.15 R0215-FIRSTOF (core 6.2.0): a firstOf edge — one row per alternative, in priority order, numbered from 1
      const alts = alternativesOf(e);
      if (alts !== undefined) {
        alts.forEach((a, i) => edges.push({ type: str(e['type']) ?? '', column: a.fkColumn, target: a.targetIdProp, mapped: mapped(a.fkColumn), alternative: i + 1 }));
        continue;
      }
      const column = str(e['fkColumn']);
      if (column === undefined) continue;
      edges.push({ type: str(e['type']) ?? '', column, target: str(e['targetIdProp']) ?? '', mapped: mapped(column) });
    }
    const m: SourceMapping = { sourceId: src.sourceId, path: src.path, sourceType: str(j['sourceType']) ?? '', world: Array.isArray(j['columnMappings']) ? 'it' : 'ot', targets, edges };
    const inst = str(j['instanceRef']);
    if (inst !== undefined) m.instance = inst;
    out.push(m);
  }
  return out.sort((a, b) => (a.world === b.world ? (a.sourceId < b.sourceId ? -1 : 1) : a.world === 'it' ? -1 : 1));
}

export function coverage(model: Model, site: string): ProfileCoverage[] {
  const byId = new Map<string, { name: string; tos: Set<string>; sources: Set<string> }>();
  for (const m of mappingIndex(model, site)) for (const t of m.targets) {
    if (t.profileId === '') continue;
    const e = byId.get(t.profileId) ?? { name: t.profileName, tos: new Set<string>(), sources: new Set<string>() };
    for (const r of t.rows) e.tos.add(r.to);
    e.sources.add(m.sourceId);
    byId.set(t.profileId, e);
  }
  const out: ProfileCoverage[] = [];
  for (const [profileId, e] of byId) {
    const p = model.profiles.find((x) => x.profileId === profileId);
    const names = p === undefined ? [] : p.properties.map((x) => x.name);
    out.push({ profileId, profileName: e.name, properties: names.length, mapped: names.filter((n) => e.tos.has(n)), unmapped: names.filter((n) => !e.tos.has(n)), sources: [...e.sources].sort() });
  }
  return out.sort((a, b) => (a.profileName === b.profileName ? (a.profileId < b.profileId ? -1 : 1) : a.profileName < b.profileName ? -1 : 1));
}
