import type { Model, Profile } from '@uns-explorer/model-git';
import type { Neighbor, ProfileCard, ProfileEntry, ProfileGraph } from './types.ts';

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nameOf = (p: Profile | undefined, id: string): string => (p !== undefined ? str(p.json['displayName']) ?? id : id);

function card(p: Profile): ProfileCard {
  const j = p.json;
  const isa95 = isObj(j['isa95']) && typeof j['isa95']['objectModel'] === 'string'
    ? {
        objectModel: j['isa95']['objectModel'] as string,
        ...(typeof j['isa95']['part'] === 'number' ? { part: j['isa95']['part'] as number } : {}),
        ...(typeof j['isa95']['equipmentLevel'] === 'string' ? { level: j['isa95']['equipmentLevel'] as string }
          : typeof j['isa95']['level'] === 'number' ? { level: String(j['isa95']['level']) } : {}),
      }
    : undefined;
  return {
    profileId: p.profileId,
    version: str(j['version']) ?? '',
    displayName: nameOf(p, p.profileId),
    category: str(j['category']) ?? '',
    description: str(j['description']) ?? '',
    ...(isa95 !== undefined ? { isa95 } : {}),
    properties: p.properties.map((x) => ({
      name: x.name,
      dataType: str(x['dataType']) ?? '',
      ...(str(x['unit']) !== undefined ? { unit: str(x['unit'])! } : {}),
      ...(str(x['delivery']) !== undefined ? { delivery: str(x['delivery'])! } : {}),
      required: x['required'] === true,
    })),
    constraints: p.constraints.map((c) => c.name),
  };
}

export function profileGraph(model: Model, site: string, profileId: string): ProfileGraph | undefined {
  const p = model.profiles.find((x) => x.profileId === profileId);
  if (p === undefined) return undefined;
  const nodes = isObj(model.contract?.json['nodes']) ? model.contract.json['nodes'] as Record<string, unknown> : {};
  const profOf = (label: string): string | undefined => {
    const n = nodes[label];
    return isObj(n) ? str(n['profile']) : undefined;
  };
  const mine = Object.keys(nodes).filter((l) => profOf(l) === profileId);
  // only well-formed edges: { type, from, to: string[] } (a hand-edited contract must not break the view)
  const edges = (Array.isArray(model.contract?.json['edges']) ? (model.contract.json['edges'] as unknown[]) : [])
    .filter((e): e is { type: string; from: string; to: string[] } => isObj(e) && typeof e['from'] === 'string' && Array.isArray(e['to']))
    .map((e) => ({ type: str(e.type) ?? '', from: e.from, to: e.to.filter((t): t is string => typeof t === 'string') }));
  const neighbors: Neighbor[] = [];
  const pt = str(p.json['parentType']);
  if (pt !== undefined && pt !== '') {
    const pid = model.profiles.some((x) => x.profileId === pt) ? pt : profOf(pt) ?? pt;
    neighbors.push({ kind: 'parent', label: nameOf(model.profiles.find((x) => x.profileId === pid), pt), relation: 'is a', profileId: pid });
  }
  for (const k of model.profiles.filter((x) => x.json['parentType'] === profileId || mine.includes(str(x.json['parentType']) ?? '')).sort((a, b) => (a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0)))
    neighbors.push({ kind: 'child', label: nameOf(k, k.profileId), relation: 'specialised by', profileId: k.profileId });
  for (const e of edges) if (mine.includes(e.from)) for (const t of e.to)
    neighbors.push({ kind: 'contract-out', label: t, relation: e.type, ...(profOf(t) !== undefined ? { profileId: profOf(t)! } : {}) });
  for (const e of edges) if (!mine.includes(e.from) && e.to.some((t) => mine.includes(t)))
    neighbors.push({ kind: 'contract-in', label: e.from, relation: e.type, ...(profOf(e.from) !== undefined ? { profileId: profOf(e.from)! } : {}) });
  const s = model.sites.find((x) => x.name === site);
  if (s !== undefined) {
    for (const src of s.sources.filter((x) => x.json['profileRef'] === profileId).sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0))) {
      const n = Array.isArray(src.json['columnMappings']) ? (src.json['columnMappings'] as unknown[]).length
        : Array.isArray(src.json['nodeMappings']) ? (src.json['nodeMappings'] as unknown[]).length
        : Array.isArray(src.json['dataItemMappings']) ? (src.json['dataItemMappings'] as unknown[]).length : 0;
      neighbors.push({ kind: 'source', label: src.sourceId, relation: 'feeds', detail: `${str(src.json['sourceType']) ?? ''} · ${n} mappings` });
    }
    for (const i of s.instances.filter((x) => x['class'] === profileId).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))
      neighbors.push({ kind: 'instance', label: i.id, relation: 'instance', ...(str(i['name']) !== undefined ? { detail: str(i['name'])! } : {}) });
  }
  return { card: card(p), nodes: mine, neighbors };
}

export function profileIndex(model: Model): ProfileEntry[] {
  return model.profiles
    .map((p) => ({ profileId: p.profileId, displayName: nameOf(p, p.profileId), category: str(p.json['category']) ?? '' }))
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0));
}
