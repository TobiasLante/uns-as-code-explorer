// Join matrix (11.11.2026, Follow check): which field of which business source holds the KEY values of another source's records —
// measured on the broker's real records, independent of what the model declares. Prints the field pairs with their hit rate.
//   PROBE_KEY=<access key> node --import tsx smoke/join-matrix.ts
// Before/after check of the sim change S5 (11.11.2026, opt-c5; owner go: sales_order_no, reading the customer orders page by page,
// QMS fields per target kind, RMA traceability) — PROBE_COMPLETE=1 measures exactly, so a run before and one after compare (the plain
// matrix reads what the scan sampled: two runs gave 3231 and 1580 customer orders, and a whole read stops at the history limit):
//   - CENSUS: every id of every IT source of the site on the broker (headers only, the last message per subject — no payloads), so
//     "does the referenced record exist" is answered against all of them (the customer orders alone are ~160 000 subjects)
//   - the records whose fields are followed are read whole (PROBE_FULL, default production orders, workorders, QMS inspection lots,
//     material lots, BDE confirmations; PROBE_LIMIT the history limit for that, default 100 000)
//   - then the session stops: no live message changes the records while they are counted
//   PROBE_FORM=now    only records in the current subject form (the previous form ended 10.11. ~23:50 with the hub switch)
//   PROBE_SINCE=<ISO> only records received since then (after the change: what the changed sim sent)
//   PROBE_OUT=<file>  the numbers as JSON
// Parts: ORDERS (every reference field of the production orders and workorders, against every id on the broker), QMS (per lot_type:
// the reference fields the same way, and what the Explorer's Follow links from the lots), RMA (from every RMA lot: the chain the data
// carries — depth 3, both directions, over the records read whole, a hop over an article left out: master data is no traceability —
// and what the Explorer's Follow shows in the app, depth 2).
import { WebSocket as WsShim } from 'ws';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeliverPolicy, jwtAuthenticator } from 'nats';
import type { NatsConnection } from 'nats';
import { connect as wsConnect } from 'nats.ws';
import { createNatsConnector } from '@uns-explorer/connector-nats';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import { openRepo, loadModel, parseModelSource, fetchRemote } from '@uns-explorer/model-git';
import type { BusinessRecord } from '@uns-explorer/records';
import { linksOf } from '@uns-explorer/relations';
import { followRecord } from '@uns-explorer/views';
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const URL = 'wss://nats-demo.uns-as-code.com';
const KEY = process.env['PROBE_KEY'] ?? '';
const COMPLETE = process.env['PROBE_COMPLETE'] === '1';
const FORM = process.env['PROBE_FORM'] ?? 'all';
const SINCE = process.env['PROBE_SINCE'] ? Date.parse(process.env['PROBE_SINCE']) : 0;
const FULL = (process.env['PROBE_FULL'] ?? 'erp-production-orders,erp-workorders,sim-v5-qms-inspections,erp-material-lots,erp-bde-confirmations').split(',');
const src = parseModelSource('https://github.com/TobiasLante/osf-schemas/tree/next');
if (src.kind !== 'url') throw new Error('url expected');
const r = await fetchRemote(src, join(mkdtempSync(join(tmpdir(), 'jm-')), 'm'));
const repo = openRepo(r.dir); const head = (await repo.branch('next'))!; const model = await loadModel(repo, head);
console.log(`MODEL next @${head.commit.slice(0, 7)} (${head.date}) · form ${FORM} · since ${SINCE ? new Date(SINCE).toISOString() : '-'} · complete ${COMPLETE}`);
const conn = createNatsConnector(COMPLETE ? { historyLimit: Number(process.env['PROBE_LIMIT'] ?? 100000) } : {});
const s = createSession({ connector: conn, decoders: [jsonDecoder], separator: '.' });
await s.start({ url: URL, accessKey: KEY } as never);
s.setModel(model, 'werk1');
// the current IT form: business.{enterprise}.{site}.{entity}.{sourceId}.{eventType}.{id}
const filterOf = (sourceId: string) => `business.*.werk1.*.${sourceId}.*.*`;
const worlds = model.convention?.json['worlds'] as Record<string, { categories?: unknown[] }> | undefined;
const itSources = (model.sites.find((x) => x.name === 'werk1')?.sources ?? [])
  .filter((so) => (worlds?.['it']?.categories ?? []).includes(model.profiles.find((p) => p.profileId === so.json['profileRef'])?.json['category']))
  .map((so) => so.sourceId);
const read: Record<string, { read: number; subjects: number }> = {};
const census = new Map<string, Set<string>>();
if (!COMPLETE) await wait(Number(process.env['PROBE_WAIT'] ?? 90000));
else {
  for (let i = 0; i < Number(process.env['PROBE_WAIT'] ?? 300000) / 1000 && conn.info().scan?.state !== 'done'; i++) await wait(1000);
  console.log('SCAN', JSON.stringify(conn.info().scan));
  for (const id of FULL) {
    const got = await conn.readFilter?.(filterOf(id));
    if (got) read[id] = got;
    console.log(`READ ${id}: ${got?.read ?? '?'} of ${got?.subjects ?? '?'} subjects${got && got.read < got.subjects ? ' — PARTIAL' : ''}`);
  }
  // CENSUS on a connection of its own: per source the last message of every subject, headers only; each reader removes itself
  const nc = await (wsConnect({ servers: URL, authenticator: jwtAuthenticator(KEY.trim()), timeout: 5000, name: 'uns-explorer probe census' } as never) as unknown as Promise<NatsConnection>);
  const jsm = await nc.jetstreamManager(); const js = nc.jetstream();
  const streams: string[] = [];
  for await (const si of jsm.streams.list()) if (!si.config.name.startsWith('$') && (si.config.subjects ?? []).some((f) => f === '>' || f.startsWith('business.') || f.startsWith('business>'))) streams.push(si.config.name);
  for (const id of itSources) {
    const t0 = Date.now(); const ids = new Set<string>();
    for (const st of streams) {
      const c = await js.consumers.get(st, { filterSubjects: filterOf(id), deliver_policy: DeliverPolicy.LastPerSubject, headers_only: true });
      for (;;) {
        let got = 0, pending = -1;
        for await (const m of await c.fetch({ max_messages: 2000, expires: 5000 })) {
          got++; pending = m.info.pending;
          const tok = m.subject.slice(m.subject.lastIndexOf('.') + 1);
          try { ids.add(decodeURIComponent(tok)); } catch { ids.add(tok); }
        }
        if (got === 0 || pending === 0) break;
      }
      await c.delete().catch(() => false);
    }
    census.set(id, ids);
    console.log(`CENSUS ${id}: ${ids.size} ids (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  await nc.close();
  // as the app does after its scan: an IT source the scan's sample did not reach is read whole (else Follow misses e.g. the articles)
  console.log('COMPLETED', JSON.stringify(await s.completeSources()));
  await s.stop();
}
// subject forms: convention 2.0 (model next) vs the old 1.x form — count, newest message per form and world
{
  const forms = new Map<string, { n: number; newest: number; ex: string }>();
  for (const t of s.topics()) {
    const k = t.topic.split('.');
    const form = k[0] === 'business' ? (k.length === 7 ? 'IT 2.0 (7 tokens)' : k.length === 6 ? 'IT 1.x (6 tokens)' : `IT ${k.length} tokens`)
      : k[0] === 'factory' ? (k.length === 6 && (k[4] === 'telemetry' || k[4] === 'event') ? 'OT 2.0 (entity before machine)' : k.length === 5 && (k[3] === 'telemetry' || k[3] === 'event') ? 'OT 1.x (machine.kind.attr)' : `OT ${k.length} tokens`) : k[0]!;
    const f = forms.get(form) ?? { n: 0, newest: 0, ex: t.topic };
    f.n++; const stored = t.meta?.['Uns-Stored-At']; const at = stored ? Date.parse(stored) || Number(stored) : (t.samples.at(-1)?.receivedAt ?? 0); if (at > f.newest) { f.newest = at; f.ex = t.topic; }
    forms.set(form, f);
  }
  for (const [k, v] of forms) console.log(`FORM ${k}: ${v.n} topics, newest ${v.newest ? new Date(v.newest).toISOString() : '?'} e.g. ${v.ex} · resolved: ${s.topic(v.ex)?.resolution?.kind}`);
}
{
  const m2 = new Set<string>(), m1 = new Set<string>(), it2 = new Set<string>(), it1 = new Set<string>();
  for (const t of s.topics()) { const k = t.topic.split('.');
    if (k[0] === 'factory' && k.length === 6) m2.add(k[3]!); else if (k[0] === 'factory' && k.length === 5) m1.add(k[2]!);
    else if (k[0] === 'business' && k.length === 7) it2.add(k[4]!); else if (k[0] === 'business' && k.length === 6) it1.add(k[2]!); }
  console.log('MACHINES 2.0', m2.size, [...m2].sort().join(' '));
  console.log('MACHINES 1.x', m1.size, [...m1].sort().join(' '));
  console.log('SOURCES 2.0', it2.size, [...it2].sort().join(' '));
  console.log('SOURCES 1.x only', [...it1].filter((x) => !it2.has(x)).sort().join(' '));
}
const inForm = (topic: string) => { const k = topic.split('.'); return FORM !== 'now' || k[0] !== 'business' || k.length === 7; };
const formRecs = (s.records()?.all() ?? []).filter((x) => inForm(x.topic));
const recs = formRecs.filter((x) => x.receivedAt >= SINCE);
const bySrc = new Map<string, BusinessRecord[]>();
for (const x of recs) { if (!bySrc.has(x.sourceId)) bySrc.set(x.sourceId, []); bySrc.get(x.sourceId)!.push(x); }
console.log('records per source:', JSON.stringify(Object.fromEntries([...bySrc].map(([k, v]) => [k, v.length]))));
console.log('keys per source:', JSON.stringify(Object.fromEntries([...bySrc].map(([k, v]) => [k, v[0]?.key]))));
const iso = (n: number) => new Date(n).toISOString().slice(0, 16) + 'Z';
const range: Record<string, string> = {};
for (const [k, v] of bySrc) { let lo = Infinity, hi = 0; for (const x of v) { lo = Math.min(lo, x.receivedAt); hi = Math.max(hi, x.receivedAt); } range[k] = `${iso(lo)} … ${iso(hi)}`; console.log(`RANGE ${k}: ${range[k]}`); }
if (!COMPLETE) {
  // every source's key values
  const keyVals = new Map<string, Set<string>>();
  for (const [k, v] of bySrc) keyVals.set(k, new Set(v.map((x) => String(x.keyValue))));
  for (const [a, ra] of bySrc) {
    const fields = new Set(ra.flatMap((x) => Object.keys(x.data)));
    for (const f of fields) {
      for (const [b, kv] of keyVals) {
        if (a === b) continue;
        let have = 0, hit = 0;
        for (const x of ra) { const v = x.data[f]; if (v === null || v === undefined || v === '') continue; have++; if (kv.has(String(v))) hit++; }
        if (hit > 0) console.log(`${a}.${f} → ${b}.${bySrc.get(b)![0]!.key}: ${hit}/${have} values hit`);
      }
    }
  }
  process.exit(0);
}
// the census answers "exists" only where a record's id in the subject is its key: said per source when not
for (const [k, v] of bySrc) {
  const other = v.filter((x) => x.id !== x.keyValue);
  if (other.length > 0) console.log(`KEY≠ID ${k}: ${other.length} of ${v.length} (e.g. id ${other[0]!.id} · ${other[0]!.key} ${other[0]!.keyValue})`);
}
const REF = /_(ref|no|id)$/;
const article = (field: string, sourceId = '') => /article/i.test(field) || /articles/.test(sourceId);
const scalar = (v: unknown): string | undefined => (v === null || v === undefined || v === '' || typeof v === 'object' ? undefined : String(v));
type Hits = { filled: number; of: number; self: number; on: Record<string, number>; e?: string };
function refsOf(xs: BusinessRecord[]): Record<string, Hits> {
  const out: Record<string, Hits> = {};
  const ownKey = xs[0]?.key;
  for (const f of [...new Set(xs.flatMap((x) => Object.keys(x.data)))].filter((f) => REF.test(f) && f !== ownKey).sort()) {
    const vals: string[] = []; let self = 0;
    for (const x of xs) { const v = scalar(x.data[f]); if (v === undefined) continue; vals.push(v); if (v === x.keyValue) self++; }
    const on: Record<string, number> = {};
    for (const [t, ids] of census) { const n = vals.filter((v) => ids.has(v)).length; if (n > 0) on[t] = n; }
    out[f] = { filled: vals.length, of: xs.length, self, on, ...(vals.length > 0 && Object.keys(on).length === 0 ? { e: vals[0]! } : {}) };
  }
  return out;
}
const show = (h: Record<string, Hits>, pad = '    ') => {
  for (const [f, x] of Object.entries(h)) console.log(`${pad}${f}: ${x.filled}/${x.of} filled${x.self ? ` (${x.self} its own key)` : ''} → ${Object.entries(x.on).map(([t, n]) => `${t} ${n}`).join(', ') || 'nothing on the broker'}${x.e !== undefined ? ` (e.g. ${x.e})` : ''}`);
};
console.log(`\nCENSUS ${[...census].map(([k, v]) => `${k} ${v.size}`).join(' · ')}`);
// ORDERS
const refs: Record<string, Record<string, Hits>> = {};
console.log('\nORDERS (each value against every id on the broker)');
for (const id of ['erp-production-orders', 'erp-workorders']) {
  console.log(`  ${id}: ${bySrc.get(id)?.length ?? 0} records`);
  show(refs[id] = refsOf(bySrc.get(id) ?? []));
}
for (const id of FULL.filter((x) => !['erp-production-orders', 'erp-workorders', 'sim-v5-qms-inspections'].includes(x))) {
  console.log(`  (context) ${id}: ${bySrc.get(id)?.length ?? 0} records`);
  show(refs[id] = refsOf(bySrc.get(id) ?? []));
}
// QMS: the inspection lots per lot_type
const QMS = 'sim-v5-qms-inspections';
// PO JOINS (opt-c5 12.11.2026: F30 — UNS reads the production orders completely since 11.11. 22:29 UTC; the source reads the living
// 7-day window, so a reference to an older, closed order may stay missing): per referencing field of the records read whole, the
// values that hit a production order id, and the misses by the order date in the id (≤ 7 days before now / older / no date);
// with PROBE_SPLIT=<ISO> the records received before and from that time apart
const SPLIT = process.env['PROBE_SPLIT'] ? Date.parse(process.env['PROBE_SPLIT']) : undefined;
const poIds = census.get('erp-production-orders') ?? new Set<string>();
const windowStart = Date.now() - 7 * 86400000;
const ORDER_FIELDS = ['sales_order_ref', 'production_order_ref', 'workorder_ref', 'production_order_no', 'order_ref'];
type PoJoin = { values: number; hit: number; missRecent: number; missOld: number; missUndated: number };
const poJoins: Record<string, Record<string, PoJoin>> = {};
const poBlock = (label: string, xs: BusinessRecord[]) => {
  const out: Record<string, PoJoin> = {};
  for (const x of xs) {
    if (!FULL.includes(x.sourceId)) continue;
    for (const f of ORDER_FIELDS) {
      if (f === x.key) continue;   // a production order's own number
      const v = scalar(x.data[f]);
      if (v === undefined) continue;
      const e = out[`${x.sourceId === QMS ? `${QMS} ${String(x.data['lot_type'])}` : x.sourceId}.${f}`] ??= { values: 0, hit: 0, missRecent: 0, missOld: 0, missUndated: 0 };
      e.values++;
      if (poIds.has(v)) { e.hit++; continue; }
      const d = /(\d{4}-\d{2}-\d{2})/.exec(v);
      if (!d) e.missUndated++; else if (Date.parse(`${d[1]}T00:00:00Z`) >= windowStart) e.missRecent++; else e.missOld++;
    }
  }
  console.log(`  ${label}: production orders among them ${xs.filter((x) => x.sourceId === 'erp-production-orders').length}`);
  for (const [k, e] of Object.entries(out).sort()) console.log(`    ${k}: ${e.hit}/${e.values} hit a PO · misses: order ≤ 7 days old ${e.missRecent} · older ${e.missOld} · no date ${e.missUndated}`);
  poJoins[label] = out;
};
console.log(`\nPO JOINS (production order ids on the broker ${poIds.size}; 7-day window from ${iso(windowStart)})`);
if (SPLIT !== undefined) {
  poBlock(`records received before ${iso(SPLIT)}`, recs.filter((x) => x.receivedAt < SPLIT));
  poBlock(`records received from ${iso(SPLIT)}`, recs.filter((x) => x.receivedAt >= SPLIT));
} else poBlock('all records', recs);
const lots = bySrc.get(QMS) ?? [];
const byType = new Map<string, BusinessRecord[]>();
for (const x of lots) { const t = String(x.data['lot_type'] ?? '(none)'); if (!byType.has(t)) byType.set(t, []); byType.get(t)!.push(x); }
const cur = s.model()!;
const index = s.records()!;
const qms: Record<string, { lots: number; refs: Record<string, Hits>; follow: Record<string, { found: number; all: number; to: Record<string, number> }> }> = {};
console.log(`\nQMS ${QMS}: ${lots.length} lots · lot_type ${[...byType].map(([t, v]) => `${t} ${v.length}`).join(' · ')}`);
for (const [t, xs] of [...byType].sort()) {
  const e: (typeof qms)[string] = { lots: xs.length, refs: refsOf(xs), follow: {} };
  console.log(`  lot_type ${t}: ${xs.length}`);
  show(e.refs);
  const agg = new Map<string, { found: number; all: number; to: Map<string, number> }>();
  for (const x of xs) {
    for (const l of linksOf(x, index, cur.model, cur.site)) {
      if (l.direction !== 'out') continue;
      const k = `${l.field} [${l.basis}]`;
      const a = agg.get(k) ?? { found: 0, all: 0, to: new Map<string, number>() };
      a.all++; if (l.found) a.found++;
      for (const n of new Set([...l.records.map((y) => y.sourceId), ...(l.instances.length ? ['machine (instance)'] : [])])) a.to.set(n, (a.to.get(n) ?? 0) + 1);
      agg.set(k, a);
    }
  }
  console.log(`    Explorer Follow (records loaded in this run): ${[...agg].sort().map(([k, a]) => `${k} ${a.found}/${a.all}${a.to.size ? ' → ' + [...a.to].map(([n, c]) => `${n} ${c}`).join(', ') : ''}`).join(' · ')}`);
  for (const [k, a] of agg) e.follow[k] = { found: a.found, all: a.all, to: Object.fromEntries(a.to) };
  qms[t] = e;
}
// RMA: from every RMA lot (and every record of a source that names returns)
// a source named for returns counts as a whole word of its id (erp-bde-confi-rma-tions is none: the first run took every BDE record)
const rma = recs.filter((x) => (x.sourceId === QMS && /RMA/i.test(String(x.data['lot_type'] ?? ''))) || /(^|[-_.])(rma|returns?)([-_.]|$)/i.test(x.sourceId));
const keyIdx = new Map<string, BusinessRecord[]>();
const refIdx = new Map<string, { rec: BusinessRecord; field: string }[]>();
for (const x of recs) {
  if (!FULL.includes(x.sourceId)) continue;
  if (!keyIdx.has(x.keyValue)) keyIdx.set(x.keyValue, []); keyIdx.get(x.keyValue)!.push(x);
  for (const [f, v] of Object.entries(x.data)) {
    const sv = scalar(v);
    if (sv === undefined || !REF.test(f) || f === x.key || article(f)) continue;
    if (!refIdx.has(sv)) refIdx.set(sv, []); refIdx.get(sv)!.push({ rec: x, field: f });
  }
}
const chain = new Map<string, number>(), paths = new Map<string, number>(), app = new Map<string, number>();
console.error(`RMA ${rma.length} lots — index ${keyIdx.size} keys, ${refIdx.size} reference values (${new Date().toISOString()})`);
let capped = 0;
for (const [i, x] of rma.entries()) {
  const t0 = Date.now();
  const seen = new Map<string, string>([[`${x.sourceId}/${x.id}`, '']]);
  const reached = new Set<string>(), lotPaths = new Set<string>();
  const reach = (what: string, path: string) => { reached.add(what); lotPaths.add(path); };
  let level: BusinessRecord[] = [x];
  for (let d = 0; d < 3 && level.length > 0; d++) {
    const next: BusinessRecord[] = [];
    for (const y of level) {
      const here = seen.get(`${y.sourceId}/${y.id}`)!;
      const step = (hop: string) => `${here}${here ? ' / ' : ''}${hop}`;
      for (const [f, v] of Object.entries(y.data)) {
        const sv = scalar(v);
        if (sv === undefined || !REF.test(f) || f === y.key || article(f)) continue;
        if (/machine|equipment/i.test(f)) {
          const inst = linksOf(y, index, cur.model, cur.site).some((l) => l.field === f && l.instances.length > 0);
          reach(`machine ${inst ? 'in the plant tree' : 'named, not in the plant tree'} (${d === 0 ? 'on the lot itself' : 'in the chain'})`, step(`${f}→machine`));
        }
        for (const [t, ids] of census) if (!FULL.includes(t) && ids.has(sv)) reach(`${t} (exists on the broker)`, step(`${f}→${t}`));
        for (const z of keyIdx.get(sv) ?? []) {
          const k = `${z.sourceId}/${z.id}`;
          if (seen.has(k)) continue;
          seen.set(k, step(`${f}→${z.sourceId}`)); reach(z.sourceId, seen.get(k)!); next.push(z);
        }
      }
      for (const { rec: z, field } of refIdx.get(y.keyValue) ?? []) {
        const k = `${z.sourceId}/${z.id}`;
        if (seen.has(k)) continue;
        seen.set(k, step(`←${z.sourceId}.${field}`)); reach(z.sourceId, seen.get(k)!); next.push(z);
      }
    }
    if (seen.size > 3000) { capped++; break; }
    level = next;
  }
  for (const g of reached) chain.set(g, (chain.get(g) ?? 0) + 1);
  for (const p of lotPaths) paths.set(p, (paths.get(p) ?? 0) + 1);
  const t1 = Date.now();
  // the app: Follow as the Explorer shows it (depth 2; after a step out it does not turn back in to the target's other records)
  const steps = followRecord(s, x.sourceId, x.id, 2) ?? [];
  console.error(`RMA ${i + 1}/${rma.length} ${x.id}: chain ${seen.size} records ${t1 - t0} ms · Follow ${steps.length} steps ${Date.now() - t1} ms`);
  const byKey = new Map(steps.map((st) => [st.key, st]));
  const got = new Set<string>();
  for (const st of steps) {
    let c = st, viaArticle = false;
    while (c.via) { if (article(c.via.field, c.sourceId)) viaArticle = true; c = byKey.get(c.via.from)!; }
    if (viaArticle) continue;
    if (st.depth > 0) got.add(st.sourceId);
    if (st.links.some((l) => l.found && !article(l.field) && l.targets.some((t) => t.startsWith('instance:')))) got.add(st.depth === 0 ? 'machine (on the lot itself)' : 'machine (in the chain)');
  }
  for (const g of got) app.set(g, (app.get(g) ?? 0) + 1);
}
console.log(`\nRMA ${rma.length} lots (${[...new Set(rma.map((x) => `${x.sourceId}${x.sourceId === QMS ? ' ' + String(x.data['lot_type']) : ''}`))].join(', ') || 'none'})`);
show(refsOf(rma), '  fields ');
// S5 stage (a): since the change RMA lots carry their order — when the first came with one says when the change reached the broker
{
  const span = (xs: BusinessRecord[]) => (xs.length === 0 ? '-' : `${iso(Math.min(...xs.map((x) => x.receivedAt)))} … ${iso(Math.max(...xs.map((x) => x.receivedAt)))}`);
  // over every RMA lot in the form, not only those since PROBE_SINCE: the switch shows as the time between the two groups
  const all = formRecs.filter((x) => x.sourceId === QMS && /RMA/i.test(String(x.data['lot_type'] ?? '')));
  const withOrder = all.filter((x) => scalar(x.data['order_ref']) !== undefined), without = all.filter((x) => scalar(x.data['order_ref']) === undefined);
  console.log(`  all RMA lots ${all.length}: order_ref filled ${withOrder.length} (${span(withOrder)}) · empty ${without.length} (${span(without)})`);
}
console.log(`  the data (depth 3, both directions, no article hop) reaches: ${[...chain].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}/${rma.length}`).join(' · ') || 'nothing'}${capped ? ` (${capped} lots stopped at 3000 records)` : ''}`);
for (const [p, c] of [...paths].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`    ${c}/${rma.length}  ${p}`);
console.log(`  Explorer Follow in the app (depth 2, no article hop) reaches: ${[...app].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}/${rma.length}`).join(' · ') || 'nothing'}`);
if (process.env['PROBE_OUT']) {
  writeFileSync(process.env['PROBE_OUT'], JSON.stringify({
    at: new Date().toISOString(), model: { ref: 'next', commit: head.commit, date: head.date }, form: FORM, since: SINCE ? new Date(SINCE).toISOString() : undefined, read,
    census: Object.fromEntries([...census].map(([k, v]) => [k, v.size])), records: Object.fromEntries([...bySrc].map(([k, v]) => [k, v.length])), range, refs, qms, poJoins,
    rma: { lots: rma.length, fields: refsOf(rma), chain: Object.fromEntries(chain), capped, paths: Object.fromEntries([...paths].sort((a, b) => b[1] - a[1]).slice(0, 50)), app: Object.fromEntries(app) },
  }, null, 1));
}
process.exit(0);
