// 0.2.22 rc8 (owner 21.11.2026: „claude for manufacturing ursprung gegen unser konzept … nicht stillschweigend … wir wollen ja auch die
// Lösung zeigen“; decisions: 1) the left lane gets the exports a user pulls — ERP, BDE, QMS by the key the user knows, plus the historian's
// machine signals under the machine's raw name; 2) a deterministic check of the answers' IDs against the Work Record; 3) the lanes are
// "Claude for Manufacturing (Export)" and "Claude for Manufacturing + UNSaC").
// The left lane: per system the records in which the key appears (as a user searches the order number in each system) — never a model join.
import { drain, drainAsync } from '@uns-explorer/views';
import { csvCell, sortByIdSteps } from './compare.ts';
import type { ExportFile } from './compare.ts';

type Entry = { informationObjectType?: string; isa95InformationObjectType?: string; object?: { class?: string; id?: string | null; sourceId?: string; subject?: string }; path?: unknown[]; data?: Record<string, unknown> };

/** one system's export: how it was searched, its rows, how many of its records the work record holds; `key` = the ERP was queried by this
 *  key (so the record must hold every row of it), absent for a period export (which holds the whole system, not the case).
 *  `asked` = how many of the rows lie in the period the work record was asked for, where that is fewer than all: the ERP queried by a key
 *  gives every row of it, the record holds the period's */
export interface RecipeLine { system: string; search: string; rows: number; inRecord: number; key?: string; asked?: number }
/** the period a work record is asked for, and per system the field that dates its records in it (a system without one is not cut);
 *  `via` = the systems whose records the work record reaches only through dated ones (the orders of a period's confirmations);
 *  `entries` = the work record's entries as the hub sent them (unchecked); read for the dated records when the export has none */
export interface RecordPeriod { from: number; to: number; timeField: ReadonlyMap<string, string>; via?: ReadonlyMap<string, readonly string[]>; entries?: readonly unknown[] }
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
 *  confirmations in between, and a person exporting from the system then gets them too; without them the export side holds fewer
 *  confirmations than the record and answers built on both miss the core fact. Only data rows — the keys stay the systems' own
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

export function userExports(systems: string[], keys: string[], now = Date.now(), pool: Iterable<SysRecord> = [], window?: { from: number; to: number }, asked?: RecordPeriod): UserExports {
  return drain(userExportSteps(systems, keys, now, pool, window, asked));
}
export const userExportsAsync = (systems: string[], keys: string[], now = Date.now(), pool: Iterable<SysRecord> = [], window?: { from: number; to: number }, asked?: RecordPeriod) =>
  drainAsync(userExportSteps(systems, keys, now, pool, window, asked));
function* userExportSteps(systems: string[], keys: string[], now: number, pool: Iterable<SysRecord>, window?: { from: number; to: number }, asked?: RecordPeriod): Generator<void, UserExports> {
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
  const inPeriod = (r: SysRecord, field: string): boolean => { const at = Date.parse(String(r.data[field] ?? '')); return asked !== undefined && at >= asked.from && at < asked.to; };
  // the values the period's rows of the systems on the way hold, order numbers among them. The ERP may book those rows under another name of
  // the machine than the key: then the export holds none, and the work record's own rows are read instead. undefined when neither side has
  // any: which records belong to the period is not known
  function* namedInPeriod(via: readonly string[]): Generator<void, Set<string> | undefined> {
    const exported = via.flatMap((v) => bySource.get(v) ?? []);
    const rows = exported.length > 0 ? exported : exportPool(asked!.entries ?? [], [], []);
    const values = new Set<string>();
    let rowsFound = false;
    for (const row of rows) {
      yield;   // for every row, also a skipped one: a long record must not hold the app
      if (!via.includes(row.sourceId)) continue;
      rowsFound = true;
      if (!inPeriod(row, asked!.timeField.get(row.sourceId)!)) continue;
      for (const value of Object.values(row.data)) if (scalar(value)) values.add(String(value));
    }
    return rowsFound ? values : undefined;
  }
  for (const src of [...systems].sort()) {
    const mine = yield* sortByIdSteps(bySource.get(src) ?? []);
    const byKey = isErp(src) || window === undefined;
    const how = byKey ? `the ERP queried by ${q(keys)}` : `the system's export of ${day(window.from)} … ${day(window.to)}`;
    const field = byKey ? asked?.timeField.get(src) : undefined;
    let due: number | undefined;
    if (asked !== undefined && field !== undefined) {
      due = 0;
      for (const r of mine) { if (inPeriod(r, field)) due++; yield; }
    } else if (byKey && asked?.via?.has(src)) {
      const values = yield* namedInPeriod(asked.via.get(src)!);
      if (values !== undefined) { due = 0; for (const r of mine) { if (values.has(r.id)) due++; yield; } }
    }
    recipe.push({ system: src, search: how, rows: mine.length, inRecord: 0, ...(byKey ? { key: q(keys) } : {}), ...(due !== undefined && due < mine.length ? { asked: due } : {}) });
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
  /** IDs that exist (on the hub, or in the files the lane was given) but are not tied to this case */
  unrelated: string[];
  /** IDs that exist neither on the hub nor in what the lane was given (made up or mistyped) */
  unknown: string[];
  /** per information object type: how many of the record's objects the answer does not name */
  missed: Record<string, { missed: number; of: number }>;
}

const ID_TOKEN = /[A-Za-z0-9][A-Za-z0-9_.:%\-]*\d[A-Za-z0-9_.:%\-]*/g;
/** the last part of a naming pattern: the word for a date, a time or a running number, or its letters (YYYYMMDD, HH, nnn) */
const NAME_PART = /[-_.](?:date|day|month|year|time|hour|minute|shift|seq|sequence|counter|number|y{4}(?:-?m{2}(?:-?d{2}(?:-?h{2})?)?)?|h{2}|n{2,})$/i;
/** the shape of an ID: its leading part up to the first digit (CH-sgm-, QMLOT-A-sgm-, RK-, INHOUSE-PLN-MTS-V) */
const prefixOf = (id: string): string => { const m = /^[^\d]*/.exec(id); return m ? m[0] : ''; };

/** the same rule for both answers: each ID in the text against the record (and the hub for the ones the record does not hold) */
/** given: which of some IDs stand in the files the lane was given — an ID a system's export names is the plant's, even when no record of its
 *  own is on the hub any more (a nonconformance report outlives the inspection lot it names).
 *  exists: true = on the hub, 'anchor' = another name of the anchor itself (the machine sgm-006 for the anchor sgm-06) */
export async function claimCheck(text: string, rec: Record<string, unknown>, exists: (id: string) => Promise<boolean | 'anchor'>, limit = 40, given?: (ids: readonly string[]) => Promise<ReadonlySet<string>>): Promise<ClaimCheck> {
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
    // nor is a naming pattern ("CH-sgm-05-date-hour-sequence"): its last part is the word for a part of the number, not a number to look up
    if (NAME_PART.test(t)) continue;
    if (asked++ >= limit) break;
    const x = await exists(t);
    (x === "anchor" ? proven : x ? unrelated : unknown).push(t);
  }
  if (given !== undefined && unknown.length > 0) {
    const real = await given(unknown);
    unrelated.push(...unknown.filter((id) => real.has(id)));
    unrelated.sort();
    unknown.splice(0, unknown.length, ...unknown.filter((id) => !real.has(id)));
  }
  // a shortened ID ("…202612251415.10") is named like one in full, so that this count agrees with the evaluation (idStated). It has to fit
  // exactly one ID of the record: a form that fits several is a range and names none
  const named = new Set(proven);
  for (const fits of shortForms(text)) {
    const fitting = [...ids.keys()].filter(fits);
    if (fitting.length === 1) named.add(fitting[0]!);
  }
  const missed: ClaimCheck['missed'] = {};
  for (const [id, type] of ids) {
    if (type === 'anchor') continue;
    const m = missed[type] ?? { missed: 0, of: 0 };
    m.of++;
    if (!named.has(id)) m.missed++;
    missed[type] = m;
  }
  return { proven: [...named].sort(), unrelated, unknown, missed };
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
// a day before its month ("22 Dec") and a time without its colon ("0855") are no counts either
const MONTH = String.raw`(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)`;
const COUNT = new RegExp(String.raw`(?<![\w.,:\-…/])(\d{1,3}(?:,\d{3})+|(?!0\d)\d+)(?![\w\-…/]|[.,:]\d|\s?%|\s${MONTH})`, 'g');
// Counts written as words — "five rejects among 71 lots", "both were accepted" — are counts too (an answer that writes them in words states
// the fact), "one" as well ("exactly one inspection lot … (accepted)") — but not the pronoun ("the one for article …", "which one"); a
// number followed by "per" / "each" / "for each" ("5 NCRs, one per rejected lot") distributes, it counts nothing of its own
const NUMBER_WORDS: Record<string, number> = { one: 1, both: 2, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
// a number word not followed by "of" ("two of the lots" names a part, not the count); "one" only when no determiner makes it a pronoun
const WORD_COUNT = new RegExp(`(?<![\\w-])(?:(?<!\\b(?:the|this|that|which|any|each|every|no|a|another) )(one)|(${Object.keys(NUMBER_WORDS).filter((w) => w !== 'one').join('|')}))(?![\\w-])(?! of\\b)`, 'gi');
const DISTRIBUTES = /^\s+(?:per|each|for each)\b/i;
// "each NCR names one rejected lot" distributes as well
const EACH_BEFORE = /\b(?:each|every)\b[^,;.|]*$/i;
// every count in t (digits and words) with its place in the whole text (off = where t starts), counts that only distribute left out
const numbersIn = (t: string, off: number) => [
  ...[...t.matchAll(COUNT)].map((m) => ({ n: Number(m[1]!.replace(/,/g, '')), i: m.index!, len: m[0].length })),
  ...[...t.matchAll(WORD_COUNT)].map((m) => ({ n: NUMBER_WORDS[(m[1] ?? m[2])!.toLowerCase()]!, i: m.index!, len: m[0].length })),
].filter((x) => !DISTRIBUTES.test(t.slice(x.i + x.len)) && !(/^one$/i.test(t.slice(x.i, x.i + x.len)) && EACH_BEFORE.test(t.slice(0, x.i)))).map((x) => ({ n: x.n, at: off + x.i, end: off + x.i + x.len }));
const nearest = (nums: { n: number; at: number; end: number }[], at: number, end: number) =>
  nums.map((x) => ({ ...x, d: x.end <= at ? at - x.end : x.at >= end ? x.at - end : 0 })).sort((a, b) => a.d - b.d || a.at - b.at)[0]?.n;
// how far before the decision word its label is looked for (one lot's own decision, "…, decision ACCEPT", "… and the result is ACCEPT")
const DECISION_LABEL_LOOKBACK = 14;
// the words that may stand between a count and its decision: "184 inspection lots on the order were rejected", "20 sent to rework"
const LINK_WORDS = String.raw`(?:inspection|in-process|first-article|lots?|on|the|this|order|run|were|was|are|is|have|been|got|sent|going|went|for|to|decided|marked|as|with|decision)`;
const NUM_BEFORE = new RegExp(String.raw`(?:^|[^\w])((?:[*_]*\s+[*_]*${LINK_WORDS})*)[*_]*\s+[*_]*$`, 'i');
const PREDICATE = /\b(?:were|was|are|is|been|got|sent|went)\b/i;
// "12 rejected parts" counts parts, not lots
const NOT_LOTS_AFTER = /^[*_]*\s+(?:parts?|pieces?|units?|samples?)\b/i;
interface DecisionCount { n: number; at: number; tied: boolean }
/** the count written together with the decision word at [at, end) of a sentence: "23 rejected", "12 of 184 lots were rejected",
 *  "REJECT: 23", "| REJECT | 23 |" — undefined when no count is written that way, or when one stands on both sides of the word */
function tiedCount(sentence: string, nums: { n: number; at: number; end: number }[], at: number, end: number): number | undefined {
  if (NOT_LOTS_AFTER.test(sentence.slice(end))) return undefined;
  let before: number | undefined;
  const i = nums.filter((x) => x.end <= at).length - 1;   // the counts stand in the order of the text
  const m = i < 0 ? null : NUM_BEFORE.exec(`#${sentence.slice(nums[i]!.end, at)}`);
  if (m !== null && m.index === 0) {
    const lead = sentence.slice(0, nums[i]!.at), part = nums[i - 1];
    const ofWhole = /\b(?:of|among)\s+(?:the\s+|all\s+)?[*_]*$/i.exec(lead);
    // "12 of 184 lots were rejected" counts 12; "four of the five rejections" speaks of 5; "of 463 lots rejected …" counts nothing yet
    if (ofWhole === null) before = nums[i]!.n;
    else if (PREDICATE.test(m[1]!)) before = part !== undefined && part.end >= ofWhole.index - 1 ? part.n : undefined;
    else if (m[1]!.trim() === '') before = nums[i]!.n;
  }
  const cell = sentence.slice(sentence.lastIndexOf('|', at - 1) + 1, at);
  const after = nums.find((x) => x.at >= end);
  const gap = after === undefined ? '' : sentence.slice(end, after.at);
  const follows = after !== undefined && (/^[*_]*(?:\s+(?:inspection\s+)?lots?)?[*_]*\s*(?:[:=]\s*|\(|\s)[*_]*$/i.test(gap) || (/^[*_]*(?:\s+(?:inspection\s+)?lots?)?[*_]*\s*\|\s*[*_]*$/i.test(gap) && !/[/,]/.test(cell))) ? after.n : undefined;
  return before !== undefined && follows !== undefined ? undefined : before ?? follows;
}
const decisionWord = (decision: string): RegExp => new RegExp(`(?<![\\w-])(?<!\\bnot )(?<!\\bnon[- ])${decision.toLowerCase().slice(0, 5)}\\w*`, 'gi');
const SENTENCE_END = /(?<=[.!?])\s+|\n/;
const isTableRow = (line: string): boolean => line.trimStart().startsWith('|');
/** the parts of an answer that speak of one thing: its sentences, and each row of a table whole — a row stays one statement also where a full
 *  stop stands in it ("| Lot FALOT-1. The sample size is 2 and the result is ACCEPT. |", QA #695) */
const statementsOf = (text: string): string[] => [...text.split(SENTENCE_END), ...text.split('\n').filter(isTableRow)];
/** every count an answer gives for a decision; tied = written together with the decision word, else only the nearest number to it */
function decisionCounts(text: string, decision: string): DecisionCount[] {
  const word = decisionWord(decision);
  const out: DecisionCount[] = [];
  let off = 0;
  for (const sentence of text.split(SENTENCE_END)) {
    const start = text.indexOf(sentence, off); off = start + sentence.length;
    const nums = numbersIn(sentence, 0).sort((a, b) => a.at - b.at);
    for (const w of sentence.matchAll(word)) {
      const at = start + w.index!, end = at + w[0].length;
      const tied = tiedCount(sentence, nums, w.index!, w.index! + w[0].length);
      if (tied !== undefined) { out.push({ n: tied, at, tied: true }); continue; }
      const clauses = [...sentence.matchAll(/[^,;]+?(?=,\s|;\s|\sand\s|$)|(?<=\sand\s)[^,;]+?(?=,\s|;\s|$)/g)];
      const own = clauses.find((c) => start + c.index! <= at && end <= start + c.index! + c[0].length);
      const inClause = own !== undefined ? nearest(numbersIn(own[0], start + own.index!), at, end) : undefined;
      // one lot's own decision ("sample size 2, decision ACCEPT") is no count: without a number in its clause it binds none from the sentence
      if (inClause === undefined && /\b(?:decision|result)(?::|\s+is|\s+was)?\s+$/i.test(text.slice(Math.max(0, at - DECISION_LABEL_LOOKBACK), at))) continue;
      const v = inClause ?? nearest(numbersIn(sentence, start), at, end);
      if (v !== undefined) out.push({ n: v, at, tied: false });
    }
  }
  return out;
}
/** whether an answer text states n as the count of a decision (ACCEPT, REJECT, REWORK, …).
 *  Why: a number that merely stands somewhere in the answer must not score as the count. The counts written together with the decision word
 *  ("23 rejected") decide, and each of them must be n; a number that is only the nearest one ("23 rejects among 463 … the reject rate")
 *  says nothing against them. Without such a count the nearest numbers decide, by the same rule.
 *  text: the answer; decision: the decision word, matched by its first five letters so ACCEPT also finds "accepted"; n: the true count */
export function decisionStated(text: string, decision: string, n: number): boolean {
  const found = decisionCounts(text, decision), ofLots = found.filter((c) => !countsParts(text, c.at));
  // where the answer counts only parts ("scrap 154, rework 12") that is all there is to go by
  const all = ofLots.length > 0 ? ofLots : found, tied = all.filter((c) => c.tied);
  const bound = tied.length > 0 ? tied : all;
  return bound.length > 0 && bound.every((c) => c.n === n);
}

/** whether the sentence around `at` counts parts, not lots: "14,310 good parts, 154 scrap parts and 0 rework" is the sum of the confirmations
 *  and says nothing about the inspection lots decided REWORK (QA #665) */
function countsParts(text: string, at: number): boolean {
  let off = 0;
  for (const sentence of text.split(SENTENCE_END)) {
    const start = text.indexOf(sentence, off); off = start + sentence.length;
    if (at >= off) continue;
    if (OF_LOTS.test(sentence)) return false;
    if (OF_PARTS.test(sentence)) return true;
    // "| Good parts: 16,201. Scrap: 175. Rework: 0. |": a sentence of a table row that names neither speaks of what its row is about (QA #696)
    const from = text.lastIndexOf('\n', at) + 1, to = text.indexOf('\n', at);
    const row = text.slice(from, to < 0 ? undefined : to);
    return isTableRow(row) && OF_PARTS.test(row) && !OF_LOTS.test(row);
  }
  return false;
}
const OF_PARTS = /\b(?:parts?|pieces?|scrap)\b/i;
const OF_LOTS = /\b(?:lots?|inspections?|NCRs?)\b/i;

const ALL_DECISIONS = ['ACCEPT', 'REJECT', 'REWORK'];
/** "7 rejected, 12 sent to rework, the rest accepted": the decision the remaining lots got, given in words instead of a number (QA #666) */
const theRest = (decision: string): RegExp => new RegExp(`\\b(?:rest|remainder|remaining|others)\\b(?:\\s+(?:ones|lots?|inspection|all|were|was|are|is|been|have|has|got))*\\s+${decision.toLowerCase().slice(0, 5)}`, 'i');
// up to this many objects an answer names one by one instead of counting them
const NAMED_ONE_BY_ONE = 3;
/** whether an answer gives the decision of each of a few lots by the lot's own id ("QMLOT-… (ACCEPT)", "QMLOT-…, decision ACCEPT"): that
 *  states the case's decisions without a count. A count of the same decision that is another number contradicts it — unless its line says
 *  that it speaks of another set of lots ("466 inspection lots in the run, 399 ACCEPT"), which the case's own lots are only a part of. */
function decisionsNamed(text: string, decision: string, ids: readonly string[], caseLots: number): boolean {
  if (ids.length === 0 || ids.length > NAMED_ONE_BY_ONE || ids.some((id) => id === '')) return false;
  const pieces = statementsOf(text);
  const denied = new RegExp(`\\b(?:not|never|no|without)\\b[^,;|]*\\b${decision.toLowerCase().slice(0, 5)}`, 'i');
  const others = ALL_DECISIONS.filter((d) => d !== decision);
  const named = (id: string) => pieces.some((p) => idStated(p, id) && decisionWord(decision).test(p) && !denied.test(p) && !others.some((d) => decisionWord(d).test(p)));
  if (!ids.every(named)) return false;
  return decisionCounts(text, decision).filter((c) => c.tied && c.n !== ids.length).every((c) => {
    const from = text.lastIndexOf('\n', c.at) + 1, to = text.indexOf('\n', c.at);
    const line = text.slice(from, to < 0 ? undefined : to);
    return lotCounts(line).some((x) => x.n !== caseLots && x.n >= c.n) || breaksDownOthers(line, caseLots);
  });
}
/** whether a line's decision counts add up to a total it states, and that total is not the case's number of lots: "the order's inspection
 *  lots count 146: 130 ACCEPT, 11 REWORK, 5 REJECT" (QA #632) */
function breaksDownOthers(line: string, caseLots: number): boolean {
  if (!/\blots?\b/i.test(line)) return false;
  // the loosely bound counts too ("1 final ACCEPT"): the sum has to come out exactly, so a wrong one denies the breakdown
  const parts = ALL_DECISIONS.flatMap((d) => decisionCounts(line, d));
  const total = parts.reduce((sum, c) => sum + c.n, 0);
  return parts.length > 1 && total !== caseLots && numbersIn(line, 0).some((x) => x.n === total);
}

/** whether an answer breaks down all lots of the case in one sentence ("152 inspection lots: 132 accepted, 11 rework and 9 rejected") with n
 *  for this decision: the counts add up to the stated number of the case's lots, so a count elsewhere in the answer speaks of a part of them
 *  (its in-process lots) or of something else (reworked parts). Another breakdown of all lots with another number contradicts it. */
function brokenDownAs(text: string, decision: string, n: number, caseLots: number): boolean {
  const given = new Set<number>();
  for (const sentence of statementsOf(text)) {
    if (!numbersIn(sentence, 0).some((x) => x.n === caseLots)) continue;
    const loose = new Map(ALL_DECISIONS.map((d) => [d, decisionCounts(sentence, d)] as const));
    const per = new Map([...loose].map(([d, counts]) => [d, counts.filter((c) => c.tied)] as const));
    // the rest of the lots given in words: their number is what the other decisions leave of all lots
    const rest = ALL_DECISIONS.filter((d) => per.get(d)!.length === 0 && theRest(d).test(sentence));
    if (rest.length === 1) {
      const told = [...per.values()].flat().reduce((sum, c) => sum + c.n, 0);
      if (told > 0 && told < caseLots) per.set(rest[0]!, [{ n: caseLots - told, at: 0, tied: true }]);
    }
    const sumOf = (counts: readonly DecisionCount[]) => counts.reduce((sum, c) => sum + c.n, 0);
    // broken down by the kind of lot too ("119 in-process ACCEPT, …, 1 first-article ACCEPT, 1 final ACCEPT", QA #696): the counts of one
    // decision add up, the loosely bound ones ("1 final ACCEPT") included — the sum over all decisions has to come out exactly either way
    const whole = [per, loose].find((m) => [...m.values()].filter((c) => c.length > 0).length > 1 && [...m.values()].reduce((sum, c) => sum + sumOf(c), 0) === caseLots);
    if (whole === undefined) continue;
    given.add(sumOf(whole.get(decision) ?? []));
  }
  return given.size === 1 && given.has(n);
}

// the counts an answer gives of lots: "463 inspection lots", "184 in-process lots", "Inspection lots: 3", "| Inspection lots | 3 |"
const LOTS_AFTER = /^[*_]*(?:\s+(?!of\b|and\b|or\b|per\b|accept|reject|rework)[A-Za-z][A-Za-z-]*){0,3}?\s+lots?\b/i;
const LOTS_BEFORE = /\blots?[*_]*\s*(?:[:=|]\s*)[*_]*$/i;
const lotCounts = (t: string): { n: number; phrase: string }[] => numbersIn(t, 0).flatMap((x) => {
  const m = LOTS_AFTER.exec(t.slice(x.end)) ?? LOTS_BEFORE.exec(t.slice(0, x.at));
  return m === null ? [] : [{ n: x.n, phrase: m.index === 0 ? m[0] : t.slice(Math.max(0, x.at - LOTS_LABEL_LOOKBACK), x.at) }];
});
// how far before "lots: 3" the kind of the lots is looked for ("Inspection lots: 3")
const LOTS_LABEL_LOOKBACK = 24;
// a small number stands in every answer by chance (a sample size, an operation, a day): up to this one it counts only beside its noun
const CHANCE_NUMBER_MAX = 20;
/** the cells of a table that stand under a column whose head matches the noun, one text per cell: "| Scrap |" above "| 2 |" */
function cellsUnder(text: string, noun: RegExp): string[] {
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const out: string[] = [];
  let head: string[] | undefined;
  for (const l of text.split('\n')) {
    if (!l.trim().startsWith('|')) { head = undefined; continue; }
    if (head === undefined) { head = cells(l); continue; }
    cells(l).forEach((c, i) => { if (noun.test(head![i] ?? '')) out.push(c); });
  }
  return out;
}
const only = (cell: string, n: number): boolean => { const xs = numbersIn(cell, 0); return xs.length === 1 && xs[0]!.n === n; };
/** "Only one of them, QMLOT-…, names this lot itself", "only one of the 30 inspection lots, QMLOT-…, names this lot" (QA #675): of the lots
 *  told, n are tied to the case's own lot */
function partThatNames(sentence: string, n: number): boolean {
  const words = Object.keys(NUMBER_WORDS).filter((w) => NUMBER_WORDS[w] === n);
  return new RegExp(`\\b(?:${[String(n), ...words].join('|')}) of (?:them|these|those|(?:the |all )?[\\d,]+ (?:[a-z-]+ ){0,2}lots)\\b`, 'i').test(sentence)
    && /\b(?:names?|cites?|carr(?:y|ies)|references?|refers? to)\b/i.test(sentence) && !/\b(?:not|never|no|none)\b/i.test(sentence);
}
/** whether an answer states n as the number of the case's lots of one kind. ids: the lots themselves — a few that are all named, with no
 *  other count of them given, are counted by that */
function lotsStated(text: string, n: number, kind: 'inspection' | 'material', ids: readonly string[]): boolean {
  if (n > CHANCE_NUMBER_MAX) return states(text, n);
  const ofKind = text.split(SENTENCE_END).flatMap((p) => {
    const inspection = /\binspection lots?\b/i.test(p);
    return lotCounts(p).filter((c) => (kind === 'inspection' ? /inspection/i.test(c.phrase) || (inspection && !/material/i.test(c.phrase)) : !/inspection/i.test(c.phrase)));
  });
  if (ofKind.some((c) => c.n === n)) return true;
  if (cellsUnder(text, kind === 'inspection' ? /inspection lots?/i : /^(?!.*inspection).*\blots?\b/i).some((c) => only(c, n))) return true;
  if (ids.length === n && n <= NAMED_ONE_BY_ONE && text.split(SENTENCE_END).some((p) => partThatNames(p, n) && ids.every((id) => id !== '' && idStated(p, id)))) return true;
  return ofKind.length === 0 && ids.length === n && n <= NAMED_ONE_BY_ONE && ids.every((id) => id !== '' && idStated(text, id));
}
/** whether an answer states n parts: a small number only as the one nearest to their noun in a sentence or row, or in their column */
const partsStated = (text: string, n: number, noun: RegExp): boolean =>
  n > CHANCE_NUMBER_MAX ? states(text, n) : text.split(SENTENCE_END).some((p) => [...p.matchAll(new RegExp(noun.source, 'gi'))].some((w) => nearest(numbersIn(p, 0), w.index!, w.index! + w[0].length) === n)) || cellsUnder(text, noun).some((c) => only(c, n));

/** owner 22.11.2026 („die bewertung der antwort unten ist sinnfrei“): instead of counting calls and seconds, the core facts of the case —
 *  taken from the ISA-95 work record by the same rule for both answers — and whether each answer states them. machineOf: a raw machine name
 *  → its model element (or undefined); namesOf: an element → every name the record and the model give it */
export function factCheck(text: string, rec: Record<string, unknown>, machineOf: (raw: string) => string | undefined): FactCheck {
  return drain(factCheckSteps(text, rec, machineOf));
}
/** the same facts, with the event loop let through between slices of work: every value of every entry is looked up as a machine, so the
 *  check of both answers against a record of ~9,000 entries held the app's window for the whole of it */
export const factCheckAsync = (text: string, rec: Record<string, unknown>, machineOf: (raw: string) => string | undefined): Promise<FactCheck> => drainAsync(factCheckSteps(text, rec, machineOf));
// the passes that read every value of the entries yield after each entry; drainAsync decides when a slice is long enough
function* factCheckSteps(text: string, rec: Record<string, unknown>, machineOf: (raw: string) => string | undefined): Generator<void, FactCheck> {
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
  const ring: Entry[] = [];
  for (const e of all) { if (e !== anchorEntry && idOf(e) !== anchorId && (namesAnchor(e) || named.has(idOf(e)))) ring.push(e); yield; }
  const ringIds = new Set(ring.map(idOf));
  const entries = [...ring];
  for (const e of all) { if (e.informationObjectType === 'OperationsEvent' && !ring.includes(e) && strings(e).some((v) => ringIds.has(v) || v === anchorId)) entries.push(e); yield; }
  // the machines that actually ran: the machine fields of the confirmations and responses, resolved by the model
  const ran = new Map<string, Set<string>>();
  for (const e of entries) {
    yield;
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
  // "probably sgm-01, but no system states it" guesses the machine, it does not state it (QA #641)
  const guessed = new Set<string>();
  for (const m of text.matchAll(/\b(?:probably|presumably|(?:most|very) likely|vermutlich|wahrscheinlich)[\s*_`]+([A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*\d[A-Za-z0-9]*)/gi)) { const el = machineOf(m[1]!); if (el !== undefined) guessed.add(el); }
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
    for (const e of conf) { const at = timeOf(e); if (newest === undefined || at > newestAt) { newest = e; newestAt = at; } yield; }
    // the production order, not a job order id (own breakdown run 24.11.: the job order "CO-….10" was expected, an answer naming the order
    // CO-… scored ✗); an answer naming the job order of that order counts too
    const orderVals = (e: Entry | undefined) => Object.entries(e?.data ?? {}).filter(([k, v]) => /production_order|order_no|work_order/i.test(k) && typeof v === 'string' && v !== '').map(([, v]) => v as string);
    // a job order id is "<production order>.<operation>": the production order is the value without that suffix
    const productionOrderOf = (vals: string[]) => vals.find((v) => !/\.\d+$/.test(v)) ?? vals[0]?.replace(/\.\d+$/, '');
    // the question asks for the running order: a job order whose status the ERP gives as running is it — taken only when all running job
    // orders belong to one production order; otherwise (none running, or several orders) the newest confirmation's order stands
    const RUNNING_STATUS = /^(running|in[ _-]?progress|started|active)$/i;
    const isRunning = (job: Entry) => Object.entries(job.data ?? {}).some(([field, value]) => /status/i.test(field) && typeof value === 'string' && RUNNING_STATUS.test(value.trim()));
    // the record gives a job order's status as of now, the question looks at the time up to the stop: an order that started after the
    // question's period is not the one the machine stopped on (QA journey v0.3.5: stop 16:14, the next order started 16:45)
    const periodEnd = Date.parse(String((rec['isa95'] as { EffectiveEndDate?: unknown } | undefined)?.EffectiveEndDate ?? ''));
    const startedLater = (job: Entry) => Object.entries(job.data ?? {}).some(([field, value]) => /start/i.test(field) && typeof value === 'string' && Date.parse(value) >= periodEnd);
    const runningJobs = entries.filter((job) => job.informationObjectType === 'JobOrder' && isRunning(job) && !startedLater(job));
    const runningOrders = new Set(runningJobs.map((job) => productionOrderOf(orderVals(job))).filter((o): o is string => o !== undefined));
    const runningJob = runningOrders.size === 1 ? runningJobs[0] : undefined;
    const vals = orderVals(runningJob ?? newest);
    const order = productionOrderOf(vals);
    // the newest entry of a record whose walk stopped is not the last order — what came after the cut is missing (K1 night 2 review: 0
    // confirmations came, the September job order was scored as "its last order" of a machine that ran until the stop); a job order the ERP
    // gives as Running is the running order however far the walk came
    const byArticle = order !== undefined && runningJob !== undefined && runningOrderByArticle(text, order, yield* ordersByArticle(all, (e) => productionOrderOf(orderVals(e))));
    if (order !== undefined && (runningJob !== undefined || !cut)) facts.push({ label: runningJob !== undefined ? 'its running order' : 'its last order', expect: order, hit: idStated(text, order) || vals.some((v) => v !== order && idStated(text, v)) || byArticle });
    ran.clear();
  }
  for (const [el, names] of ran) facts.push({ label: 'machine that actually ran', expect: [...names].join(' = '), hit: (said.has(el) || [...names].some((n) => low.includes(n.toLowerCase()))) && !guessed.has(el) });
  // the case's single lot, order and job order (an NCR's lot and order, a lot's order and job order): named by its number when the case has
  // exactly one of that type (own runs 24.11.: the NCR question scored only the machine and the NCR, not the lot and order it asks for)
  for (const [type, label] of [['MaterialLot', 'its material lot'], ['ProductionOrder', 'its production order'], ['JobOrder', 'its job order']] as const) {
    // an 8D asks for machines, lots and inspection lots — the order's job order is no fact of it (own 8D run 24.11.)
    if (anchorOf.type === type || onMachine || (anchorOf.type === 'ProductionOrder' && type === 'JobOrder')) continue;
    const one = entries.filter((e) => e.informationObjectType === type);
    if (one.length === 1 && idOf(one[0]!) !== '') facts.push({ label, expect: idOf(one[0]!), hit: idStated(text, idOf(one[0]!)) });
  }
  const count = (re: RegExp) => entries.filter((e) => re.test(e.informationObjectType ?? '')).length;
  const idsOfType = (type: string) => entries.filter((e) => e.informationObjectType === type).map(idOf);
  const lots = count(/^MaterialLot$/), ils = count(/^InspectionLot$/);
  if (lots > 1 && !cut && !short.has('MaterialLot')) facts.push({ label: 'number of material lots', expect: lots.toLocaleString('en'), hit: lotsStated(text, lots, 'material', idsOfType('MaterialLot')) });
  if (ils > 0 && !cut && !short.has('InspectionLot')) facts.push({ label: 'number of inspection lots', expect: ils.toLocaleString('en'), hit: lotsStated(text, ils, 'inspection', idsOfType('InspectionLot')) });
  // the decisions of the inspection lots, counted
  const dec = new Map<string, string[]>();
  for (const e of entries) {
    if (e.informationObjectType === 'InspectionLot') for (const v of Object.values(e.data ?? {})) if (typeof v === 'string' && DECISION.test(v)) {
      const d = v.toUpperCase().replace(/ED$/, ''), ids = dec.get(d);
      // added to the decision's list in place: a new list per lot took ~150 ms for 9,000 lots
      if (ids === undefined) dec.set(d, [idOf(e)]); else ids.push(idOf(e));
      break;
    }
    yield;
  }
  for (const [d, ids] of [...dec].sort()) if (ils > 0 && !cut && !short.has('InspectionLot')) facts.push({ label: `inspection lots decided ${d}`, expect: String(ids.length), hit: decisionStated(text, d, ids.length) || decisionsNamed(text, d, ids, ils) || brokenDownAs(text, d, ids.length, ils) });
  // good and scrap of the confirmations, summed
  function* sum(re: RegExp): Generator<void, number | undefined> { let s = 0, any = false; for (const e of entries) { if (/Confirmation/i.test(e.informationObjectType ?? '')) for (const [k, v] of Object.entries(e.data ?? {})) if (re.test(k) && typeof v === 'number') { s += v; any = true; } yield; } return any ? s : undefined; }
  const good = yield* sum(/^good_?qty$|^yield_?qty$/i), scrap = yield* sum(/^scrap_?qty$/i);
  const confShort = [...short].some((c) => /Confirmation/i.test(c));
  if (good !== undefined && good > 0 && !onMachine && !cut && !confShort) facts.push({ label: 'good parts confirmed', expect: good.toLocaleString('en'), hit: partsStated(text, good, /\bgood\b|\byield/i) });
  if (scrap !== undefined && scrap > 0 && !onMachine && !cut && !confShort) facts.push({ label: 'scrap confirmed', expect: scrap.toLocaleString('en'), hit: partsStated(text, scrap, /\bscrap/i) });
  // UNS-as-Code 0.7.10: the case's nonconformance reports (ISA-95 OperationsEvent, RECORDS the inspection lot) — each one named by its
  // number; more than three counted (owner 22.11.2026: „er findet immer noch keinen NCR“)
  const ncrEntries = entries.filter((e) => e.informationObjectType === 'OperationsEvent' && typeof e.object?.id === 'string');
  const ncrs = ncrEntries.map((e) => raw(e.object!.id!));
  // an NCR is also named by the record it records: a value of the NCR that is the id of another entry of the case (its inspection lot)
  const caseIds = new Set(entries.map(idOf).filter((x) => x !== ''));
  const recordedBy = (e: Entry) => strings(e).map(raw).filter((v) => v !== idOf(e) && caseIds.has(v));
  if (cut || short.has('OperationsEvent')) { /* not whole: no NCR fact */ } else if (ncrs.length > 0 && ncrs.length <= 3) for (const e of ncrEntries) facts.push({ label: 'nonconformance report (NCR)', expect: idOf(e), hit: ncrStated(text, idOf(e), recordedBy(e)) });
  // more than three: the count and "NCR" (or "nonconformance reports", QA #666) in the same sentence or table cell, and that sentence neither denies it nor only supposes it (own
  // 8D runs 23.11.: "… and 6 rejected. … There is no NCR" and "An NCR would be raised from the 10 rejected …" scored the fact)
  else if (ncrs.length > 3) {
    const pieces = text.split(/[.!?](?=\s)|\n|\|/);
    const hit = pieces.some((p) => NCR_WORD.test(p) && states(p, ncrs.length) && !/\b(no|not|none|without|would|could|should|if|kein\w*)\b/i.test(p));
    facts.push({ label: 'nonconformance reports (NCR)', expect: ncrs.length.toLocaleString('en'), hit });
  }
  return { facts, hits: facts.filter((f) => f.hit).length };
}
/** where the work record holds fewer records of a system than the ERP gives for the case's key, the record is not whole for that system:
 *  said per ISA-95 type of those records, in the words factCheck reads as "not whole", so that type gives no count to score (an answer cannot
 *  state a fact the record does not hold). Only systems queried by the key are compared (`RecipeLine.key`). */
export function keyShortfall(rec: Record<string, unknown>, recipe: readonly RecipeLine[]): string[] {
  const entries = entriesOf(rec);
  const held = idsPerSystem(entries);
  const notes: string[] = [];
  for (const line of recipe) {
    const key = line.key;
    if (key === undefined) continue;
    const heldCount = held.get(line.system)?.size ?? 0;
    // a record asked for a period holds the rows of that period; the ERP's later and earlier ones are not missing from it
    const due = line.asked ?? line.rows;
    if (heldCount >= due) continue;
    const mine = entries.filter((e) => e.object?.sourceId === line.system);
    // the ISA-95 types of those entries, as factCheck names them in "not all entries came: <Type>:" (a type name is one word of letters)
    const types = [...new Set(mine.map((e) => e.informationObjectType ?? '').filter((type) => /^[A-Za-z]+$/.test(type)))];
    if (types.length === 0) notes.push(`the work record holds none of the ${due} records ${line.system} gives for ${key}${line.asked !== undefined ? ' in its period' : ''}`);
    for (const type of types) notes.push(`not all entries came: ${type}: the work record holds ${heldCount} of the ${due} records ${line.system} gives for ${key}${line.asked !== undefined ? ' in its period' : ''}`);
  }
  return notes;
}
/** the distinct record ids the work record holds per source system */
function idsPerSystem(entries: readonly Entry[]): Map<string, Set<string>> {
  const ids = new Map<string, Set<string>>();
  for (const e of entries) {
    const src = e.object?.sourceId;
    if (src === undefined) continue;
    // a record is its id; an entry without one (UNSaC gives null when the record carries none) is its hub subject — never all of them one
    // record, which would count a whole system as 1 and call the record short of the ERP
    const key = e.object?.id ?? e.object?.subject;
    if (key === undefined || key === null) continue;
    const set = ids.get(src) ?? new Set<string>();
    set.add(key);
    ids.set(src, set);
  }
  return ids;
}
/** the recipe with each system's count in the work record — the "the record holds" column of the evaluation, so a record short of an
 *  export is seen next to it */
export function withRecordCounts(recipe: readonly RecipeLine[], rec: Record<string, unknown>): RecipeLine[] {
  const ids = idsPerSystem(entriesOf(rec));
  return recipe.map((r) => ({ ...r, inRecord: ids.get(r.system)?.size ?? 0 }));
}
/** the record with keyShortfall's notes added (the record itself unchanged; the same record when nothing is short) */
export function withKeyShortfall(rec: Record<string, unknown>, recipe: readonly RecipeLine[]): Record<string, unknown> {
  const extra = keyShortfall(rec, recipe);
  return extra.length === 0 ? rec : { ...rec, notes: [...(Array.isArray(rec['notes']) ? rec['notes'] : []), ...extra] };
}
/** an NCR named: by its number, or by a record it records (its inspection lot) in a sentence or table cell that speaks of an NCR and
 *  neither denies nor only supposes it ("there is no NCR for …", "an NCR would be raised") */
const NCR_WORD = /\bNCRs?\b|nonconformance/i;
const DENIES = /\b(no|not|none|without|would|could|should)\b/i;
/** whether the answer names the NCR `id`: by its number, or through a record the NCR records (`recorded`, e.g. its inspection lot) in a
 *  piece of text that speaks of an NCR without denying or only supposing it — so a scored NCR fact is a statement, not a mention */
export function ncrStated(text: string, id: string, recorded: readonly string[] = []): boolean {
  if (idStated(text, id)) return true;
  const pieces = text.split(/\n|\||(?<=[.!?])\s/);
  return pieces.some((piece) => NCR_WORD.test(piece) && !DENIES.test(piece) && recorded.some((r) => idStated(piece, r)));
}
// the field that names the article an order makes (article_ref, article_no) — not its text or its group
const ARTICLE_FIELD = /^article(?:_?(?:ref|no|id|number))?$/i;
/** the articles the record's entries name, each with the orders that make it; yields after each entry */
function* ordersByArticle(entries: readonly Entry[], orderOf: (e: Entry) => string | undefined): Generator<void, Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const e of entries) {
    yield;
    const article = Object.entries(e.data ?? {}).find(([k, v]) => ARTICLE_FIELD.test(k) && typeof v === 'string' && v !== '')?.[1] as string | undefined;
    const order = article === undefined ? undefined : orderOf(e);
    if (article === undefined || order === undefined) continue;
    const orders = out.get(article) ?? new Set<string>();
    orders.add(order); out.set(article, orders);
  }
  return out;
}
// an answer leaves out the prefix a system puts before the article's number: at least this many characters of its end name the article
const ARTICLE_END_MIN = 6;
const namesArticle = (token: string, article: string): boolean =>
  token === article || (token.length >= ARTICLE_END_MIN && /\d/.test(token) && article.endsWith(token) && /[^A-Za-z0-9]/.test(article.charAt(article.length - token.length - 1)));
/** whether an answer names the running order by the article it makes ("the new order is for article 14-1300-036. It has status Running").
 *  Why: people name an order by its article as well as by its number. The article names the order only when no other order of the record makes
 *  it; the sentence must speak of an order and of no other article, and it, or the next one that goes on about it ("It …"), must say that
 *  the order is running */
function runningOrderByArticle(text: string, order: string, articles: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const sentences = text.split(SENTENCE_END);
  return sentences.some((sentence, i) => {
    if (!/\border\b/i.test(sentence)) return false;
    const tokens = [...sentence.matchAll(/[A-Za-z0-9_][A-Za-z0-9_.\-]*[A-Za-z0-9]/g)].map((m) => m[0]);
    const said = [...articles].filter(([article]) => tokens.some((t) => namesArticle(t, article)));
    if (said.length !== 1 || said[0]![1].size !== 1 || !said[0]![1].has(order)) return false;
    const next = sentences[i + 1] ?? '';
    const about = /^It\b/.test(next) ? `${sentence} ${next}` : sentence;
    return /\brunning\b/i.test(about) && !DENIES.test(about);
  });
}
/** an ID as an answer writes it: in full, or in a short form (shortForms) */
export function idStated(text: string, id: string): boolean {
  return text.includes(id) || shortForms(text).some((fits) => fits(id));
}
/** characters of an ID that must stand in a short form of start and end (or in the stem of an end piece), so that none fits by chance */
const SHORT_FORM_MIN = 6;
/** characters an end piece alone must have */
const END_PIECE_MIN = 3;
/** The short forms of IDs in a text, each as the test whether it fits an ID. The text is read once, a record holds thousands of IDs. */
function shortForms(text: string): ((id: string) => boolean)[] {
  const forms: ((id: string) => boolean)[] = [];
  // start and end with … between them (NCR-AUTO-QMLOT-P-…T1947): answers shorten the long numbers of nonconformance reports so
  for (const m of text.matchAll(/([A-Za-z0-9][A-Za-z0-9_.:\-]*)(?:…|\.\.\.)([A-Za-z0-9_.:\-]*[A-Za-z0-9])/g)) {
    // the end piece without the punctuation the shortening put in front of it (…-1947 for …T1947)
    const start = m[1]!, end = m[2]!.replace(/^[^A-Za-z0-9]+/, '');
    const written = start.length + end.length;
    if (written >= SHORT_FORM_MIN) forms.push((id) => id.startsWith(start) && id.endsWith(end) && written < id.length);
  }
  // a series: the first ID in full, the next ones by their end only ("NCR-…-26T1357, …T1549, …T1740"; rc5 8D run 26.11.2026) — an end piece
  // states the ID when everything before that end, the ID's stem, stands in full in the same answer
  for (const m of text.matchAll(/(?:^|[\s(\[,;:/])(?:…|\.\.\.)([A-Za-z0-9_.:\-]*[A-Za-z0-9])/g)) {
    const end = m[1]!.replace(/^[^A-Za-z0-9]+/, '');
    if (end.length >= END_PIECE_MIN) forms.push((id) => id.endsWith(end) && id.length - end.length >= SHORT_FORM_MIN && text.includes(id.slice(0, id.length - end.length)));
  }
  // a list after a head ID: "<full ID>, T1738 and T1821" (the next ones by their end, without …) or "NCR-AUTO-…T1723, …T1738 and …T1821"
  // (already the head shortened, the stem nowhere in full; K1 night 2 QA review of f482887: both answers named three NCRs so, two were
  // scored ✗). An item states the ID when it is the ID's end (with a digit, three characters or more) and the list's head belongs to the
  // same stem: the head in full starts with it, or the head's shortened start is the stem's start (six characters or more)
  for (const m of text.matchAll(SERIES)) {
    const head = m[1]!;
    const cut = /^(.*?)(?:…|\.\.\.)/.exec(head)?.[1];
    for (const raw of m[2]!.split(SERIES_SEP)) {
      const end = raw.replace(/^(?:…|\.\.\.)/, '').replace(/^[^A-Za-z0-9]+/, '');
      if (end.length < END_PIECE_MIN || !/\d/.test(end)) continue;
      forms.push((id) => {
        if (!id.endsWith(end) || end.length >= id.length) return false;
        const stem = id.slice(0, id.length - end.length);
        return cut === undefined ? head.startsWith(stem) && stem.length >= SHORT_FORM_MIN : cut.length >= SHORT_FORM_MIN && stem.startsWith(cut);
      });
    }
  }
  return forms;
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

/** Which field dates a system's records in a period, by the work record specification: `times` names it per information object type
 *  (the hub reads the period of a work record by the same field). A system whose type has none is not cut by a period.
 *  @returns source id → field name; empty when the specification is unknown or dates nothing */
export function recordTimeFields(site: RecordSite, profiles: { profileId: string; json: unknown }[], specId: string): Map<string, string> {
  const times = asObject(recordSpec(site, specId)['times']);
  const fields = new Map<string, string>();
  for (const [sourceId, cls] of classOfSources(site, profiles)) { const field = times[cls]; if (typeof field === 'string') fields.set(sourceId, field); }
  return fields;
}
/** Which systems' records a work record reaches only through dated ones, by the specification's `via` ("the orders the confirmations of the
 *  period were for"): it holds the ones those name, while the ERP queried by the key gives every one there ever was.
 *  @returns source id → the dated sources on the way; empty when the specification is unknown or names none */
export function recordViaSources(site: RecordSite, profiles: { profileId: string; json: unknown }[], specId: string): Map<string, string[]> {
  const spec = recordSpec(site, specId), dated = recordTimeFields(site, profiles, specId), classes = classOfSources(site, profiles);
  const via = new Map<string, string[]>();
  for (const type of Array.isArray(spec['informationObjectTypes']) ? spec['informationObjectTypes'].map(asObject) : []) {
    // the class right before the type decides: its records are the ones that name it
    const last = Array.isArray(type['via']) ? type['via'].at(-1) : undefined;
    const on = [...classes].filter(([id, cls]) => cls === last && dated.has(id)).map(([id]) => id);
    if (on.length > 0) for (const [id, cls] of classes) if (cls === type['type'] && !dated.has(id)) via.set(id, on);
  }
  return via;
}
interface RecordSite { files: { path: string; json: unknown }[]; sources: { sourceId: string; json: unknown }[] }
const asObject = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {});
const recordSpec = (site: RecordSite, specId: string) => asObject(site.files.find((f) => asObject(f.json)['workRecordSpecificationID'] === specId)?.json);
/** the class of each source's records, by its profile */
const classOfSources = (site: RecordSite, profiles: { profileId: string; json: unknown }[]): Map<string, string> => new Map(site.sources.flatMap((src) => {
  const profile = profiles.find((p) => p.profileId === asObject(src.json)['profileRef']);
  return profile === undefined ? [] : [[src.sourceId, String(asObject(profile.json)['kgNodeLabel'] ?? profile.profileId.replace(/^SMProfile-/, ''))] as const];
}));

/** how a system's export for a site question is told: no key is searched, but the export is what the Explorer read from the hub — the newest
 *  records of the system (the connector's limit), and for the systems of the report's period every record since its start. It was called
 *  "the whole export", while the same system came with 18,507 rows in one question and 30,434 in the next (QA #698).
 *  @param since  where the period starts (ISO), for a system read over it */
export const siteExportSearch = (since?: string): string => `every record the Explorer read of the system (its newest records${since !== undefined ? `, and all since ${since.slice(0, 16)}Z` : ''}), no key searched`;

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
