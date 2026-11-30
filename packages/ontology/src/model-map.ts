import type { JsonObject, Model, Profile } from '@uns-explorer/model-git';
import type { Domain, MapCard, MapDomain, MapLink, ModelMap } from './map-types.ts';

export const EQUIPMENT_LEVELS = ['Enterprise', 'Site', 'Area', 'WorkCenter', 'ProcessCell', 'ProductionUnit', 'ProductionLine', 'StorageZone', 'Unit', 'WorkUnit', 'EquipmentModule', 'ControlModule'];
export const DOMAIN_ORDER: Domain[] = ['equipment', 'operations', 'batch', 'material', 'quality', 'personnel', 'intelligence', 'other'];

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const domainOf = (p: Profile): Domain => {
  const folder = /^standard\/profiles\/([^/]+)\//.exec(p.path)?.[1] ?? '';
  return (DOMAIN_ORDER as readonly string[]).includes(folder) && folder !== 'other' ? (folder as Domain) : 'other';
};

const cardOf = (p: Profile): MapCard => {
  const isa95 = isObj(p.json['isa95']) ? p.json['isa95'] : undefined;
  const card: MapCard = { profileId: p.profileId, name: str(p.json['displayName']) ?? p.profileId, attributes: p.properties.length, abstract: p.json['abstract'] === true };
  const om = isa95 ? str(isa95['objectModel']) : undefined;
  const lvl = isa95 ? str(isa95['equipmentLevel']) : undefined;
  if (om !== undefined) card.objectModel = om;
  if (lvl !== undefined) card.level = lvl;
  // the norm of the class as the model states it: an ISA-88 block wins (a batch class), else the ISA-95 part; a class without either is an extension
  const isa88 = isObj(p.json['isa88']) ? p.json['isa88'] : undefined;
  const part = (o: JsonObject | undefined) => (o && typeof o['part'] === 'number' ? o['part'] : undefined);
  if (isa88) { const n = part(isa88); card.norm = n === undefined ? { standard: 'ISA-88' } : { standard: 'ISA-88', part: n }; }
  else if (part(isa95) !== undefined && om !== 'Extension') card.norm = { standard: 'ISA-95', part: part(isa95)! };
  const layer = str(p.json['layer']);
  if (layer === 'use-case' || layer === 'process' || layer === 'resource') card.layer = layer;
  return card;
};

const byName = (a: MapCard, b: MapCard): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0);

export function modelMap(model: Model, site: string): ModelMap {
  const cards = model.profiles.map(cardOf);
  const byDomain = new Map<Domain, MapCard[]>();
  for (const [i, p] of model.profiles.entries()) {
    const d = domainOf(p);
    const list = byDomain.get(d) ?? [];
    list.push(cards[i]!);
    byDomain.set(d, list);
  }
  const domains: MapDomain[] = [];
  for (const d of DOMAIN_ORDER) {
    const list = byDomain.get(d);
    if (!list || list.length === 0) continue;
    if (d === 'equipment') {
      const columns: { name: string; cards: MapCard[] }[] = [];
      for (const lvl of EQUIPMENT_LEVELS) {
        const cs = list.filter((c) => c.level === lvl).sort(byName);
        if (cs.length > 0) columns.push({ name: lvl, cards: cs });
      }
      const rest = list.filter((c) => c.level === undefined || !EQUIPMENT_LEVELS.includes(c.level)).sort(byName);
      if (rest.length > 0) columns.push({ name: 'classes', cards: rest });
      domains.push({ domain: d, columns });
    } else {
      domains.push({ domain: d, columns: [{ name: d, cards: [...list].sort(byName) }] });
    }
  }

  const ids = new Set(model.profiles.map((p) => p.profileId));
  const nodes = isObj(model.contract?.json['nodes']) ? model.contract.json['nodes'] : undefined;
  const profOf = (label: string): string | undefined => {
    const n = nodes?.[label];
    return isObj(n) ? str(n['profile']) : undefined;
  };
  const links: MapLink[] = [];
  const seen = new Set<string>();
  const edges = model.contract?.json['edges'];
  if (Array.isArray(edges)) {
    for (const e of edges) {
      if (!isObj(e)) continue;
      const fromLabel = str(e['from']);
      const to = e['to'];
      if (fromLabel === undefined || !Array.isArray(to)) continue;
      const f = profOf(fromLabel);
      if (f === undefined || !ids.has(f)) continue;
      for (const t of to) {
        const p = typeof t === 'string' ? profOf(t) : undefined;
        if (p === undefined || !ids.has(p)) continue;
        const type = str(e['type']) ?? '';
        const key = `${f}|${p}|${type}|contract`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ from: f, to: p, type, kind: 'contract' });
      }
    }
  }
  for (const p of model.profiles) {
    const pt = str(p.json['parentType']);
    if (pt === undefined || pt === '') continue;
    const pid = ids.has(pt) ? pt : profOf(pt);
    if (pid === undefined || !ids.has(pid) || pid === p.profileId) continue;
    links.push({ from: p.profileId, to: pid, type: 'parentType', kind: 'parent' });
  }

  const w = model.sites.find((s) => s.name === site);
  return {
    domains,
    links,
    counts: {
      profiles: model.profiles.length,
      properties: model.profiles.reduce((n, p) => n + p.properties.length, 0),
      withoutProperties: model.profiles.filter((p) => p.properties.length === 0).length,
      relationships: links.length,
      entities: w?.instances.length ?? 0,
    },
  };
}
