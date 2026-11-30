// UX-P22A: element_id = the codes of the partOf chain, top down, joined by "." (contract.json identity, owner 24.09.; "." naming-standard
// PATH_SEGMENT('.'PATH_SEGMENT)*, owner 30.10.2026 "ich will ."); a missing code, parent or a cycle: none.
// V1 (feat/mcp, core 6.3.0 / UNS convention 4.0.0): the OT subject starts with it, so model-match reads it too — one place for both.
import type { Instance, Model } from './model-types.ts';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

export function elementIdOf(model: Model, site: string, id: string): string | undefined {
  const list = model.sites.find((x) => x.name === site)?.instances ?? [];
  const codes: string[] = [];
  const seen = new Set<string>();
  let cur = list.find((x) => x.id === id);
  while (cur) {
    const c = str(cur['code']);
    if (c === undefined || seen.has(cur.id)) return undefined;
    seen.add(cur.id);
    codes.unshift(c);
    if (cur.partOf === null || cur.partOf === undefined) return codes.join('.');
    const p: string = cur.partOf;
    cur = list.find((x) => x.id === p);
  }
  return undefined;
}

// the instance an element path names — read once per model and site (a hub asks it for every OT subject)
const byPath = new WeakMap<Model, Map<string, Map<string, Instance>>>();
export function instanceAt(model: Model, site: string, elementId: string): Instance | undefined {
  let sites = byPath.get(model);
  if (sites === undefined) { sites = new Map(); byPath.set(model, sites); }
  let m = sites.get(site);
  if (m === undefined) {
    m = new Map();
    for (const i of model.sites.find((x) => x.name === site)?.instances ?? []) {
      const e = elementIdOf(model, site, i.id);
      if (e !== undefined && !m.has(e)) m.set(e, i);
    }
    sites.set(site, m);
  }
  return m.get(elementId);
}
