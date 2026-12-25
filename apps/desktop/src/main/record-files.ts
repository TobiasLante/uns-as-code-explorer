// 0.2.22 context layer (owner 20.11.2026: „99% nach ISA-95“, „gleiche daten“): the comparison's files from UNSaC's ISA-95 Work Record —
// the raw records of each source the record holds (both lanes, complete for the anchor), the signals view as the signal file (both lanes),
// and the record itself with each entry's path (the model lane). Nothing is joined here.
import { csv } from './compare.ts';
import type { ExportFile } from './compare.ts';

type Entry = { informationObjectType?: string; object?: { class?: string; id?: string; sourceId?: string; subject?: string; at?: string }; path?: unknown[]; recordTimestamp?: string; data?: Record<string, unknown> };
type Sig = { attribute: string; kind?: string; unit?: string | null; numeric?: { count: number; min: number; max: number; avg: number } | null; atFrom?: { value: unknown; at: string } | null; buckets?: { from: string; to: string; count: number; min: number | null; max: number | null; avg: number | null }[]; stretches?: { value: unknown; from: string; to: string }[] };

/** the signal rows of one signals reply (unsac.query.signals), as machine-signals-window.csv has them */
export function signalRows(element: string, w: { from?: string; to?: string; signals?: Sig[] }): unknown[][] {
  const rows: unknown[][] = [];
  for (const s of w.signals ?? []) {
    if (s.kind === 'numeric' && Array.isArray(s.buckets) && s.buckets.length > 0) { for (const b of s.buckets) rows.push([element, s.attribute, s.kind, s.unit ?? '', '', b.from, b.to, b.count, b.min ?? '', b.max ?? '', b.avg ?? '']); continue; }
    if (s.kind === 'numeric' && (s.numeric === null || s.numeric === undefined) && s.atFrom) rows.push([element, s.attribute, s.kind, s.unit ?? '', s.atFrom.value, s.atFrom.at, w.to ?? '', '', '', '', '']);
    if (s.kind === 'numeric' && s.numeric) rows.push([element, s.attribute, s.kind, s.unit ?? '', '', w.from ?? '', w.to ?? '', s.numeric.count, s.numeric.min, s.numeric.max, s.numeric.avg]);
    for (const st of s.stretches ?? []) rows.push([element, s.attribute, s.kind ?? '', s.unit ?? '', st.value, st.from, st.to, '', '', '', '']);
  }
  return rows;
}
export const SIGNAL_HEAD = ['machine', 'attribute', 'kind', 'unit', 'value', 'from', 'to', 'count', 'min', 'max', 'avg'];

export function recordFiles(rec: Record<string, unknown>): { both: ExportFile[]; plant: ExportFile[]; notes: string[]; signalRequests: { element: string; request: Record<string, unknown> }[] } {
  const entries = (Array.isArray(rec['entries']) ? rec['entries'] : []) as Entry[];
  const bySource = new Map<string, Entry[]>();
  for (const e of entries) { const s = e.object?.sourceId; if (s === undefined || e.data === undefined) continue; const g = bySource.get(s) ?? []; g.push(e); bySource.set(s, g); }
  const both: ExportFile[] = [];
  for (const [src, es] of bySource) {
    const head = [...new Set(es.flatMap((e) => Object.keys(e.data ?? {})))];
    both.push({ name: `${src}.csv`, rows: es.length, text: csv(head, es.map((e) => head.map((h) => e.data?.[h] ?? ''))) });
  }
  // own 8D run 23.11.2026: the model lane had sim-v5-qms-ncr.csv with the order's 10 NCRs, searched it for the order number, found none
  // (an NCR names its inspection lot) and wrote "no NCR exists" — each file now says that every row is in the record, of which ISA-95 type,
  // and by which path from the anchor (proven or by value), as the record gives it; nothing is joined here
  const anchor = (rec['anchor'] ?? {}) as { type?: string; id?: string };
  const pathText = (path: unknown[]): string => path.map((s) => {
    const x = (s ?? {}) as { from?: string; to?: string; relationship?: string | null; direction?: string; proven?: boolean };
    const rel = x.relationship ?? 'a field value';
    return `${x.direction === 'in' ? `${x.to} → ${rel} → ${x.from}` : `${x.from} → ${rel} → ${x.to}`} (${x.proven === true ? 'proven' : 'by value, not proven'})`;
  }).join('; ');
  const fileNotes: string[] = [];
  for (const [src, es] of bySource) {
    const ways = new Map<string, number>();
    for (const e of es) { const w = `${e.informationObjectType ?? e.object?.class ?? '?'}${Array.isArray(e.path) && e.path.length > 0 ? ` reached by ${pathText(e.path)}` : ' (the anchor itself)'}`; ways.set(w, (ways.get(w) ?? 0) + 1); }
    fileNotes.push(`${src}.csv: ${es.length} row${es.length === 1 ? '' : 's'}, every one in the work record ${String(rec['workRecordSpecificationID'] ?? '')} of ${anchor.type ?? '?'} ${anchor.id ?? '?'} — ${[...ways].map(([w, n]) => `${n} × ${w}`).join('; ')}`);
  }
  // QA #635: a site's record (the morning's) holds views and no entries by design; "0 rows" without a word was read as "came back empty"
  const viewNames = typeof rec['views'] === 'object' && rec['views'] !== null ? Object.keys(rec['views']) : [];
  const classes = periodOf(rec)?.classes ?? [];
  const about = entries.length === 0 && viewNames.length > 0
    ? `the work record ${String(rec['workRecordSpecificationID'] ?? '')} of ${anchor.type ?? '?'} ${anchor.id ?? '?'} holds no entries by design, it is not empty: its views (${viewNames.join(', ')}) are the questions UNS-as-Code answers for the whole site${classes.length > 0 ? `; the records they are about (${classes.join(', ')}) are in the systems' own files` : ''}`
    : undefined;
  const notes = [...(about !== undefined ? [`work-record.json: ${about}`] : []), ...fileNotes, ...(Array.isArray(rec['notes']) ? rec['notes'] : []).map((n) => `work record: ${String(n)}`)];
  // views carry the READY REQUESTS for UNSaC's other queries (opt-81 21.11.: results would exceed max_payload) — the caller runs them
  const views = (typeof rec['views'] === 'object' && rec['views'] !== null ? rec['views'] : {}) as { signals?: { machines?: { element: string; request?: Record<string, unknown> }[] } };
  const signalRequests = (views.signals?.machines ?? []).filter((m) => m.request !== undefined).map((m) => ({ element: m.element, request: m.request! }));
  // the model lane: the record with each entry's type, object and path — the data stays in the raw files
  // R1 (owner 21.11. „bringe das alles ein“): every field of an entry but its data goes on — the ISA-95 InformationObjectType of the norm
  // list (B2MML 0701) next to the model class, the anchor marking and whatever the record carries; nothing is picked here
  const slim = { ...(about !== undefined ? { about } : {}), ...rec, entries: entries.map((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'data'))) };
  const plant: ExportFile[] = [{ name: 'work-record.json', rows: entries.length, text: JSON.stringify(slim, null, 1) + '\n' }];
  return { both, plant, notes, signalRequests };
}

/** the period a work record asks its views for (the morning record's window sums: since yesterday 00:00 in the site's zone) and the classes
 *  it asks them of — the earliest `from` of the views' requests and their `class`es; undefined when no view names a from */
export function periodOf(rec: Record<string, unknown> | undefined): { from: number; classes: string[] } | undefined {
  const views = rec?.['views'];
  if (typeof views !== 'object' || views === null) return undefined;
  const froms: number[] = [];
  const classes = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v !== 'object' || v === null) return;
    const req = (v as Record<string, unknown>)['request'];
    if (typeof req === 'object' && req !== null) {
      const r = req as Record<string, unknown>;
      const t = typeof r['from'] === 'string' ? Date.parse(r['from']) : NaN;
      if (!Number.isNaN(t)) { froms.push(t); if (typeof r['class'] === 'string') classes.add(r['class']); }
    }
    for (const x of Object.values(v)) walk(x);
  };
  walk(views);
  return froms.length > 0 ? { from: Math.min(...froms), classes: [...classes] } : undefined;
}
