import { copyFile, mkdtemp, open, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// 0.2.19 (18.11.2026, owner: "einmal die skills ohne unsac laufen lassen und einmal mit" · "bereite alles plug&play … vor"): the compare
// card of the MCP / Claude tab. With the plant context off, Anthropic's Claude for Manufacturing skills work on what a plant has today —
// the systems' raw exports; with it on, unsac-context adds the model and the joins. Both come from what the app has loaded: the records
// and topics of the session, the model's machine-identity mapping and the site. Nothing here names a key, a machine or a site.
import type { Session } from '@uns-explorer/session';
import type { JsonObject, Model, ModelFile, Site } from '@uns-explorer/model-git';
import { alternativesOf, instanceAt } from '@uns-explorer/model-git';
import { isItSource } from '@uns-explorer/gaps';
import { decideJoinField, drainAsync, joinFields } from '@uns-explorer/views';
import type { CompareQuestion } from './api.ts';
import { loadAll, type PeriodRecord } from './period-store.ts';

/** an export file: its text, or (a large one, never held in memory) the path of a file it was written to on disk */
export interface ExportFile { name: string; rows: number; text: string; path?: string }
/** an export file's content to its place (a file on disk is copied, never read into memory), written off the main thread: the exports are
 *  tens of MB and a synchronous copy blocked the main process for seconds */
export async function writeExport(f: ExportFile, to: string): Promise<void> { if (f.path !== undefined) await copyFile(f.path, to); else await writeFile(to, f.text); }
/** large exports are written to disk line by line from this many rows */
export const EXPORT_ON_DISK_ROWS = 20000;

/** a record's own data fields */
type RecordData = Record<string, unknown>;

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** one CSV cell: text as it is; quoted (quotes doubled) when it holds a comma, a quote or a line break */
export function csvCell(v: unknown): string {
  const s = v === undefined || v === null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csv = (head: string[], rows: unknown[][]): string => [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
/** a file name from a source id: its own characters where a file name may hold them */
const fileOf = (id: string): string => `${id.replace(/[^\w.-]/g, '_')}.csv`;

// ~200 k rows read back from disk took 6 s in one go — the event loop is let through every
// BREATHE_ROWS rows, so the app stays responsive while the exports are written
const BREATHE_ROWS = 2000;
// owner 01.12.2026 (stability criterion K4, answer "2"): a breakdown is diagnosed from the 48 hours before the stop — without a window
// UNSaC walked the machine's whole history (rockwell-01 on the demo installation: 2,202 records in 120 s, the hub late) and the record
// never came whole. B2MML has no field for a window length, so the one who asks sets it (from / to of unsac.query.record)
const BREAKDOWN_WINDOW_MS = 48 * 3600_000;

/** the work record request of a question: its use case (spec), the anchor, and the question's window where it has one */
export function recordRequest(spec: { spec: string; anchorType: string }, anchorId: string, question: Pick<CompareQuestion, 'window'> | undefined): { spec: string; anchor: { type: string; id: string }; from?: string; to?: string } {
  const w = question?.window;
  return { spec: spec.spec, anchor: { type: spec.anchorType, id: anchorId }, ...(w !== undefined ? { from: w.from, to: w.to } : {}) };
}
const breathe = () => new Promise<void>((r) => setImmediate(r));
/** The records in the order of their ids, as a pass that yields between pieces of work (drain, drainAsync). A source's records arrive in no
 *  order of their ids, and one sort of a quarter of a million of them held the window for up to a second on a slow computer: so they are
 *  sorted in pieces of BREATHE_ROWS, and the sorted pieces merged two by two. Records of the same id keep their order. */
export function* sortByIdSteps<R extends { id: string }>(recs: readonly R[]): Generator<void, R[]> {
  let from: R[] = [];
  for (let i = 0; i < recs.length; i += BREATHE_ROWS) {
    for (const r of recs.slice(i, i + BREATHE_ROWS).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) from.push(r);
    yield;
  }
  for (let size = BREATHE_ROWS; size < from.length; size *= 2) {
    const to: R[] = [];
    for (let left = 0; left < from.length; left += 2 * size) {
      const mid = Math.min(left + size, from.length), end = Math.min(left + 2 * size, from.length);
      for (let a = left, b = mid; a < mid || b < end;) {
        to.push(b >= end || (a < mid && from[a]!.id <= from[b]!.id) ? from[a++]! : from[b++]!);
        if (to.length % BREATHE_ROWS === 0) yield;
      }
    }
    from = to;
  }
  return from;
}
/** csv() for a large file: the event loop is let through every BREATHE_ROWS rows, so the app does not stall while Compare prepares */
export async function csvAsync(head: string[], rows: Iterable<unknown[]>): Promise<string> {
  const lines = [head.map(csvCell).join(',')];
  for (const r of rows) { lines.push(r.map(csvCell).join(',')); if (lines.length % BREATHE_ROWS === 0) await breathe(); }
  return lines.join('\r\n') + '\r\n';
}
/** one record of the session's record index, as `session.records().all()` gives it */
export type SessionRecord = ReturnType<NonNullable<ReturnType<Session['records']>>['all']>[number];
type ExtraRecord = { sourceId: string; id: string; data?: unknown; load?: () => string | Promise<string>; read?: PeriodRecord['read']; receivedAt: number };

/** the session's records with the period records of `extra` merged in: per source and id the newer version wins. The event loop is let through while it runs. */
async function mergeExtra<R extends { sourceId: string; id: string; receivedAt: number }>(recs: R[], extra: Iterable<ExtraRecord>): Promise<R[]> {
  const by = new Map<string, R>();
  let n = 0;
  for (const r of recs) { by.set(`${r.sourceId}\u0000${r.id}`, r); if (++n % BREATHE_ROWS === 0) await breathe(); }
  for (const x of extra) {
    const k = `${x.sourceId}\u0000${x.id}`, had = by.get(k);
    if (had === undefined || had.receivedAt <= x.receivedAt) {
      // the newer version replaces the older one; its data come either inline or as text read from disk (load), never both.
      // A period record new to the session (the most) is taken as it comes, without a copy.
      if (had === undefined) by.set(k, x as unknown as R);
      else {
        const rest = { ...(had as Record<string, unknown>) }; delete rest['data'];
        by.set(k, { ...rest, sourceId: x.sourceId, id: x.id, ...(x.load !== undefined ? { load: x.load.bind(x), ...(x.read !== undefined ? { read: x.read.bind(x) } : {}) } : { data: x.data }), receivedAt: x.receivedAt } as unknown as R);
      }
    }
    if (++n % BREATHE_ROWS === 0) await breathe();
  }
  return [...by.values()];
}

/** a record whose data are read back as text (a period record), not held in the session */
const isStored = (r: object): r is Parameters<typeof loadAll>[0][number] => 'load' in r && r.load !== undefined;

/** the export files that lie on disk, removed with their folder */
async function dropFiles(files: readonly ExportFile[]): Promise<void> {
  for (const f of files) if (f.path !== undefined) await rm(dirname(f.path), { recursive: true, force: true });
}

/** the data of a source's records, a piece of BREATHE_ROWS at a time: what lies on disk is read together, beside the app, and the event loop is
 *  let through between two pieces */
async function* inPieces<R>(mine: readonly R[], recordData: (piece: readonly R[]) => Promise<RecordData[]>): AsyncGenerator<RecordData[]> {
  for (let i = 0; i < mine.length; i += BREATHE_ROWS) { yield await recordData(mine.slice(i, i + BREATHE_ROWS)); await breathe(); }
}

/** the lines of one source, written to an open file in batches */
async function writeLines<R>(to: FileHandle, mine: R[], head: string[], rowOf: (d: Record<string, unknown>) => unknown[], recordData: (piece: readonly R[]) => Promise<RecordData[]>): Promise<void> {
  let buf: string[] = [head.map(csvCell).join(',')];
  // written off the main thread: a busy disk held a synchronous write, and with it the window, for over a second
  const flush = async (): Promise<void> => { const text = buf.join('\r\n') + '\r\n'; buf = []; await to.appendFile(text); };
  for await (const piece of inPieces(mine, recordData)) { for (const d of piece) buf.push(rowOf(d).map(csvCell).join(',')); await flush(); }
  if (buf.length > 0) await flush();
}

/** one source's raw export file, line by line (one record's object at a time); a large source goes straight to a file on disk in batches of lines */
async function plainExport<R>(sourceId: string, mine: R[], head: string[], rowOf: (d: Record<string, unknown>) => unknown[], recordData: (piece: readonly R[]) => Promise<RecordData[]>): Promise<ExportFile> {
  if (mine.length >= EXPORT_ON_DISK_ROWS) {
    const file: ExportFile = { name: fileOf(sourceId), rows: mine.length, text: '', path: join(await mkdtemp(join(tmpdir(), 'ux-export-')), fileOf(sourceId)) };
    let to: FileHandle | undefined, whole = false;
    // a full disk, or a file that cannot be opened: no open file, no half copy, no empty folder — closed first, Windows removes no open file
    try { to = await open(file.path!, 'w'); await writeLines(to, mine, head, rowOf, recordData); whole = true; } finally { await to?.close(); if (!whole) await dropFiles([file]); }
    return file;
  }
  const lines = [head.map(csvCell).join(',')];
  for await (const piece of inPieces(mine, recordData)) for (const d of piece) lines.push(rowOf(d).map(csvCell).join(','));
  return { name: fileOf(sourceId), rows: mine.length, text: lines.join('\r\n') + '\r\n' };
}

/** the raw exports: per IT source of the site that holds records, "<sourceId>.csv" — the record's own data fields (the broker's names, the
 *  values as the system sent them), one row per record (its newest state); and machine-signals.csv — the machine topics with their last
 *  value. Never a joined or resolved column. This is Compare's left side; a source with many rows is written to a file on disk row by row
 *  instead of being held as text. `extra` holds period records read without keeping them in the session; they are merged in, the newer wins.
 *  `snapshot`: the session's records taken once by the caller, so that the other Compare lane reads the same state; without it the
 *  session's records as they are now. */
export async function systemExports(session: Session, model: Model, siteName: string, link?: Linker, extra?: Iterable<{ sourceId: string; id: string; data?: unknown; load?: () => string | Promise<string>; receivedAt: number }>, snapshot?: readonly SessionRecord[]): Promise<ExportFile[]> {
  const out: ExportFile[] = [];
  try { await collectExports(out, session, model, siteName, link, extra, snapshot); } catch (e) {
    await dropFiles(out);   // the caller gets no list: nobody else removes them
    throw e;
  }
  return out;
}

/** the export files of systemExports, added to `out` as they are written */
async function collectExports(out: ExportFile[], session: Session, model: Model, siteName: string, link?: Linker, extra?: Iterable<{ sourceId: string; id: string; data?: unknown; load?: () => string | Promise<string>; receivedAt: number }>, snapshot?: readonly SessionRecord[]): Promise<void> {
  const site = model.sites.find((x) => x.name === siteName);
  if (site === undefined) return;
  // 0.2.23-rc1: `extra` = records a comparison read for its period without keeping them in the session — merged in, the newer version wins
  // an extra record may come as its JSON text — parsed only while its source's file is written,
  // and never all sources' records as objects at once
  type Rec = ReturnType<NonNullable<ReturnType<Session['records']>>['all']>[number];
  // the records as the caller took them once for both Compare lanes (else the session as it is now): read twice from the live session,
  // a record that changed in between gave the two lanes two different figures
  let recs: (Rec | (Omit<Rec, 'data'> & { data?: unknown; load?: () => string | Promise<string> }))[] = snapshot !== undefined ? [...snapshot] : session.records()?.all() ?? [];
  if (extra !== undefined) recs = await mergeExtra(recs, extra);
  // the data of a piece of records: kept inline, or read back from the period file on disk only now, while their source's file is written
  const recordData = async (piece: readonly (typeof recs)[number][]): Promise<RecordData[]> => {
    const stored: Parameters<typeof loadAll>[0][number][] = [];
    for (const r of piece) if (isStored(r)) stored.push(r);
    const texts = await loadAll(stored);
    let t = 0;
    return piece.map((r) => (isStored(r) ? JSON.parse(texts[t++]!) as RecordData : r.data as RecordData));
  };
  const linked: LinkedSource[] = [];
  // the records of each source, grouped once (README run 19.11.: per-source filtering over ~200 k records stalled the main process)
  const bySource = new Map<string, typeof recs>();
  let g = 0;
  for (const r of recs) { const l = bySource.get(r.sourceId); if (l === undefined) bySource.set(r.sourceId, [r]); else l.push(r); if (++g % BREATHE_ROWS === 0) await breathe(); }
  recs = [];
  for (const src of site.sources.filter((x) => isItSource(model, x))) {
    const mine = await drainAsync(sortByIdSteps(bySource.get(src.sourceId) ?? []));
    if (mine.length === 0) continue;
    const keys = new Set<string>();
    for await (const piece of inPieces(mine, recordData)) for (const d of piece) for (const k of Object.keys(d)) keys.add(k);
    const head = [...keys].sort();
    const rowOf = (d: Record<string, unknown>) => head.map((k) => (Object.hasOwn(d, k) ? d[k] : undefined));
    // 0.2.20 A3 (the bridge): a source with an equipment field per the model gets element_id and element_how next to its raw columns
    const fields = link !== undefined ? joinFields(model, siteName, src.sourceId) : [];
    if (link === undefined || fields.length === 0) {
      out.push(await plainExport(src.sourceId, mine, head, rowOf, recordData));
      continue;
    }
    const datas: RecordData[] = [];
    for await (const piece of inPieces(mine, recordData)) datas.push(...piece);
    const raw = datas.map(rowOf);
    const hows = new Set<ElementHow>();
    // placed right after the source's first equipment field among the raw columns (none among them: in front); raw columns unchanged
    const at = Math.max(0, ...fields.map((f) => head.indexOf(f.field)).filter((i) => i >= 0).slice(0, 1).map((i) => i + 1));
    const put = <T>(xs: T[], a: T, b: T): T[] => [...xs.slice(0, at), a, b, ...xs.slice(at)];
    const rows = mine.map((r, i) => { const e = elementOfRecord(model, siteName, fields, { ...r, data: datas[i]! } as Rec, link.resolve); hows.add(e.how); return put<unknown>(raw[i]!, e.elementId, e.how); });
    linked.push({ src, fields, hows });
    out.push({ name: fileOf(src.sourceId), rows: mine.length, text: csv(put(head, 'element_id', 'element_how'), rows) });
  }
  if (link !== undefined) out.push(...linkFiles(model, site, linked, link.ref));
  // the machine signals as the machines send them: topic, the signal (the payload's attr, else the topic's last level), the last value.
  // 0.3.0 (QA journey on rc1, ~285 k topics: up to 3 s stalls while Compare prepared): the topics read in steps with the event loop let
  // through; session.topics() is sorted by topic already, so no sort of them here
  await session.settleTopics?.();
  const ts = session.topics();
  const rows: unknown[][] = [];
  let ti = 0;
  let sorted = true;
  for (const t of ts) {
    if (++ti % BREATHE_ROWS === 0) await breathe();
    const k = t.resolution?.kind;
    if (!(k === 'property' || k === 'moved' || (k === 'unknown' && t.resolution !== undefined && 'instance' in t.resolution && t.resolution.instance !== undefined))) continue;
    const v = t.last?.ok ? t.last.value : undefined;
    const p = isObj(v) ? v : undefined;
    const signal = typeof p?.['attr'] === 'string' ? p['attr'] : t.topic.split(/[./]/).at(-1) ?? '';
    const value = p !== undefined && Object.hasOwn(p, 'value') ? p['value'] : v;
    const at = t.samples.at(-1)?.receivedAt;
    if (rows.length > 0 && (rows.at(-1)![0] as string) > t.topic) sorted = false;
    rows.push([t.topic, signal, value, at !== undefined ? new Date(at).toISOString() : '']);
  }
  if (!sorted) rows.sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : (a[0] as string) > (b[0] as string) ? 1 : 0));
  out.push({ name: 'machine-signals.csv', rows: rows.length, text: await csvAsync(['topic', 'signal', 'last_value', 'received'], rows) });
}

/** 0.2.20 A3: how element_id of a record was found — the envelope's element_id (element), the source's edge to equipment through the
 *  model's name table (edge), a Link field resolved by name (resolved), or not at all (unresolved: element_id empty) — as the MCP does */
export type ElementHow = 'element' | 'edge' | 'resolved' | 'unresolved';
/** the linked exports: a name → its element_id the way the MCP's resolve_name resolves it; the model's branch and commit */
export interface Linker { resolve: (name: string) => string | undefined; ref: { branch: string; commit: string } }
interface LinkedSource { src: Site['sources'][number]; fields: ReturnType<typeof joinFields>; hows: Set<ElementHow> }
type Rec = ReturnType<NonNullable<ReturnType<Session['records']>>['all']>[number];

/** a record's element as joined_records / follow (F1) find it: the envelope element_id first (an element of the site), else the field that
 *  decides (an edge field with a value, else a Link field with one) resolved by name; nothing found: unresolved */
/** 0.2.21 (the bridge to Claude for Manufacturing): a record's machine as the model's element_id, '' when it does not resolve */
export function elementOf(model: Model, siteName: string, fields: ReturnType<typeof joinFields>, r: Rec, resolve: Linker['resolve']): string {
  return elementOfRecord(model, siteName, fields, r, resolve).elementId;
}
function elementOfRecord(model: Model, siteName: string, fields: ReturnType<typeof joinFields>, r: Rec, resolve: Linker['resolve']): { elementId: string; how: ElementHow } {
  if (r.elementId !== undefined) return instanceAt(model, siteName, r.elementId) !== undefined ? { elementId: r.elementId, how: 'element' } : { elementId: '', how: 'unresolved' };
  const d = decideJoinField(fields, r.data);
  const elementId = d !== undefined ? resolve(d.v) : undefined;
  return d === undefined || elementId === undefined ? { elementId: '', how: 'unresolved' } : { elementId, how: d.f.kind === 'edge' ? 'edge' : 'resolved' };
}

/** _provenance.csv (one row per added column of each linked source: source, column, relation, basis, model file, model commit) and
 *  _README.txt — both from the model: the source's edges to element_id, its Link fields, the name table (machine-identity mapping) */
function linkFiles(model: Model, site: Site, linked: LinkedSource[], ref: Linker['ref']): ExportFile[] {
  const nodes = model.contract?.json['nodes'];
  const edges = (Array.isArray(model.contract?.json['edges']) ? model.contract.json['edges'] : []).filter(isObj);
  const labelOf = (profile: unknown) => (isObj(nodes) ? Object.entries(nodes).find(([, n]) => isObj(n) && n['profile'] === profile)?.[0] : undefined);
  const identity = identityFile(site);
  const rows: unknown[][] = [];
  for (const { src, fields, hows } of linked) {
    const profile = src.json['profileRef'];
    const label = labelOf(profile) ?? (typeof profile === 'string' ? profile : src.sourceId);
    const profileFile = model.profiles.find((p) => p.profileId === profile)?.path;
    const relations: string[] = [];
    const bases: string[] = [];
    const files: string[] = [];
    const add = (xs: string[], x: string | undefined) => { if (x !== undefined && x !== '' && !xs.includes(x)) xs.push(x); };
    add(relations, `${label}.element_id (envelope)`); add(bases, 'element'); add(files, src.path);
    for (const f of fields) {
      if (f.kind === 'edge') {
        const e = edges.find((x) => x['type'] === f.edge && x['from'] === label) ?? edges.find((x) => x['type'] === f.edge);
        const to = Array.isArray(e?.['to']) ? e['to'].filter((t): t is string => typeof t === 'string').join('|') : '';
        add(relations, `${label} ${f.edge ?? '(edge)'}${to !== '' ? ` ${to}` : ''} (field ${f.field} → element_id)`); add(bases, 'edge'); add(files, src.path);
      } else {
        add(relations, `${label}.${f.field} → element_id (Link, no edge: resolved by name)`); add(bases, 'resolved'); add(files, profileFile);
      }
    }
    if (identity !== undefined) { add(relations, 'name → element_id (machine-identity)'); add(files, identity.path); }
    rows.push([src.sourceId, 'element_id', relations.join('; '), bases.join('|'), files.join('; '), ref.commit]);
    rows.push([src.sourceId, 'element_how', `how element_id was found (${[...hows].sort().join('|')} in this file)`, 'element|edge|resolved|unresolved', src.path, ref.commit]);
  }
  const readme = [
    'Linked system exports (UNS-as-Code Explorer)',
    '',
    `Model: branch ${ref.branch}, commit ${ref.commit}, site ${site.name}.`,
    '',
    'The raw columns of every file are kept exactly as the systems sent them: raw names and values, nothing renamed or changed.',
    'Files of a source with an equipment field per the model carry two more columns:',
    '  element_id   the plant element (ISA-95 equipment) the record names, as the model resolves it; empty when it does not resolve',
    '  element_how  how it was found:',
    '                 element     the record\'s own envelope element_id',
    '                 edge        the source\'s ISA-95 edge to equipment (the field named in _provenance.csv), its value resolved through the',
    `                             model's name table${identity !== undefined ? ` (${identity.path})` : ''}`,
    '                 resolved    a Link field without an edge in the model, resolved by name — not a model relation',
    '                 unresolved  the name is not in the model: element_id stays empty (unknown, never guessed)',
    'They stand right after the source\'s equipment field (the raw machine name they resolve).',
    '',
    'Join records of different systems on element_id, not on the raw machine names: the systems name the same machine differently.',
    '_provenance.csv lists per added column the source, the ISA-95 relation, the basis, the model file and the model commit.',
    'Files without these columns (machine-signals.csv and sources without an equipment field) are the raw exports unchanged.',
    '',
  ].join('\r\n');
  return [
    { name: '_provenance.csv', rows: rows.length, text: csv(['source', 'column', 'relation', 'basis', 'model_file', 'model_commit'], rows) },
    { name: '_README.txt', rows: 0, text: readme },
  ];
}

const identityFile = (site: Site): ModelFile | undefined => site.files.find((f) => f.json['mapId'] === 'machine-identity' && Array.isArray(f.json['machines']));

/** 0.2.19 (18.11.2026, live check on the demo broker: the scan held no ProductionOrder and no MaterialLot): the fields that name a record
 *  of the contract node `label` — per source of the site, the record field (smAttribute of the edge's fkColumn) of every source edge whose
 *  targetIdProp is that node's key (a firstOf edge: each alternative); and the sources that deliver that node's profile */
export function referencesTo(model: Model, site: Site, label: string): { fields: Map<string, string[]>; targets: string[] } {
  const nodes = model.contract?.json['nodes'];
  const node = isObj(nodes) ? nodes[label] : undefined;
  const key = isObj(node) && typeof node['key'] === 'string' ? node['key'] : undefined;
  const profile = isObj(node) && typeof node['profile'] === 'string' ? node['profile'] : undefined;
  const fields = new Map<string, string[]>();
  if (key === undefined) return { fields, targets: [] };
  const targets = site.sources.filter((x) => profile !== undefined && x.json['profileRef'] === profile).map((x) => x.sourceId);
  for (const src of site.sources) {
    if (targets.includes(src.sourceId)) continue;
    const cm = Array.isArray(src.json['columnMappings']) ? src.json['columnMappings'].filter(isObj) : [];
    const fieldOf = (column: string) => cm.find((m) => m['column'] === column && typeof m['smAttribute'] === 'string')?.['smAttribute'] as string | undefined;
    const own: string[] = [];
    for (const e of Array.isArray(src.json['edges']) ? src.json['edges'].filter(isObj) : []) {
      const alts = alternativesOf(e) ?? (typeof e['fkColumn'] === 'string' && typeof e['targetIdProp'] === 'string' ? [{ fkColumn: e['fkColumn'], targetIdProp: e['targetIdProp'] }] : []);
      for (const a of alts) { const f = a.targetIdProp === key ? fieldOf(a.fkColumn) : undefined; if (f !== undefined && !own.includes(f)) own.push(f); }
    }
    if (own.length > 0) fields.set(src.sourceId, own);
  }
  return { fields, targets };
}

/** the questions for the comparison, from what is loaded: the order the session's records name most (none held: the order the newest
 *  record names through a model edge to ProductionOrder), a lot of that order (none held: the lot the newest record names through an edge
 *  to MaterialLot), a machine as the ERP names it (an unambiguous alias of the model's machine-identity mapping whose machine sends in this
 *  session, the one the records carry most; the order preferred: one named together with a sending machine), the
 *  site. A key found only by reference is first asked from the broker (session.loadRecords), so Claude finds its record. A part the
 *  session or the model lacks leaves its question out. */
export async function compareQuestions(session: Session | undefined, model: Model, siteName: string): Promise<CompareQuestion[]> {
  const site = model.sites.find((x) => x.name === siteName);
  if (site === undefined) return [];
  // the page asks for the questions right after the scan, when the records are not in order yet
  await session?.records()?.settle?.();
  const recs = session?.records()?.all() ?? [];
  // 0.3.0 (QA compare runs 27.11.2026, profiled: these questions — asked by the page once a minute and at every Run both — held the main
  // process 3–7 s over ~250 k records and ~270 k topics, again and again while Compare answered): every pass over the records and the
  // topics lets the event loop through every BREATHE_ROWS rows
  const eachOf = async <T>(xs: Iterable<T>, f: (x: T) => void) => { let n = 0; for (const x of xs) { f(x); if (++n % BREATHE_ROWS === 0) await breathe(); } };
  const keep = async (p: (r: (typeof recs)[number]) => boolean) => { const out: (typeof recs)[number][] = []; await eachOf(recs, (r) => { if (p(r)) out.push(r); }); return out; };
  // the topics are not in order yet either: sorted in one piece on their first read, ~300 k of them held the window for over a second
  await session?.settleTopics?.();
  const topics = session?.topics() ?? [];
  // 0.2.20-rc4 (owner 18.11.2026: no examples with a machine that sends nothing): the machines whose subjects arrive in this session —
  // the live observation (a topic resolved to a site instance, in the subject form of now), never a list
  const sending = new Set<string>();
  await eachOf(topics, (t) => {
    const r = t.resolution;
    if (r === undefined || r.previous !== undefined || !('instance' in r) || r.instance === undefined) return;
    sending.add(r.instance.id);
    if (typeof r.instance.code === 'string') sending.add(r.instance.code);
  });
  // how often each text value is named by a record (a value "<key>.<n>" also counts for <key>: a job order of an order)
  const named = new Map<string, number>();
  const inc = (v: string) => named.set(v, (named.get(v) ?? 0) + 1);
  await eachOf(recs, (r) => { for (const v of Object.values(r.data)) {
    if (typeof v !== 'string' || v === '') continue;
    inc(v);
    const i = v.lastIndexOf('.');
    if (i > 0) inc(v.slice(0, i));
  } });
  const pick = <T>(xs: T[], score: (x: T) => number, at: (x: T) => number): T | undefined =>
    xs.reduce<T | undefined>((best, x) => (best === undefined || score(x) > score(best) || (score(x) === score(best) && at(x) > at(best)) ? x : best), undefined);
  type Rec = (typeof recs)[number];
  // a key named by reference: the newest record (preferred: one that passes `prefer`) with a non-empty field of an edge to the node
  const byReference = async (label: string, prefer: (r: Rec) => boolean): Promise<{ key: string; targets: string[] } | undefined> => {
    const refs = referencesTo(model, site, label);
    const valueOf = (r: Rec) => (refs.fields.get(r.sourceId) ?? []).map((f) => r.data[f]).find((v): v is string => typeof v === 'string' && v !== '');
    const r = pick(await keep((x) => valueOf(x) !== undefined), (x) => (prefer(x) ? 1 : 0), (x) => x.receivedAt);
    return r === undefined ? undefined : { key: valueOf(r)!, targets: refs.targets };
  };
  const identity = identityFile(site);
  // the names a record may give a sending machine: its bus id and its unambiguous ERP aliases
  const idMachines = (Array.isArray(identity?.json['machines']) ? identity.json['machines'] : []).filter(isObj);
  const aliasCount = new Map<string, number>();
  for (const m of idMachines) for (const a of Array.isArray(m['erpMachineRefAliases']) ? m['erpMachineRefAliases'] : []) if (typeof a === 'string') aliasCount.set(a, (aliasCount.get(a) ?? 0) + 1);
  const sendingNames = new Set<string>([...sending]);
  for (const m of idMachines) if (typeof m['busMachineId'] === 'string' && sending.has(m['busMachineId']))
    for (const a of Array.isArray(m['erpMachineRefAliases']) ? m['erpMachineRefAliases'] : []) if (typeof a === 'string' && aliasCount.get(a) === 1) sendingNames.add(a);
  // the orders named together with a sending machine in one record (a value "<key>.<n>" counts for <key>)
  const live = new Set<string>();
  await eachOf(recs, (r) => {
    const vs = Object.values(r.data).filter((v): v is string => typeof v === 'string' && v !== '');
    if (!vs.some((v) => sendingNames.has(v))) return;
    for (const v of vs) { live.add(v); const i = v.lastIndexOf('.'); if (i > 0) live.add(v.slice(0, i)); }
  });
  // 0.2.21 (owner 19.11.2026: „Einen Auftrag nehmen, der gelaufen ist und ein REJECT hat … Ohne Fehler gibt es kein 8D.“): an order that
  // RAN — a record of a class with an ACTUAL_* edge in the contract (a confirmation) names it — and that an inspection decision REJECT
  // (else REWORK) names, directly or through a record it names (its confirmation); those come first
  const cEdges = (Array.isArray(model.contract?.json['edges']) ? model.contract.json['edges'] : []).filter(isObj);
  const actualLabels = new Set(cEdges.filter((e) => typeof e['type'] === 'string' && /^ACTUAL_/.test(e['type'] as string)).map((e) => String(e['from'])));
  const valuesOf = (r: Rec) => Object.values(r.data).filter((v): v is string => typeof v === 'string' && v !== '').flatMap((v) => { const i = v.lastIndexOf('.'); return i > 0 ? [v, v.slice(0, i)] : [v]; });
  const ran = new Set<string>();
  await eachOf(recs, (r) => { if (r.label !== undefined && actualLabels.has(r.label)) for (const v of valuesOf(r)) ran.add(v); });
  const byKey = new Map<string, Rec>();
  await eachOf(recs, (r) => { byKey.set(r.keyValue, r); });
  const rejectScore = new Map<string, number>();
  await eachOf(recs, (r) => {
    const d = Object.values(r.data).find((v): v is string => typeof v === 'string' && /^(REJECT|REJECTED|REWORK)$/i.test(v));
    if (d === undefined) return;
    const w = /^REWORK$/i.test(d) ? 1 : 2;
    const vs = new Set(valuesOf(r));
    for (const v of [...vs]) { const via = byKey.get(v); if (via !== undefined && via !== r) for (const x of valuesOf(via)) vs.add(x); }
    for (const v of vs) rejectScore.set(v, (rejectScore.get(v) ?? 0) + w);
  });
  // 0.2.22 (owner 20.11.2026: „stelle bitte nur fragen zu maschinen die eine edge haben. in den 6 fragen das bitte berücksichtigen.“): an
  // order counts only when a record of an ACTUAL_* class names it together with a machine that sends in this session; a record (a lot, an
  // inspection lot) only when it, or a record it names, ties it to such an order or machine
  const ranOnSending = new Set<string>();
  await eachOf(recs, (r) => { if (r.label !== undefined && actualLabels.has(r.label)) { const vs = valuesOf(r); if (vs.some((v) => sendingNames.has(v))) for (const v of vs) ranOnSending.add(v); } });
  // a lot or an inspection lot: its own machine — its fields or the record they name (a job order's machine) — must send
  const onSendingMachine = (r: Rec) => { const vs = new Set(valuesOf(r)); for (const v of [...vs]) { const via = byKey.get(v); if (via !== undefined && via !== r) for (const x of valuesOf(via)) vs.add(x); } return [...vs].some((v) => sendingNames.has(v)); };
  const tiedToSending = (r: Rec) => { const vs = new Set(valuesOf(r)); for (const v of [...vs]) { const via = byKey.get(v); if (via !== undefined && via !== r) for (const x of valuesOf(via)) vs.add(x); } return [...vs].some((v) => sendingNames.has(v) || ranOnSending.has(v)); };
  const toLoad: { sourceId: string; id: string }[] = [];
  const held = pick(await keep((r) => r.label === 'ProductionOrder' && ranOnSending.has(r.keyValue)), (r) => (ran.has(r.keyValue) && (rejectScore.get(r.keyValue) ?? 0) > 0 ? 1e15 + (rejectScore.get(r.keyValue) ?? 0) * 1e9 : 0) + (live.has(r.keyValue) ? 1e9 : 0) + (named.get(r.keyValue) ?? 0), (r) => r.receivedAt);
  const orderRef = held === undefined ? await byReference('ProductionOrder', (r) => Object.values(r.data).some((v) => typeof v === 'string' && sendingNames.has(v))) : undefined;
  const order = held?.keyValue ?? (orderRef !== undefined && ranOnSending.has(orderRef.key) ? orderRef.key : undefined);
  if (orderRef !== undefined) toLoad.push(...orderRef.targets.map((sourceId) => ({ sourceId, id: orderRef.key })));
  const ofOrder = (r: Rec) => order !== undefined && Object.values(r.data).some((v) => typeof v === 'string' && (v === order || v.startsWith(order + '.')));
  // owner 21.11.2026 (the agreed lot-trace test: „eine frische Fertigteil-Charge mit eigenem Prüflos“): a lot an inspection lot names comes
  // first — a sprue or regrind lot of the same run has no inspection of its own, so the trace would end there
  const inspected = new Set<string>();
  await eachOf(recs, (r) => { if (r.label === 'InspectionLot') for (const v of valuesOf(r)) inspected.add(v); });
  const heldLot = pick(await keep((r) => r.label === 'MaterialLot' && onSendingMachine(r)), (r) => (inspected.has(r.keyValue) ? 2 : 0) + (ofOrder(r) ? 1 : 0), (r) => r.receivedAt);
  const lotRef = heldLot === undefined ? await byReference('MaterialLot', (r) => ofOrder(r) && onSendingMachine(r)) : undefined;
  const lot = heldLot?.keyValue ?? lotRef?.key;
  if (lotRef !== undefined) toLoad.push(...lotRef.targets.map((sourceId) => ({ sourceId, id: lotRef.key })));
  // 0.2.21 (owner 19.11.2026: "die fragen zu den 6 anthropic skills"): an inspection lot with a REJECT or REWORK decision — of the order when
  // there is one, else the newest — for the NCR question
  const rejected = (r: Rec) => Object.values(r.data).some((v) => typeof v === 'string' && /^(REJECT|REJECTED|REWORK)$/i.test(v));
  const ncrLot = pick(await keep((r) => r.label === 'InspectionLot' && rejected(r) && onSendingMachine(r)), (r) => (ofOrder(r) ? 1 : 0), (r) => r.receivedAt);
  if (toLoad.length > 0) await session?.loadRecords(toLoad).catch(() => 0);
  // the machine-identity aliases; one the mapping gives to more than one machine is no example (it would name the wrong machine), nor one
  // whose machine does not send in this session
  const allAliases = (Array.isArray(identity?.json['machines']) ? identity.json['machines'] : []).filter(isObj).flatMap((m) =>
    (Array.isArray(m['erpMachineRefAliases']) ? m['erpMachineRefAliases'] : []).filter((a): a is string => typeof a === 'string' && a !== '' && a !== m['busMachineId'])
      .map((alias) => ({ alias, machine: typeof m['busMachineId'] === 'string' ? m['busMachineId'] : '' })));
  const aliases = allAliases.filter((a) => sending.has(a.machine) && allAliases.filter((b) => b.alias === a.alias).length === 1);
  const machine = aliases.reduce<(typeof aliases)[number] | undefined>((best, a) => (best === undefined || (named.get(a.alias) ?? 0) > (named.get(best.alias) ?? 0) ? a : best), undefined);
  // 0.2.21 (live run 19.11.2026: "cnc-01 has stopped" while it ran): a machine is called stopped only when its run status says so — the
  // profile property whose code list holds RUNNING (SMProfile-Machine Act_Status_Machine), its newest value not RUNNING; a cycle phase
  // (Act_Status_Phase HOLD = holding pressure) is no run status
  const stoppedAt = new Map<string, { value: string; at: number }>();
  await eachOf(topics, (t) => {
    const r = t.resolution;
    if (r === undefined || r.previous !== undefined || (r.kind !== 'property' && r.kind !== 'moved')) return;
    // an attribute lifted into a parent profile resolves as moved (core 6.0.0: Act_Status_Machine → SMProfile-Machine): its property there
    const prop = r.kind === 'property' ? r.property : model.profiles.find((p) => p.profileId === r.to)?.properties.find((x) => x.name === r.attribute);
    const codes = prop?.['enum'];
    if (!Array.isArray(codes) || !codes.includes('RUNNING')) return;
    const v = t.last?.ok === true ? t.last.value : undefined;
    const value = typeof v === 'string' ? v : isObj(v) && typeof v['value'] === 'string' ? v['value'] : undefined;
    const at = t.samples.at(-1)?.receivedAt ?? 0;
    if (value === undefined || !codes.includes(value)) return;
    const prev = stoppedAt.get(r.instance.id);
    if (prev === undefined || at >= prev.at) stoppedAt.set(r.instance.id, { value, at });
  });
  const stopped = [...stoppedAt].filter(([, s]) => s.value !== 'RUNNING').sort((a, b) => b[1].at - a[1].at)[0];
  const stoppedInst = stopped === undefined ? undefined : site.instances.find((i) => i.id === stopped[0]);
  const down = stopped === undefined ? undefined : (() => {
    const ids = [stopped[0], ...(typeof stoppedInst?.code === 'string' ? [stoppedInst.code] : [])];
    const a = aliases.find((x) => ids.includes(x.machine));
    return a ?? { alias: typeof stoppedInst?.code === 'string' ? stoppedInst.code : stopped[0], machine: typeof stoppedInst?.code === 'string' ? stoppedInst.code : stopped[0] };
  })();
  const asked = down ?? machine;
  const nothing = 'nothing invented: what the data does not hold is named as unknown';
  const q: CompareQuestion[] = [];
  if (order !== undefined) q.push({
    // the question asks for everything the evaluation scores of an order (factCheck): its machines, lots, inspection lots and their decisions,
    // NCRs, the good and scrap parts of its confirmations — so no answer is marked down for what it was not asked
    id: '8d', skill: 'root-cause-capa', anchor: { tool: 'orderContext', args: { order } },
    de: `Erstelle einen 8D-Bericht (D2–D4) für den Auftrag ${order}: Auf welchen Maschinen lief er tatsächlich, welche Chargen, Prüflose (mit ihren Entscheiden) und Abweichungsberichte (NCR) gehören dazu, und wie viele Gut- und Ausschussteile wurden dafür insgesamt zurückgemeldet?`,
    en: `Write an 8D report (D2–D4) for order ${order}: which machines did it actually run on, which lots, inspection lots (with their decisions) and nonconformance reports (NCRs) belong to it, and how many good and scrap parts do its confirmations add up to?`,
    check: ['the actual machines from the confirmations, not only the machine in the order header', 'ERP machine names shown as the plant\'s machines, with the mapping file',
      'inspection lots matched by value only are marked as such (no model relation)', nothing],
  });
  if (ncrLot !== undefined) {
    const decision = Object.values(ncrLot.data).find((v): v is string => typeof v === 'string' && /^(REJECT|REJECTED|REWORK)$/i.test(v))!.toUpperCase();
    q.push({
      id: 'ncr', skill: 'ncr-writeup', anchor: { tool: 'follow', args: { id: ncrLot.keyValue, sourceId: ncrLot.sourceId } },
      de: `Schreibe einen Abweichungsbericht (NCR) für das Prüflos ${ncrLot.keyValue}: Entscheid ${decision} — welche Charge, welcher Auftrag, welche Maschine, gegen welche Anforderung?`,
      en: `Write a nonconformance report (NCR) for inspection lot ${ncrLot.keyValue}: decision ${decision} — which lot, order and machine, against which requirement?`,
      check: ['the inspection lot\'s own record with its decision, the source file named', 'lot, order and machine joined along the model\'s relations — or marked as matched by value only',
        'the requirement (test specification) named where the model holds it, else unknown', nothing],
    });
  }
  if (lot !== undefined) q.push({
    id: 'lot', skill: 'inspection-to-capa', anchor: { tool: 'follow', args: { id: lot } },
    de: `Verfolge die Charge ${lot} rückwärts: aus welchem Auftrag, Arbeitsgang und von welcher Maschine stammt sie, welche Prüflose gehören dazu?`,
    en: `Trace lot ${lot} backwards: which order, job order and machine does it come from, which inspection lots belong to it?`,
    check: ['the chain lot → job order → order along the model\'s relations, each with its file', 'lots marked planned (job order) or actual (confirmation)',
      'inspection lots matched by value only', nothing],
  });
  // the window ends at the stop (the time of the status that says the machine is not running); a machine that runs is checked up to now
  const windowEnd = down !== undefined ? stopped![1].at : Date.now();
  const window = { from: new Date(windowEnd - BREAKDOWN_WINDOW_MS).toISOString(), to: new Date(windowEnd).toISOString() };
  if (asked !== undefined) q.push({
    id: 'breakdown', skill: 'breakdown-diagnosis', anchor: { tool: 'joinedRecords', args: { element: asked.alias } }, window,
    de: down !== undefined ? `Die Maschine ${asked.alias} steht (Status ${stopped![1].value}). Diagnose aus den 48 Stunden vor dem Stillstand (${window.from} bis ${window.to}): letzte Signale, laufender Auftrag (mit Auftragsnummer), Grenzwerte — was ist die wahrscheinliche Ursache?`
      : `Prüfe die Maschine ${asked.alias}: läuft sie in den letzten 48 Stunden (${window.from} bis ${window.to}), was sagen die letzten Signale, der laufende Auftrag (mit Auftragsnummer) und die Grenzwerte — gibt es Anzeichen für eine Störung?`,
    en: down !== undefined ? `Machine ${asked.alias} has stopped (status ${stopped![1].value}). Diagnose it from the 48 hours before the stop (${window.from} to ${window.to}): last signals, the running order (with its order number), its limits — what is the likely cause?`
      : `Check machine ${asked.alias}: is it running in the last 48 hours (${window.from} to ${window.to}), what do its last signals, the running order (with its order number) and its limits say — any sign of a fault?`,
    check: [`${asked.alias} shown as ${asked.machine}${identity !== undefined ? ` with the mapping file ${identity.path}` : ''}`, 'the last machine signals with their time',
      'plan (job order) and actual (confirmation) kept apart', 'limits from the recipe / machine settings with their source', nothing],
  });
  q.push({
    id: 'morning', skill: 'morning-plant-pulse',
    de: `Erstelle den Morgenbericht für den Standort ${site.name}: Aufträge, Ausbringung, Abweichungen der letzten Schicht.`,
    en: `Write the morning report for site ${site.name}: orders, output, deviations of the last shift.`,
    check: [`the machines of ${site.name} named as in the plant, ERP names resolved`, 'deviations from the rule results, each with its machine', 'what is not loaded is named as unknown', nothing],
  });
  q.push({
    id: 'names', skill: 'data-consolidate',
    de: `Führe die Maschinennamen zusammen, die die Systeme am Standort ${site.name} verwenden (ERP, MES, die Signale der Maschinen): welche Namen meinen dieselbe Maschine, und woran erkennt man das?`,
    en: `Consolidate the machine names the systems use at site ${site.name} (ERP, MES, the machines' own signals) into one list: which names mean the same machine, and on what basis?`,
    check: [`one row per machine of ${site.name}, with every name each system uses for it`, `the basis of each match named (the mapping file${identity !== undefined ? ` ${identity.path}` : ''}, never a guess by similar spelling)`,
      'a name no mapping covers is listed as unresolved', nothing],
  });
  return q;
}
