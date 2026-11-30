// 0.7.2-j J5c (owner 17.11.2026: an order planned on sgm-004, continued on sgm-005 — the plan history stays): every version of one record,
// for the record detail of the app and the MCP's record_history. One implementation.
// Its subjects come from the model: business.{enterprise}.{site}.{entity}.{sourceId}.{eventType}.{id} (UNS convention 4.0.0) with
// {enterprise}.{site} = the site's element id, {entity} = the contract node of the source's profile, "." of the id encoded %2E.
import type { JsonObject, Model, Source } from '@uns-explorer/model-git';
import { alternativesOf, elementIdOf } from '@uns-explorer/model-git';

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** one version of a record subject as the broker keeps it (connector historyOf: same Nats-Msg-Id re-sends folded) */
export interface HistoryEntry { seq: number; receivedAt: number; msgId: string; payload: Uint8Array; repeats: number }
export type HistoryReader = (subject: string) => Promise<HistoryEntry[]>;

export interface RecordVersionView {
  seq: number;
  /** ms since epoch */
  at: number;
  eventType: string;
  /** unchanged re-sends of this version (the daily walk), folded */
  repeats: number;
  /** field → [before, after] against the previous version; the first version: {} */
  changed: Record<string, [unknown, unknown]>;
  data: JsonObject;
}

/** a field of the source that names a machine: an edge (or firstOf alternative) to element_id, its fkColumn's smAttribute */
export interface EquipmentField { field: string; type: string }

export const EVENT_TYPES = ['created', 'updated', 'deleted'] as const;

export function equipmentFields(src: Source): EquipmentField[] {
  const maps = (Array.isArray(src.json['columnMappings']) ? src.json['columnMappings'] : []).filter(isObj);
  const fieldOf = (fk: string) => str(maps.find((m) => m['column'] === fk && typeof m['smAttribute'] === 'string')?.['smAttribute']);
  const toElement = (t: unknown) => t === 'element_id' || (Array.isArray(t) && t.includes('element_id'));
  const out: EquipmentField[] = [];
  for (const e of (Array.isArray(src.json['edges']) ? src.json['edges'] : []).filter(isObj)) {
    const type = str(e['type']);
    if (type === undefined) continue;
    for (const a of alternativesOf(e) ?? [{ fkColumn: str(e['fkColumn']) ?? '', targetIdProp: e['targetIdProp'] }]) {
      const f = fieldOf(a.fkColumn);
      if (f !== undefined && toElement(a.targetIdProp) && !out.some((x) => x.field === f && x.type === type)) out.push({ field: f, type });
    }
  }
  return out;
}

/** the record's subjects, one per event type — or why there are none */
export function recordSubjects(model: Model, site: string, sourceId: string, id: string): { subjects: { eventType: string; subject: string }[]; source: Source; entity: string } | { why: string } {
  const s = model.sites.find((x) => x.name === site);
  const src = s?.sources.find((x) => x.sourceId === sourceId);
  if (!src) return { why: `site ${site} has no source ${sourceId}` };
  const nodes = model.contract?.json['nodes'];
  const profile = str(src.json['profileRef']);
  const entity = isObj(nodes) ? Object.entries(nodes).find(([, n]) => isObj(n) && n['profile'] === profile)?.[0] : undefined;
  if (entity === undefined) return { why: `the profile ${profile ?? '(none)'} of ${sourceId} is no node of the contract` };
  const siteEl = elementIdOf(model, site, site);
  if (siteEl === undefined) return { why: `site ${site} has no element id (its partOf chain breaks)` };
  const enc = id.replace(/\./g, '%2E');
  return { subjects: EVENT_TYPES.map((ev) => ({ eventType: ev, subject: `business.${siteEl}.${entity}.${sourceId}.${ev}.${enc}` })), source: src, entity };
}

/** every version of the record, merged in stream order, with its changes; { why } when the model gives no subject */
export async function recordVersions(model: Model, site: string, sourceId: string, id: string, read: HistoryReader): Promise<{ versions: RecordVersionView[]; source: Source; entity: string } | { why: string }> {
  const r = recordSubjects(model, site, sourceId, id);
  if ('why' in r) return r;
  const got = (await Promise.all(r.subjects.map(async (x) => (await read(x.subject)).map((v) => ({ ...v, eventType: x.eventType }))))).flat();
  got.sort((a, b) => a.seq - b.seq);
  const versions: RecordVersionView[] = [];
  let prev: JsonObject | undefined;
  for (const g of got) {
    let data: JsonObject = {};
    try { const p = JSON.parse(new TextDecoder().decode(g.payload)) as unknown; if (isObj(p) && isObj(p['data'])) data = p['data']; } catch { /* not JSON: no fields */ }
    const changed: Record<string, [unknown, unknown]> = {};
    if (prev !== undefined) for (const f of new Set([...Object.keys(prev), ...Object.keys(data)])) if (JSON.stringify(prev[f]) !== JSON.stringify(data[f])) changed[f] = [prev[f], data[f]];
    versions.push({ seq: g.seq, at: g.receivedAt, eventType: g.eventType, repeats: g.repeats, changed, data });
    prev = data;
  }
  return { versions, source: r.source, entity: r.entity };
}
