import type { Json, JsonObject, Model } from '@uns-explorer/model-git';
import type { PatternMatch, SubjectPattern } from './types.ts';
import type { Resolution } from './resolve-types.ts';
import { instanceAt } from '@uns-explorer/model-git';
import { matchesOf } from './patterns.ts';

export function resolveTopic(topic: string, model: Model, site: string, patterns: readonly SubjectPattern[]): Resolution {
  // V1: an {elementId} match counts only when its element path is an instance of the site (else the next pattern, e.g. a previous form)
  let m: PatternMatch | undefined;
  for (const x of matchesOf(topic, patterns, site)) {
    if (x.tokens['elementId'] !== undefined && instanceAt(model, site, x.tokens['elementId']) === undefined) continue;
    m = x; break;
  }
  const r = resolveMatch(topic, model, site, m);
  // UX-G1 (0.2.13): matched by a pattern of the previous subject form — say so, whatever it resolved to
  return m?.pattern.previous !== undefined ? { ...r, previous: m.pattern.previous } : r;
}

function resolveMatch(topic: string, model: Model, site: string, m: PatternMatch | undefined): Resolution {
  if (m === undefined) return { kind: 'unknown', reason: 'matches no subject pattern of the model' };
  const s = model.sites.find((x) => x.name === site);
  if (s === undefined) return { kind: 'unknown', reason: `site ${site} is not in the model` };
  const t = m.tokens;
  
  if (m.pattern.world === 'it') {
    const sourceId = t.sourceId;
    if (sourceId === undefined) return { kind: 'unknown', reason: 'missing sourceId token' };
    const source = s.sources.find((x) => x.sourceId === sourceId);
    if (source === undefined) return { kind: 'unknown', reason: `source ${sourceId} is not in sites/${site}/sources` };
    
    const entity = t.entity;
    const eventType = t.eventType;
    const rawId = t.id;
    if (entity === undefined || eventType === undefined || rawId === undefined) {
      return { kind: 'unknown', reason: 'missing entity, eventType or id token' };
    }

    const ref = source.json.profileRef;
    const profile = typeof ref === 'string' ? model.profiles.find((p) => p.profileId === ref) : undefined;
    let id = rawId;
    try { id = decodeURIComponent(id); } catch { /* keep raw id */ }
    
    return profile === undefined
      ? { kind: 'record', source, entity, eventType, id }
      : { kind: 'record', source, profile, entity, eventType, id };
  }
  
  // V1 (UNS convention 4.0.0): the machine is named by its element path; before, by its id or code
  const machine = t.elementId ?? t.machine;
  if (machine === undefined) return { kind: 'unknown', reason: 'missing machine token' };
  
  const instance = t.elementId !== undefined ? instanceAt(model, site, t.elementId) : s.instances.find((x) => x.id === machine) ?? s.instances.find((x) => x.code === machine);
  if (instance === undefined) return { kind: 'unknown', reason: `machine ${machine} is not an instance of sites/${site}/instances` };
  
  const cls = instance.class;
  const profile = typeof cls === 'string' ? model.profiles.find((p) => p.profileId === cls) : undefined;
  if (profile === undefined) return { kind: 'unknown', reason: `instance ${instance.id} has no profile`, instance };
  
  const attr = t.attr;
  if (attr === undefined) return { kind: 'unknown', reason: 'missing attr token', instance, profile };
  
  const im = /#(\d+)$/.exec(attr);
  const base = im === null ? attr : attr.slice(0, im.index);
  const index = im === null ? undefined : Number(im[1]);
  
  const property = profile.properties.find((p) => p.name === base);
  if (property !== undefined) {
    const d = property.delivery;
    return { kind: 'property', instance, profile, property, ...(index !== undefined ? { index } : {}), deliveryMatches: d === undefined || d === m.pattern.delivery };
  }
  
  if (base.startsWith('deviation_')) {
    const constraint = profile.constraints.find((c) => `deviation_${c.name}` === base);
    if (constraint !== undefined) return { kind: 'decision', instance, profile, constraint };
  }
  
  const moved = profile.json.movedAttributes;
  if (Array.isArray(moved)) {
    const entry = moved.find((e): e is JsonObject => typeof e === 'object' && e !== null && (e as JsonObject).as === base && typeof (e as JsonObject).to === 'string');
    if (entry !== undefined) {
      const to = entry.to;
      const since = typeof entry.since === 'string' ? entry.since : '';
      return { kind: 'moved', instance, profile, attribute: base, to: to as string, since };
    }
  }
  
  if (base.startsWith('kpi_') && base.length > 4) return { kind: 'kpi', instance, profile, name: base.slice(4) };
  
  return { kind: 'unknown', reason: `${base} is no property, rule or moved attribute of ${profile.profileId}`, instance, profile };
}
