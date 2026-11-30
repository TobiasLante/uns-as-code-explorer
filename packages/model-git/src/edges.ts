// 0.2.15 R0215-FIRSTOF (core 6.2.0, grammar 4.13.0): a source edge names its key plainly (fkColumn → targetIdProp) or as firstOf —
// alternatives in priority order; per record the first whose column is non-empty draws the ONE edge, none ⇒ no edge. The one place
// where every package that reads source edges (relations, ontology, gaps, views, the desktop) learns whether an edge is a firstOf.

/** one alternative of a firstOf edge: the column that may carry the key, and the key property it names */
export interface EdgeAlternative { fkColumn: string; targetIdProp: string }

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the alternatives of a firstOf edge, in priority order: firstOf is an array of ≥ 2 objects, each with a string fkColumn and a string
 *  targetIdProp. undefined for every other edge — a plain one, or a firstOf of another form (read as before: not an edge) */
export function alternativesOf(edge: Record<string, unknown>): EdgeAlternative[] | undefined {
  const list: unknown = edge['firstOf'];
  if (!Array.isArray(list) || list.length < 2) return undefined;
  const out: EdgeAlternative[] = [];
  for (const a of list as unknown[]) {
    if (!isObj(a) || typeof a['fkColumn'] !== 'string' || typeof a['targetIdProp'] !== 'string') return undefined;
    out.push({ fkColumn: a['fkColumn'], targetIdProp: a['targetIdProp'] });
  }
  return out;
}
