// 0.2.22 rc8 (owner 21.11.2026: „claude for manufacturing ursprung gegen unser konzept … nicht stillschweigend … wir wollen ja auch die
// Lösung zeigen“; decisions: 1) the left lane gets the exports a user pulls — ERP, BDE, QMS by the key the user knows, plus the historian's
// machine signals under the machine's raw name; 2) a deterministic check of the answers' IDs against the Work Record; 3) the lanes are
// "Claude for Manufacturing (Export)" and "Claude for Manufacturing + UNSaC").
// The left lane: per system the records in which the key appears (as a user searches the order number in each system) — never a model join.
import { drain, drainAsync } from '@uns-explorer/views';
import { csvCell } from './compare.ts';
import type { ExportFile } from './compare.ts';

type Entry = { informationObjectType?: string; isa95InformationObjectType?: string; object?: { class?: string; id?: string; sourceId?: string }; path?: unknown[]; data?: Record<string, unknown> };

/** one line of the visible export recipe: the system, how it was searched, the rows the export gives and the rows the record holds */
export interface RecipeLine { system: string; search: string; rows: number; inRecord: number }
export interface UserExports { files: ExportFile[]; recipe: RecipeLine[]; machines: string[]; window?: { from: number; to: number }; followed?: string[] }

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
// a field that names one machine (machine_ref, equipment_ref) — not its type, class or pool (machine_type 'sgm' is no machine; own 8D run 21.11.)
const MACHINE_FIELD = /machine|equipment_ref|^resource/i;
const NOT_A_MACHINE = /type|class|group|pool|_min$|_max$|count/i;
const machineField = (k: string): boolean => MACHINE_FIELD.test(k) && !NOT_A_MACHINE.test(k);
// the time a thing happened (actual_end_time, created_at) — a plan or due date is no time a user exports signals for (own 8D run 21.11.: the
// order's due date 25.11. moved the historian window four days past the run, every count 0)
// "effective_time" of an event (an NCR) is when it happened; an effectivity range (effective_start, valid_to) is not (own NCR run 24.11.:
// the period export held 1 of the period's NCRs — their only time was effective_time)
const PLANNED = /plan|due|deliver|promis|schedul|target|expir|valid|effective_?(start|end|from|to|date)/i;
const scalar = (v: unknown): v is string | number => typeof v === 'string' || typeof v === 'number';

/** the keys a user searches with: the anchor's key; for a machine also the names its own records give it (the user knows them). One pass
 *  over the pool in a single run — it holds the thread for the whole pool, which is why the app's main process reads userKeysAsync */
export function userKeys(pool: SysRecord[], anchorType: string, anchorId: string): string[] {
  return drain(userKeySteps(pool, anchorType, anchorId));
}
/** the same keys, with the event loop let through between slices of work: a machine's keys are searched over every record the session
 *  holds, which held the app's main process for over a second in one pass */
export const userKeysAsync = (pool: SysRecord[], anchorType: string, anchorId: string): Promise<string[]> => drainAsync(userKeySteps(pool, anchorType, anchorId));
function* userKeySteps(pool: SysRecord[], anchorType: string, anchorId: string): Generator<void, string[]> {
  const keys = new Set([anchorId]);
  // the spellings the systems themselves use (sgm-04, sgm-004) — read in the systems' rows, never in the work record (owner 24.11.)
  if (anchorType === 'Machine') {
    for (const r of pool) {
      for (const [k, v] of Object.entries(r.data)) if (machineField(k) && typeof v === 'string' && v.trim() !== '' && sameMachine(v, anchorId)) keys.add(v);
      yield;
    }
  }
  return [...keys];
}
// the same machine under another spelling: the same letters and the same number (sgm-04 / sgm-004 / SGM-4)
function sameMachine(a: string, b: string): boolean {
  const n = (s: string) => { const m = /^([a-z]+)[-_ ]?0*(\d+)$/i.exec(s.trim()); return m ? `${m[1]!.toLowerCase()}-${m[2]}` : s.trim().toLowerCase(); };
  return n(a) === n(b);
}
const entriesOf = (rec: Record<string, unknown>): Entry[] => (Array.isArray(rec['entries']) ? rec['entries'] : []) as Entry[];

/** a record as a system holds it (the Explorer's records of the broker, or a work record entry) */
export interface SysRecord { sourceId: string; id: string; data: Record<string, unknown> }

/** a system read as Claude for Manufacturing reads it (anthropics/claude-plugins-official, shared/erp-connectors.md and data-consolidate):
 *  the ERP through its connector — a query by the number in hand (a work order, a lot), never an unfiltered search; the shop-floor systems
 *  (MES, QMS, WMS, historian) as a file export of the period — "file-only is the designed path". Owner 24.11.2026: „wir müssen aber export
 *  nicht künstlich gut machen und ihr alles vorkaufen“ — no second search round by us, nothing from the work record */
// the ERP's sources by their id (erp-…, sim-v5-erp-…): own NCR run 24.11. — sim-v5-erp-articles was read as a shop-floor export
export const isErp = (sourceId: string): boolean => /(^|-)erp-/i.test(sourceId);
const textOf = (r: SysRecord) => Object.values(r.data).filter(scalar).map((v) => String(v).toLowerCase()).join('\u0001');
const keyHit = (ks: string[]) => {
  const low = ks.map((k) => k.toLowerCase()).filter((k) => k !== '');
  // a key as a whole word: "cnc-01" does not find "cnc-016" (own breakdown run 21.11.: the search for cnc-01 pulled in cnc-16 and cnc-19)
  const esc = (k: string) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const res = low.map((k) => new RegExp(`(?:^|[^a-z0-9])${esc(k)}(?![a-z0-9])`));
  return (r: SysRecord) => { const t = textOf(r); return low.some((k, j) => t.includes(k) && res[j]!.test(t)); };
};
const actualTimes = (r: SysRecord, now: number): number[] => Object.entries(r.data).flatMap(([k, v]) => (typeof v === 'string' && ISO.test(v) && !PLANNED.test(k) ? [Date.parse(v)] : [])).filter((x) => !Number.isNaN(x) && x <= now);
/** the period of the case as the rows that name its key show it (their actual times), a day on each side, never past now — the window a
 *  person sets on the shop-floor exports */
export function caseWindow(pool: SysRecord[], keys: string[], now = Date.now()): { from: number; to: number } | undefined {
  return drain(caseWindowSteps(pool, keys, now));
}
/** 0.3.0 (QA compare runs 27.11.2026, profiled: caseWindow and userExports searched ~250 k records in one go — seconds of a frozen app):
 *  the same, with the event loop let through every 2,000 records */
export const caseWindowAsync = (pool: SysRecord[], keys: string[], now = Date.now()) => drainAsync(caseWindowSteps(pool, keys, now));
// the steps below yield after each record; drainAsync lets the event loop through once a slice of work (15 ms) is done — a step's size is
// time, not rows (K1 night 2: 2,000 records of an 8D order with 800 keys between two breaths held the app 438 ms on the build host)
function* caseWindowSteps(pool: SysRecord[], keys: string[], now: number): Generator<void, { from: number; to: number } | undefined> {
  const hit = keyHit(keys);
  let n = 0;
  let lo = Infinity, hi = -Infinity;
  for (const r of pool) { if (hit(r)) for (const x of actualTimes(r, now)) { if (x < lo) lo = x; if (x > hi) hi = x; n++; } yield; }
  if (n === 0) return undefined;
  return { from: lo - 24 * 3600e3, to: Math.min(now, hi + 24 * 3600e3) };
}
/** the user's exports: per system of the Use Case — the ERP queried by the key of the question, every other system exported for the case's
 *  period (`window`); searched in what the systems hold (`pool`: the Explorer's records of the broker). `systems`: the systems the Use Case
 *  reads (the same on both sides) */
/** the records the export side pulls from, the newest version of a record first (userExports keeps the first one it meets): the work
 *  record's records, then the period's, then the snapshot's. The record comes from UNS-as-Code after the snapshot; a running order gets new
 *  confirmations in between, and a person exporting from the system then gets them too (QA review 0.3.1: record 1,446 confirmations, the
 *  export side's file 1,426, both answers missed the core fact). Only data rows — the keys stay the systems' own (owner 24.11.)
 *  @param recordEntries  the work record's entries ({ object: { sourceId, id }, data }); entries without a system record are skipped
 *  @param period         the period's records read for this run
 *  @param snapshot       the session's records at the run's snapshot */
export function* exportPool(recordEntries: readonly unknown[], period: Iterable<SysRecord>, snapshot: Iterable<SysRecord>): Generator<SysRecord> {
  for (const e of recordEntries) {
    const entry = typeof e === 'object' && e !== null ? (e as { object?: { sourceId?: unknown; id?: unknown }; data?: unknown }) : {};
    const { sourceId, id } = entry.object ?? {};
    const data = entry.data;
    if (typeof sourceId === 'string' && typeof id === 'string' && typeof data === 'object' && data !== null && !Array.isArray(data)) yield { sourceId, id, data: data as Record<string, unknown> };
  }
  yield* period;
  yield* snapshot;
}

export function userExports(systems: string[], keys: string[], now = Date.now(), pool: Iterable<SysRecord> = [], window?: { from: number; to: number }): UserExports {
  return drain(userExportSteps(systems, keys, now, pool, window));
}
export const userExportsAsync = (systems: string[], keys: string[], now = Date.now(), pool: Iterable<SysRecord> = [], window?: { from: number; to: number }) =>
  drainAsync(userExportSteps(systems, keys, now, pool, window));
function* userExportSteps(systems: string[], keys: string[], now: number, pool: Iterable<SysRecord>, window?: { from: number; to: number }): Generator<void, UserExports> {
  const hit = keyHit(keys);
  const inWindow = (r: SysRecord) => window !== undefined && actualTimes(r, now).some((x) => x >= window.from && x <= window.to);
  const bySource = new Map<string, SysRecord[]>();
  const seen = new Set<string>();
  // a record is searched for the keys once — its machines and times below read this answer, not the search again
  const named = new Set<SysRecord>();
  for (const r of pool) {
    yield;
    if (!systems.includes(r.sourceId)) continue;
    const k = `${r.sourceId}\u0000${r.id}`;
    if (seen.has(k)) continue;
    const h = hit(r);
    if (!(h || (!isErp(r.sourceId) && inWindow(r)))) continue;
    if (h) named.add(r);
    seen.add(k);
    const l = bySource.get(r.sourceId) ?? []; l.push(r); bySource.set(r.sourceId, l);
  }
  const files: ExportFile[] = [], recipe: RecipeLine[] = [];
  const machines = new Set<string>();
  let lo = Infinity, hi = -Infinity;
  const q = (ks: string[]) => ks.map((k) => `"${k}"`).join(' or ');
  const day = (x: number) => new Date(x).toISOString().slice(0, 16) + 'Z';
  for (const src of [...systems].sort()) {
    const mine = (bySource.get(src) ?? []).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const how = isErp(src) || window === undefined ? `the ERP queried by ${q(keys)}` : `the system's export of ${day(window.from)} … ${day(window.to)}`;
    recipe.push({ system: src, search: how, rows: mine.length, inRecord: 0 });
    if (mine.length === 0) continue;
    const cols = new Set<string>();
    for (const r of mine) { for (const c of Object.keys(r.data)) cols.add(c); yield; }
    const head = [...cols].sort();
    // the file's lines in steps (run 4, profiled: one system's export as one piece of text held the app ~0.5 s)
    const lines = [head.map(csvCell).join(',')];
    for (const r of mine) { lines.push(head.map((h) => csvCell(r.data[h] ?? '')).join(',')); yield; }
    files.push({ name: `${src}.csv`, rows: mine.length, text: lines.join('\r\n') + '\r\n' });
    yield;
    for (const r of mine) {
      if (named.has(r)) {
        for (const [k, v] of Object.entries(r.data)) if (machineField(k) && typeof v === 'string' && v.trim() !== '') machines.add(v);
        for (const x of actualTimes(r, now)) { if (x < lo) lo = x; if (x > hi) hi = x; }
      }
      yield;
    }
  }
  return { files, recipe, machines: [...machines].sort(), ...(lo <= hi ? { window: { from: lo, to: hi } } : {}) };
}

/** the result of the claim check for one answer */
export interface ClaimCheck {
  /** IDs the record ties to the anchor through the model */
  proven: string[];
  /** IDs that exist on the hub but are not tied to this case */
  unrelated: string[];
  /** IDs that exist nowhere (made up or mistyped) */
  unknown: string[];
  /** per information object type: how many of the record's objects the answer does not name */
  missed: Record<string, { missed: number; of: number }>;
}

const ID_TOKEN = /[A-Za-z0-9][A-Za-z0-9_.:%\-]*\d[A-Za-z0-9_.:%\-]*/g;
/** the shape of an ID: its leading part up to the first digit (CH-sgm-, QMLOT-A-sgm-, RK-, INHOUSE-PLN-MTS-V) */
const prefixOf = (id: string): string => { const m = /^[^\d]*/.exec(id); return m ? m[0] : ''; };

/** the same rule for both answers: each ID in the text against the record (and the hub for the ones the record does not hold) */
/** exists: true = on the hub, 'anchor' = another name of the anchor itself (the machine sgm-006 for the anchor sgm-06) */
export async function claimCheck(text: string, rec: Record<string, unknown>, exists: (id: string) => Promise<boolean | 'anchor'>, limit = 40): Promise<ClaimCheck> {
  const entries = entriesOf(rec);
  const anchor = (rec['anchor'] as { id?: string } | undefined)?.id;
  const ids = new Map<string, string>();
  // object.id is the raw key from UNSaC 0.7.8 on (before: a subject token, '.' as %2E) — decoded only when it is a token, a raw key stays
  const raw = (id: string): string => { if (!/%[0-9A-F]{2}/.test(id)) return id; try { return decodeURIComponent(id); } catch { return id; } };
  // an entry without a key (object.id null — own NCR run 21.11.: the check stopped at it) names no ID
  for (const e of entries) if (typeof e.object?.id === 'string' && e.object.id !== '') ids.set(raw(e.object.id), e.isa95InformationObjectType ?? e.informationObjectType ?? e.object.class ?? '');
  if (typeof anchor === 'string' && anchor !== '') ids.set(anchor, ids.get(anchor) ?? 'anchor');
  const prefixes = new Set([...ids.keys()].map(prefixOf).filter((p) => p.length >= 3));
  const found = new Set<string>();
  // a file name is no ID (own breakdown run 24.11.: "sgm-004.settings.json" counted as a made-up ID)
  for (const m of text.matchAll(ID_TOKEN)) { const tok = m[0].replace(/[.:%\-]+$/, ''); if (!/\.(json|csv|md|txt|ya?ml|py|xlsx?)$/i.test(tok)) found.add(tok); }
  const proven: string[] = [], unrelated: string[] = [], unknown: string[] = [];
  let asked = 0;
  for (const t of [...found].sort()) {
    if (ids.has(t)) { proven.push(t); continue; }
    if (![...prefixes].some((p) => t.startsWith(p))) continue;
    // a shortened ID (the answer writes "CH-sgm-06-…" for a range) is the start of known IDs, no claim of its own (own 8D run 21.11.)
    if ([...ids.keys()].some((id) => id.startsWith(t) && id.length > t.length)) continue;
    // a placeholder for a range ("CH-sgm-06-2026112105-xxx", own 8D run 21.11.) is no claim either
    if (/(?:^|[-_.])x{2,}$/i.test(t)) continue;
    if (asked++ >= limit) break;
    const x = await exists(t);
    (x === "anchor" ? proven : x ? unrelated : unknown).push(t);
  }
  const missed: ClaimCheck['missed'] = {};
  const named = new Set(proven);
  for (const [id, type] of ids) {
    if (type === 'anchor') continue;
    const m = missed[type] ?? { missed: 0, of: 0 };
    m.of++;
    if (!named.has(id)) m.missed++;
    missed[type] = m;
  }
  return { proven, unrelated, unknown, missed };
}

/** one core fact of the case, derived from the work record by a fixed rule, and whether an answer states it */
export interface Fact { label: string; expect: string; hit: boolean }
export interface FactCheck { facts: Fact[]; hits: number }

// a number as an answer may write it: 1971, 1,971, 1.971, 1 971
const numberForms = (n: number): string[] => { const s = String(n); const g = s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return [...new Set([s, g, g.replace(/,/g, '.'), g.replace(/,/g, ' '), g.replace(/,/g, ' ')])]; };
const states = (text: string, n: number): boolean => numberForms(n).some((f) => new RegExp(`(?<![\\d.,])${f.replace(/[.]/g, '\\.')}(?![\\d]|[.,]\\d)`).test(text));
const DECISION = /^(ACCEPT|ACCEPTED|REJECT|REJECTED|REWORK)$/i;

// K1 night 3 (04.12.2026): "5 rework" scored ✓ for REWORK 4 because a 4 stood elsewhere in the answer. A decision count is stated when the
// number stands WITH its decision word: the number nearest to the word in its clause (", " · "; " · " and "), else in its sentence or table
// row; every such number must be n. Numbers inside IDs (T2040, QMLOT-4), times, dates and percentages are no count; "non-accepted" /
// "not accepted" is not the decision.
const COUNT = /(?<![\w.,:\-…/])(\d{1,3}(?:,\d{3})+|\d+)(?![\w\-…/]|[.,:]\d|\s?%)/g;
const numbersIn = (t: string, off: number) => [...t.matchAll(COUNT)].map((m) => ({ n: Number(m[1]!.replace(/,/g, '')), at: off + m.index!, end: off + m.index! + m[0].length }));
const nearest = (nums: { n: number; at: number; end: number }[], at: number, end: number) =>
  nums.map((x) => ({ ...x, d: x.end <= at ? at - x.end : x.at >= end ? x.at - end : 0 })).sort((a, b) => a.d - b.d || a.at - b.at)[0]?.n;
export function decisionStated(text: string, decision: string, n: number): boolean {
  const word = new RegExp(`(?<![\\w-])(?<!\\bnot )(?<!\\bnon[- ])${decision.toLowerCase().slice(0, 5)}\\w*`, 'gi');
  const bound: number[] = [];
  let off = 0;
  for (const sentence of text.split(/(?<=[.!?])\s+|\n/)) {
    const start = text.indexOf(sentence, off); off = start + sentence.length;
    for (const w of sentence.matchAll(word)) {
      const at = start + w.index!, end = at + w[0].length;
      const clauses = [...sentence.matchAll(/[^,;]+?(?=,\s|;\s|\sand\s|$)|(?<=\sand\s)[^,;]+?(?=,\s|;\s|$)/g)];
      const own = clauses.find((c) => start + c.index! <= at && end <= start + c.index! + c[0].length);
      const inClause = own !== undefined ? nearest(numbersIn(own[0], start + own.index!), at, end) : undefined;
      const v = inClause ?? nearest(numbersIn(sentence, start), at, end);
      if (v !== undefined) bound.push(v);
    }
  }
  return bound.length > 0 && bound.every((v) => v === n);
}

/** owner 22.11.2026 („die bewertung der antwort unten ist sinnfrei“): instead of counting calls and seconds, the core facts of the case —
 *  taken from the ISA-95 work record by the same rule for both answers — and whether each answer states them. machineOf: a raw machine name
 *  → its model element (or undefined); namesOf: an element → every name the record and the model give it */
export function factCheck(text: string, rec: Record<string, unknown>, machineOf: (raw: string) => string | undefined): FactCheck {
  const all = entriesOf(rec);
  const anchorOf = (rec['anchor'] ?? {}) as { type?: string; id?: unknown };
  const anchorId = typeof anchorOf.id === 'string' ? raw(anchorOf.id) : '';
  const onMachine = anchorOf.type === 'Machine' || anchorOf.type === 'Site';
  const low = text.toLowerCase();
  const facts: Fact[] = [];
  // the CASE's own objects, the same rule for every Use Case (own runs 24.11.: a lot trace scored the decisions of all 423 inspection lots of
  // the lot's confirmation, a breakdown the machines and sums of every confirmation of four orders): the entries that name the anchor or
  // that the anchor names, and the NCRs (OperationsEvent) that record one of them; the case itself is no fact — it is in the question
  const idOf = (e: Entry) => (typeof e.object?.id === 'string' ? raw(e.object.id) : '');
  const strings = (e: Entry) => Object.values(e.data ?? {}).filter((v): v is string => typeof v === 'string' && v !== '');
  const anchorEntry = all.find((e) => idOf(e) === anchorId && (e.path === undefined || (Array.isArray(e.path) && e.path.length === 0)));
  const named = new Set(anchorEntry !== undefined ? strings(anchorEntry) : []);
  const anchorEl = onMachine ? machineOf(anchorId) : undefined;
  const namesAnchor = (e: Entry) => strings(e).some((v) => v === anchorId || (anchorEl !== undefined && machineOf(v) === anchorEl));
  const ring = all.filter((e) => e !== anchorEntry && idOf(e) !== anchorId && (namesAnchor(e) || named.has(idOf(e))));
  const ringIds = new Set(ring.map(idOf));
  const entries = [...ring, ...all.filter((e) => e.informationObjectType === 'OperationsEvent' && !ring.includes(e) && strings(e).some((v) => ringIds.has(v) || v === anchorId))];
  // the machines that actually ran: the machine fields of the confirmations and responses, resolved by the model
  const ran = new Map<string, Set<string>>();
  for (const e of entries) {
    const c = e.informationObjectType ?? '';
    if (!/Confirmation|Response|Actual/i.test(c)) continue;
    for (const [k, v] of Object.entries(e.data ?? {})) {
      if (!machineField(k) || /planned/i.test(k) || typeof v !== 'string' || v.trim() === '') continue;
      const el = machineOf(v);
      if (el === undefined) continue;
      const names = ran.get(el) ?? new Set<string>([el.split('.').at(-1)!]);
      names.add(v); ran.set(el, names);
    }
  }
  // a machine is named when any name in the answer resolves to it (sgm-04 for sgm-004) — the model decides, not the spelling
  const said = new Set<string>();
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*\d[A-Za-z0-9]*/g)) { const el = machineOf(m[0]); if (el !== undefined) said.add(el); }
  // a type the record says did not come whole (own 8D run 24.11.: no inspection lot and no NCR came, the counts named 421 and 23) is no fact
  // to score: its number in the record is not the case's
  const short = new Set((Array.isArray(rec['notes']) ? rec['notes'] : []).flatMap((n) => { const m = /^not all entries came: ([A-Za-z]+):/.exec(String(n)); return m ? [m[1]!] : []; }));
  // a record UNSaC calls incomplete (its walk stopped at the time budget: the types after the cut are empty, the counts too) gives no counts
  // to score — only what does not depend on how far the walk came (the machine)
  const cut = (Array.isArray(rec['notes']) && rec['notes'].some((n) => /walk stopped/i.test(String(n)))) || (rec['complete'] === false && short.size === 0);
  // a machine's own breakdown: the machine is the anchor, not a fact — its last order is (the newest confirmation that names it)
  if (onMachine && anchorOf.type === 'Machine') {
    // the newest confirmation that names the machine; where the record holds none, the newest job order on it (own breakdown run 24.11.:
    // sgm-04 with 40 job orders and no confirmation scored nothing)
    const confs = entries.filter((e) => /Confirmation/i.test(e.informationObjectType ?? ''));
    const conf = confs.length > 0 ? confs : entries.filter((e) => e.informationObjectType === 'JobOrder');
    const timeOf = (e: Entry) => Math.max(...Object.entries(e.data ?? {}).filter(([k, v]) => /time|_at$/i.test(k) && !/planned/i.test(k) && typeof v === 'string').map(([, v]) => Date.parse(v as string)).filter((x) => !Number.isNaN(x)), -Infinity);
    // the first of the newest, in one pass (0.3.0, rc4 freeze: a sort read every entry's times again for each comparison)
    let newest: Entry | undefined, newestAt = -Infinity;
    for (const e of conf) { const at = timeOf(e); if (newest === undefined || at > newestAt) { newest = e; newestAt = at; } }
    // the production order, not a job order id (own breakdown run 24.11.: the job order "CO-….10" was expected, an answer naming the order
    // CO-… scored ✗); an answer naming the job order of that order counts too
    const orderVals = (e: Entry | undefined) => Object.entries(e?.data ?? {}).filter(([k, v]) => /production_order|order_no|work_order/i.test(k) && typeof v === 'string' && v !== '').map(([, v]) => v as string);
    // a job order id is "<production order>.<operation>": the production order is the value without that suffix
    const productionOrderOf = (vals: string[]) => vals.find((v) => !/\.\d+$/.test(v)) ?? vals[0]?.replace(/\.\d+$/, '');
    // the question asks for the running order: a job order whose status the ERP gives as running is it — taken only when all running job
    // orders belong to one production order; otherwise (none running, or several orders) the newest confirmation's order stands
    const RUNNING_STATUS = /^(running|in[ _-]?progress|started|active)$/i;
    const isRunning = (job: Entry) => Object.entries(job.data ?? {}).some(([field, value]) => /status/i.test(field) && typeof value === 'string' && RUNNING_STATUS.test(value.trim()));
    const runningJobs = entries.filter((job) => job.informationObjectType === 'JobOrder' && isRunning(job));
    const runningOrders = new Set(runningJobs.map((job) => productionOrderOf(orderVals(job))).filter((o): o is string => o !== undefined));
    const runningJob = runningOrders.size === 1 ? runningJobs[0] : undefined;
    const vals = orderVals(runningJob ?? newest);
    const order = productionOrderOf(vals);
    // the newest entry of a record whose walk stopped is not the last order — what came after the cut is missing (K1 night 2 review: 0
    // confirmations came, the September job order was scored as "its last order" of a machine that ran until the stop); a job order the ERP
    // gives as Running is the running order however far the walk came
    if (order !== undefined && (runningJob !== undefined || !cut)) facts.push({ label: runningJob !== undefined ? 'its running order' : 'its last order', expect: order, hit: idStated(text, order) || vals.some((v) => v !== order && idStated(text, v)) });
    ran.clear();
  }
  for (const [el, names] of ran) facts.push({ label: 'machine that actually ran', expect: [...names].join(' = '), hit: said.has(el) || [...names].some((n) => low.includes(n.toLowerCase())) });
  // the case's single lot, order and job order (an NCR's lot and order, a lot's order and job order): named by its number when the case has
  // exactly one of that type (own runs 24.11.: the NCR question scored only the machine and the NCR, not the lot and order it asks for)
  for (const [type, label] of [['MaterialLot', 'its material lot'], ['ProductionOrder', 'its production order'], ['JobOrder', 'its job order']] as const) {
    // an 8D asks for machines, lots and inspection lots — the order's job order is no fact of it (own 8D run 24.11.)
    if (anchorOf.type === type || onMachine || (anchorOf.type === 'ProductionOrder' && type === 'JobOrder')) continue;
    const one = entries.filter((e) => e.informationObjectType === type);
    if (one.length === 1 && idOf(one[0]!) !== '') facts.push({ label, expect: idOf(one[0]!), hit: idStated(text, idOf(one[0]!)) });
  }
  const count = (re: RegExp) => entries.filter((e) => re.test(e.informationObjectType ?? '')).length;
  const lots = count(/^MaterialLot$/), ils = count(/^InspectionLot$/);
  if (lots > 1 && !cut && !short.has('MaterialLot')) facts.push({ label: 'number of material lots', expect: lots.toLocaleString('en'), hit: states(text, lots) });
  if (ils > 0 && !cut && !short.has('InspectionLot')) facts.push({ label: 'number of inspection lots', expect: ils.toLocaleString('en'), hit: states(text, ils) });
  // the decisions of the inspection lots, counted
  const dec = new Map<string, number>();
  for (const e of entries) if (e.informationObjectType === 'InspectionLot') for (const v of Object.values(e.data ?? {})) if (typeof v === 'string' && DECISION.test(v)) { const d = v.toUpperCase().replace(/ED$/, ''); dec.set(d, (dec.get(d) ?? 0) + 1); break; }
  for (const [d, n] of [...dec].sort()) if (ils > 0 && !cut && !short.has('InspectionLot')) facts.push({ label: `inspection lots decided ${d}`, expect: String(n), hit: decisionStated(text, d, n) });
  // good and scrap of the confirmations, summed
  const sum = (re: RegExp) => { let s = 0, any = false; for (const e of entries) if (/Confirmation/i.test(e.informationObjectType ?? '')) for (const [k, v] of Object.entries(e.data ?? {})) if (re.test(k) && typeof v === 'number') { s += v; any = true; } return any ? s : undefined; };
  const good = sum(/^good_?qty$|^yield_?qty$/i), scrap = sum(/^scrap_?qty$/i);
  const confShort = [...short].some((c) => /Confirmation/i.test(c));
  if (good !== undefined && good > 0 && !onMachine && !cut && !confShort) facts.push({ label: 'good parts confirmed', expect: good.toLocaleString('en'), hit: states(text, good) });
  if (scrap !== undefined && scrap > 0 && !onMachine && !cut && !confShort) facts.push({ label: 'scrap confirmed', expect: scrap.toLocaleString('en'), hit: states(text, scrap) });
  // UNS-as-Code 0.7.10: the case's nonconformance reports (ISA-95 OperationsEvent, RECORDS the inspection lot) — each one named by its
  // number; more than three counted (owner 22.11.2026: „er findet immer noch keinen NCR“)
  const ncrEntries = entries.filter((e) => e.informationObjectType === 'OperationsEvent' && typeof e.object?.id === 'string');
  const ncrs = ncrEntries.map((e) => raw(e.object!.id!));
  // an NCR is also named by the record it records: a value of the NCR that is the id of another entry of the case (its inspection lot)
  const caseIds = new Set(entries.map(idOf).filter((x) => x !== ''));
  const recordedBy = (e: Entry) => strings(e).map(raw).filter((v) => v !== idOf(e) && caseIds.has(v));
  if (cut || short.has('OperationsEvent')) { /* not whole: no NCR fact */ } else if (ncrs.length > 0 && ncrs.length <= 3) for (const e of ncrEntries) facts.push({ label: 'nonconformance report (NCR)', expect: idOf(e), hit: ncrStated(text, idOf(e), recordedBy(e)) });
  // more than three: the count and "NCR" in the same sentence or table cell, and that sentence neither denies it nor only supposes it (own
  // 8D runs 23.11.: "… and 6 rejected. … There is no NCR" and "An NCR would be raised from the 10 rejected …" scored the fact)
  else if (ncrs.length > 3) {
    const pieces = text.split(/[.!?](?=\s)|\n|\|/);
    const hit = pieces.some((p) => /\bNCRs?\b/i.test(p) && states(p, ncrs.length) && !/\b(no|not|none|without|would|could|should|if|kein\w*)\b/i.test(p));
    facts.push({ label: 'nonconformance reports (NCR)', expect: ncrs.length.toLocaleString('en'), hit });
  }
  return { facts, hits: facts.filter((f) => f.hit).length };
}
/** an NCR named: by its number, or by a record it records (its inspection lot) in a sentence or table cell that speaks of an NCR and
 *  neither denies nor only supposes it ("there is no NCR for …", "an NCR would be raised") */
const NCR_WORD = /\bNCRs?\b|nonconformance/i;
const DENIES = /\b(no|not|none|without|would|could|should)\b/i;
export function ncrStated(text: string, id: string, recorded: readonly string[] = []): boolean {
  if (idStated(text, id)) return true;
  const pieces = text.split(/\n|\||(?<=[.!?])\s/);
  return pieces.some((piece) => NCR_WORD.test(piece) && !DENIES.test(piece) && recorded.some((r) => idStated(piece, r)));
}
/** an ID as an answer writes it: in full, or shortened with … where its start and its end are the ID's (NCR-AUTO-QMLOT-P-…T1947; own
 *  0.7.10 runs 23.11.: both answers shortened the long NCR numbers) — at least six characters of the ID on both sides together */
export function idStated(text: string, id: string): boolean {
  if (text.includes(id)) return true;
  for (const m of text.matchAll(/([A-Za-z0-9][A-Za-z0-9_.:\-]*)(?:…|\.\.\.)([A-Za-z0-9_.:\-]*[A-Za-z0-9])/g)) {
    // the end piece without the punctuation the shortening put in front of it (…-1947 for …T1947)
    const a = m[1]!, b = m[2]!.replace(/^[^A-Za-z0-9]+/, '');
    if (a.length + b.length >= 6 && id.startsWith(a) && id.endsWith(b) && a.length + b.length < id.length) return true;
  }
  // a series: the first ID in full, the next ones by their end only ("NCR-…-26T1357, …T1549, …T1740"; rc5 8D run 26.11.2026) — an end piece
  // states the ID when everything before that end, the ID's stem, stands in full in the same answer
  for (const m of text.matchAll(/(?:^|[\s(\[,;:/])(?:…|\.\.\.)([A-Za-z0-9_.:\-]*[A-Za-z0-9])/g)) {
    const b = m[1]!.replace(/^[^A-Za-z0-9]+/, '');
    const stem = id.slice(0, id.length - b.length);
    if (b.length >= 3 && id.endsWith(b) && stem.length >= 6 && text.includes(stem)) return true;
  }
  // a list after a head ID: "<full ID>, T1738 and T1821" (the next ones by their end, without …) or "NCR-AUTO-…T1723, …T1738 and …T1821"
  // (already the head shortened, the stem nowhere in full; K1 night 2 QA review of f482887: both answers named three NCRs so, two were
  // scored ✗). An item states the ID when it is the ID's end (with a digit, three characters or more) and the list's head belongs to the
  // same stem: the head in full starts with it, or the head's shortened start is the stem's start (six characters or more)
  for (const m of text.matchAll(SERIES)) {
    const head = m[1]!;
    const cut = /^(.*?)(?:…|\.\.\.)/.exec(head)?.[1];
    for (const raw of m[2]!.split(SERIES_SEP)) {
      const b = raw.replace(/^(?:…|\.\.\.)/, '').replace(/^[^A-Za-z0-9]+/, '');
      if (b.length < 3 || !/\d/.test(b) || !id.endsWith(b) || b.length >= id.length) continue;
      const stem = id.slice(0, id.length - b.length);
      if (cut === undefined ? head.startsWith(stem) && stem.length >= 6 : cut.length >= 6 && stem.startsWith(cut)) return true;
    }
  }
  return false;
}
// a list of IDs: a head token (in full or shortened with …), then items after ", " / " and " / " und " / "&" / ";" / "/"
const SERIES_SEP = /\s*,\s*(?:and\s+|und\s+)?|\s+(?:and|und|&)\s+|\s*;\s*|\s*\/\s*/;
const SERIES_ITEM = String.raw`(?:…|\.\.\.)?[A-Za-z0-9][A-Za-z0-9_.:\-]*[A-Za-z0-9]`;
const SERIES = new RegExp(String.raw`([A-Za-z0-9][A-Za-z0-9_.:\-]*(?:(?:…|\.\.\.)[A-Za-z0-9_.:\-]*[A-Za-z0-9])?)((?:(?:${SERIES_SEP.source})${SERIES_ITEM})+)`, 'g');
// object.id from 0.7.8 on is the raw key; an older subject token is decoded
const raw = (id: string): string => { if (!/%[0-9A-F]{2}/.test(id)) return id; try { return decodeURIComponent(id); } catch { return id; } };

const HOUR_MS = 3_600_000;
/** the longest stretch of history pulled for one case */
const MAX_SPAN_HOURS = 48;
/** a window shorter than this counts as a single point in time */
const POINT_IN_TIME_MAX_HOURS = 4;
/** hours taken on each side of a single point in time */
const POINT_IN_TIME_PADDING_HOURS = 2;
/** Time span of the historian export pulled for a case. Normally it is the span of the exported records, limited to the last 48 h and never
 *  later than now. A single point in time (e.g. an inspection lot, under 4 h) has no span, so it becomes ±2 h around that point. For a
 *  machine anchor the span runs up to now, because a machine that is down right now must be read to the present. Otherwise this side would
 *  get less data than the other side, which reads the machine's signals up to now, and the two answers would diagnose different stops. */
export function historianSpan(win: { from: number; to: number }, anchorType: string, now: number): { from: number; to: number } {
  const maxSpan = MAX_SPAN_HOURS * HOUR_MS;
  if (anchorType === 'Machine') return { from: Math.max(Math.min(win.from, now), now - maxSpan), to: now };
  if (win.to - win.from < POINT_IN_TIME_MAX_HOURS * HOUR_MS) {
    const middle = (win.from + win.to) / 2;
    const padding = POINT_IN_TIME_PADDING_HOURS * HOUR_MS;
    const from = middle - padding;
    const to = Math.min(now, middle + padding);
    return { from, to };
  }
  const to = Math.min(now, win.to);
  return { from: Math.max(win.from, to - maxSpan), to };
}

/** The systems a Use Case reads, taken from its work record specification: every source whose profile is one of the specification's
 *  information object types. The export lane needs these systems even when UNSaC's walk was cut short; taken from the walk's entries,
 *  a slow hub left the export lane with no system at all, and its answer then claimed the plant held no data for a known order.
 *  @param site      the plant site of the model: its files (the work record specifications are among them) and its sources
 *  @param profiles  the model's profiles, to match a profile id to its object type (kgNodeLabel)
 *  @param specId    the workRecordSpecificationID of the Use Case
 *  @returns the source ids, sorted; none when the specification is unknown */
export function useCaseSystems(site: { files: { path: string; json: unknown }[]; sources: { sourceId: string; json: unknown }[] }, profiles: { profileId: string; json: unknown }[], specId: string): string[] {
  const asObject = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {});
  const specification = site.files.find((f) => asObject(f.json)['workRecordSpecificationID'] === specId);
  if (specification === undefined) return [];
  const declared = asObject(specification.json)['informationObjectTypes'];
  const objectTypes = new Set((Array.isArray(declared) ? declared : []).map((t) => String(asObject(t)['type'] ?? '')));
  // a profile names its object type in kgNodeLabel; a profile without it is named after its id (SMProfile-<type>)
  const typeOfProfile = (p: { profileId: string; json: unknown }): string => String(asObject(p.json)['kgNodeLabel'] ?? p.profileId.replace(/^SMProfile-/, ''));
  const profilesOfUseCase = new Set(profiles.filter((p) => objectTypes.has(typeOfProfile(p))).map((p) => p.profileId));
  const sourcesOfUseCase = site.sources.filter((src) => profilesOfUseCase.has(String(asObject(src.json)['profileRef'] ?? '')));
  return [...new Set(sourcesOfUseCase.map((src) => src.sourceId))].sort();
}

/** The export lane's notes file: one line per system saying how its export was pulled and how many rows it gave, so the answer can tell
 *  "not pulled" from "pulled, nothing found". A system whose pull gave no rows has no csv file, and its line says so. With no system at
 *  all there is nothing to describe, and no notes file is written: an empty notes file was read out in the answers as plant data.
 *  @returns the file's text, or undefined when no file is to be written */
export function exportNotes(recipe: RecipeLine[]): string | undefined {
  if (recipe.length === 0) return undefined;
  const noteLine = (r: RecipeLine): string => {
    const fileName = r.system.endsWith('.csv') ? r.system : `${r.system}.csv`;
    const rows = `${r.rows.toLocaleString('en')} row${r.rows === 1 ? '' : 's'}`;
    const noFile = r.rows === 0 ? ' (no file)' : '';
    return `${fileName}: ${r.search} — ${rows}${noFile}`;
  };
  return recipe.map(noteLine).join('\n') + '\n';
}

/** The period's records as they stood at one moment: a version received after `at` is left out. Both Compare lanes are built from one
 *  snapshot of the plant's records; a version that arrived while the preparation ran would otherwise reach one lane and not the other,
 *  and the two answers would give different figures for the same record.
 *  @param values  the period's records (each with the time it was received)
 *  @param at      the moment of the snapshot (ms since the epoch) */
export function* asOfPeriod<R extends { receivedAt: number }>(values: Iterable<R>, at: number): Generator<R> {
  for (const r of values) if (r.receivedAt <= at) yield r;
}
