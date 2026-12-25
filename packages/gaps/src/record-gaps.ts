import type { JsonObject } from '@uns-explorer/model-git';
import { alternativesOf } from '@uns-explorer/model-git';
import { linksOf } from '@uns-explorer/relations';
import type { Gap, RecordGapInput } from './types.ts';

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

export function recordGaps(input: RecordGapInput): Gap[] {
  const g = recordGapSteps(input);
  for (let r = g.next(); ; r = g.next()) if (r.done === true) return r.value;
}
/** 0.3.0 (QA compare runs 27.11.2026, profiled: the gaps over ~250 k records held the app's main process 4–6 s while Compare ran): the same
 *  gaps, with the event loop let through every 500 records (each walks its links) */
export async function recordGapsAsync(input: RecordGapInput): Promise<Gap[]> {
  await input.index.settle?.();
  const g = recordGapSteps(input);
  for (let r = g.next(); ; r = g.next()) { if (r.done === true) return r.value; await new Promise<void>((ok) => setImmediate(ok)); }
}
function* recordGapSteps(input: RecordGapInput): Generator<void, Gap[]> {
  const { model, site, index, programs } = input;
  const s = model.sites.find((x) => x.name === site);
  if (!s) return [];
  const gaps: Gap[] = [];

  const partial = input.partial ?? {};
  const contractJson = model.contract?.json;
  const nodes = contractJson && isObj(contractJson['nodes']) ? contractJson['nodes'] : {};
  const targetsOf = (key: string): string[] => {
    // every contract node with that key (not only the first)
    const profiles = Object.values(nodes).filter((n): n is JsonObject => isObj(n) && n['key'] === key).map((n) => n['profile']).filter((p): p is string => typeof p === 'string');
    return s.sources
      .filter((src) => profiles.includes(src.json['profileRef'] as string))
      .map((src) => src.sourceId);
  };

  const groups = new Map<string, { total: number; brokenCount: number; brokenValues: Set<string>; unchecked: number; uncheckedValues: Set<string>; partialIn: string[] }>();
  let n = 0;
  const all = index.all();
  for (const r of all) {
    if (++n % 500 === 0) yield;
    for (const l of linksOf(r, index, model, site, { declaredOut: true })) {
      // 0.2.13: a key is broken only where the model declares it (edge of the source, refStatus.target) — not a relationship carried by
      // a field of that name, not a match by value
      if (l.direction !== 'out' || (l.basis !== 'edge' && l.basis !== 'target' && l.basis !== 'reference') || l.problem !== undefined || l.value === '') continue;
      const k = `${r.sourceId} ${l.relation} ${l.field} → ${l.targetIdProp}`;
      const e = groups.get(k) ?? {
        total: 0,
        brokenCount: 0,
        brokenValues: new Set<string>(),
        unchecked: 0,
        uncheckedValues: new Set<string>(),
        partialIn: l.targetIdProp === 'element_id' ? [] : targetsOf(l.targetIdProp).filter((x) => partial[x] !== undefined),
      };
      e.total++;
      if (!l.found) {
        if (e.partialIn.length > 0) {
          e.unchecked++;
          e.uncheckedValues.add(l.value);
        } else {
          e.brokenCount++;
          e.brokenValues.add(l.value);
        }
      }
      groups.set(k, e);
    }
  }
  const brokenItems = [...groups]
    .filter(([, e]) => e.brokenCount > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, e]) => `${k}: ${e.brokenCount} of ${e.total} find nothing (${[...e.brokenValues].sort().slice(0, 3).join(', ')})`);
  if (brokenItems.length > 0) {
    gaps.push({
      kind: 'broken-keys',
      severity: 'break',
      title: `${brokenItems.length} relations whose key finds nothing`,
      evidence: [`git ${model.tag.name} sources + contract`, `broker records (${all.length})`],
      items: brokenItems,
    });
  }

  const uncheckedItems = [...groups]
    .filter(([, e]) => e.unchecked > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, e]) => `${k}: ${e.unchecked} of ${e.total} not among the records read (${[...e.uncheckedValues].sort().slice(0, 3).join(', ')}) — ${e.partialIn.map((x) => `${x} read ${partial[x]!.read} of ${partial[x]!.total}`).join(', ')}`);
  if (uncheckedItems.length > 0) {
    gaps.push({
      kind: 'unchecked-keys',
      severity: 'note',
      title: `${uncheckedItems.length} relations point into records read only in part`,
      evidence: [`git ${model.tag.name} sources + contract`, 'broker: only the newest records of a big kind were read'],
      items: uncheckedItems,
    });
  }

  const unmapped: string[] = [];
  for (const src of s.sources) {
    const rawMaps = src.json['columnMappings'];
    const rawEdges = src.json['edges'];
    const mappings = (Array.isArray(rawMaps) ? rawMaps : []).filter(isObj);
    const edges = (Array.isArray(rawEdges) ? rawEdges : []).filter(isObj);
    const isMapped = (fk: string) => mappings.some((m) => m['column'] === fk && typeof m['smAttribute'] === 'string');
    for (const e of edges) {
      const type = e['type'];
      if (typeof type !== 'string') continue;
      // 0.2.15 R0215-FIRSTOF (core 6.2.0): every alternative of a firstOf edge is checked as a plain edge's fkColumn
      const alts = alternativesOf(e);
      if (alts !== undefined) {
        alts.forEach((a, i) => {
          if (!isMapped(a.fkColumn)) unmapped.push(`${src.path}: ${type} — fkColumn ${a.fkColumn} has no column mapping (alternative ${i + 1} of firstOf)`);
        });
        continue;
      }
      const fk = e['fkColumn'];
      if (typeof fk !== 'string') continue;
      if (!isMapped(fk)) {
        unmapped.push(`${src.path}: ${type} — fkColumn ${fk} has no column mapping`);
      }
    }
  }
  unmapped.sort();
  if (unmapped.length > 0) {
    gaps.push({
      kind: 'unmapped-edges',
      severity: 'mismatch',
      title: `${unmapped.length} edges whose fkColumn has no column mapping`,
      evidence: [`git ${model.tag.name} sources`],
      items: unmapped,
    });
  }

  const distinct = [...new Set(programs)].sort();
  const recipeArticles = s.files
    .filter((f) => f.path.startsWith(`sites/${site}/recipes/`) && f.json['parked'] !== true)
    .map((f) => (f.json['match'] as JsonObject | undefined)?.['article'])
    .filter((a): a is string => typeof a === 'string');
  const without = distinct.filter((p) => !recipeArticles.includes(p));
  if (without.length > 0) {
    gaps.push({
      kind: 'programs-without-recipe',
      severity: 'note',
      title: `${without.length} of ${distinct.length} programs that ran have no recipe`,
      evidence: [`broker program values (${distinct.length})`, `git sites/${site}/recipes`],
      items: without,
    });
  }

  return gaps;
}
