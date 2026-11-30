import type { Instance } from '@uns-explorer/model-git';
import type { Session, TopicState } from '@uns-explorer/session';
import { valueText } from './topics.ts';
import type { EntityAttribute, EntityDetail } from './entity-types.ts';

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const lastAt = (t: TopicState): number => t.samples.at(-1)?.receivedAt ?? 0;

export function entityDetail(session: Session, id: string): EntityDetail | undefined {
  const cur = session.model();
  if (!cur) return undefined;
  const site = cur.model.sites.find((x) => x.name === cur.site);
  const inst = site?.instances.find((i) => i.id === id);
  if (!site || !inst) return undefined;

  const profileId = str(inst['class']);
  const profile = profileId !== undefined ? cur.model.profiles.find((p) => p.profileId === profileId) : undefined;

  const path: string[] = [];
  const seen = new Set<string>();
  for (let at: Instance | undefined = inst; at; at = site.instances.find((i) => i.id === at!.partOf)) {
    if (seen.has(at.id)) break;
    seen.add(at.id);
    path.unshift(at.id);
  }

  const mine = session.topics().filter((t) => {
    const r = t.resolution;
    return r !== undefined && (r.kind === 'property' || r.kind === 'decision' || r.kind === 'moved' || r.kind === 'kpi') && r.instance.id === id;
  });

  const attributes: EntityAttribute[] = (profile?.properties ?? []).map((p) => {
    const ts = mine.filter((t) => t.resolution?.kind === 'property' && t.resolution.property.name === p.name);
    const a: EntityAttribute = { name: p.name, topics: ts.map((t) => t.topic).sort() };
    const role = str(p['valueType']); if (role !== undefined) a.role = role;
    const unit = str(p['unit']); if (unit !== undefined) a.unit = unit;
    const delivery = str(p['delivery']); if (delivery !== undefined) a.delivery = delivery;
    if (ts.length > 0) {
      const newest = ts.reduce((x, y) => (lastAt(y) > lastAt(x) ? y : x));
      a.at = lastAt(newest);
      if (newest.last?.ok) a.value = valueText(newest.last.value);
    }
    return a;
  });

  const sources = site.sources
    .filter((x) => x.json['instanceRef'] === id)
    .map((x) => {
      const j = x.json;
      const mappings = Array.isArray(j['columnMappings']) ? (j['columnMappings'] as unknown[]).length
        : Array.isArray(j['nodeMappings']) ? (j['nodeMappings'] as unknown[]).length
        : Array.isArray(j['dataItemMappings']) ? (j['dataItemMappings'] as unknown[]).length : 0;
      return { sourceId: x.sourceId, sourceType: str(j['sourceType']) ?? '', mappings };
    })
    .sort((a, b) => (a.sourceId < b.sourceId ? -1 : 1));

  const d: EntityDetail = { id, path, children: site.instances.filter((i) => i.partOf === id).map((i) => i.id).sort(), attributes, sources, records: [] };
  const name = str(inst['name']); if (name !== undefined) d.name = name;
  const level = str(inst['equipmentLevel']); if (level !== undefined) d.level = level;
  if (profileId !== undefined) d.profileId = profileId;
  if (profile !== undefined) d.profileName = str(profile.json['displayName']) ?? profileId;

  if (mine.length > 0) {
    const newest = mine.reduce((x, y) => (lastAt(y) > lastAt(x) ? y : x));
    const lm: EntityDetail['lastMessage'] = { topic: newest.topic, at: lastAt(newest) };
    if (newest.last?.ok) lm.json = JSON.stringify(newest.last.value, null, 2);
    d.lastMessage = lm;
  }

  const code = str(inst['code']);
  const recs = (session.records()?.all() ?? []).flatMap((r) => {
    const field = Object.keys(r.data).find((k) => r.data[k] === id || (code !== undefined && r.data[k] === code));
    return field !== undefined ? [{ key: `${r.sourceId}/${r.id}`, ...(r.label !== undefined ? { label: r.label } : {}), field, at: r.receivedAt }] : [];
  }).sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1)).slice(0, 20);
  d.records = recs;
  return d;
}
