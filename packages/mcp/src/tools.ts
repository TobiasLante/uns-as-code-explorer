// @uns-explorer/mcp — the read-only tools of the UNS-as-Code context (feat/mcp, brief ~/explorer-notes/BRIEF-MCP-20261117.md, lead opt-b3).
// Built on what the Explorer already reads: machineJoins / identityOf / elementIdOf (views, model-git), followRecord (views), the model's
// files. No second join logic. Nothing here writes — not to a broker, a system or the repository.
// Every answer says what it rests on (claims: file + ISA-95 relation + basis) and what the model cannot answer (unknown + reason).
import { linksOf } from '@uns-explorer/relations';
import type { Instance, JsonObject, Model, ModelFile, Site } from '@uns-explorer/model-git';
import { alternativesOf, elementIdOf, instanceAt } from '@uns-explorer/model-git';
import type { Session } from '@uns-explorer/session';
import { codeListCounts, drain, drainAsync, equipmentFields, followSteps, identityOf, joinFields, machineJoinSteps, recordVersions } from '@uns-explorer/views';
import type { FollowStep, IdentityName } from '@uns-explorer/views';
type BusinessRecord = NonNullable<ReturnType<NonNullable<ReturnType<Session['records']>>['get']>>;
import type { ActiveLimits, GapsPort, MachineSignals, ModelGaps, PlanCheck, Answer, Band, Claim, EdgeCheck, Element, ElementSource, FillPort, WindowPort, WindowResult, SignalsPort, WindowSignal, RecordPort, FollowStepOut, HistoryPort, JoinedRecords, ModelRef, ModelSources, OrderContext, OrderStep, RecordHistory, RecordRef, RecordVersion, ResolvedName, Unknown, UnsContext } from './types.ts';

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const CONTRACT = 'standard/contract.json';
/** F16 (owner 20.11.2026: „die Liste ausgeben, nicht nur die Anzahl“): the keys of records matched by value or reference, at most 500, the rest counted */
const keys = (ids: string[]): { ids: string[]; more?: number } => { const s = [...ids].sort(); return s.length > 500 ? { ids: s.slice(0, 500), more: s.length - 500 } : { ids: s }; };

/** "plan" for REQUIRES_* / SPECIFIES_*, "actual" for ACTUAL_* */
const stageOf = (type: string): Claim['stage'] => (/^ACTUAL_/.test(type) ? 'actual' : /^(REQUIRES|SPECIFIES)_/.test(type) ? 'plan' : undefined);
const withStage = (c: Omit<Claim, 'stage'>, type: string): Claim => { const s = stageOf(type); return s ? { ...c, stage: s } : c; };

interface Edge { type: string; from: string; to: string[] }

/** F4 (0.7.2-j): how far the server has read the broker — scanning (done of streams) or done; undefined without a broker (a replay) */
export type LoadingPort = () => { state: 'scanning'; done: number; streams: number } | { state: 'done' } | undefined;

/** 0.2.21 F8 (live run 19.11.2026: order_context and context_block "Request timed out" — Claude Code gives an MCP request 60 s, the fill read
 *  four sources one after the other, each up to 60 s): how long a record answer waits for its fill; what is not read by then goes on loading
 *  and is named as an unknown */
export const FILL_BUDGET_MS = 25000;
/** how long one work record is kept for the same spec, anchor and window (own 8D run 23.11.2026: 32 pages fetched again per call) */
export const RECORD_KEEP_MS = 10 * 60 * 1000;
/** the pauses before a work record query that failed on the hub's moment is asked again (QA review rc2) */
export const RECORD_RETRY_MS = [2000, 5000];
/** why a query of UNSaC gave nothing, in words a person reads: a query UNSaC did not answer in time (the connector's timedOut) is a busy
 *  hub, not a missing UNSaC (QA review 0.3.1: "not available on this broker (timeout)" stood in the preparation line while UNSaC was there)
 *  @param reply  the connector's reply ({ unavailable, timedOut? })
 *  @param what   the query, e.g. "the work record query"
 *  @param needs  what a broker needs to answer it, e.g. "UNSaC with unsac.query.record" */
export function unansweredWhy(reply: { unavailable?: unknown; timedOut?: unknown }, what: string, needs: string): string {
  if (reply.timedOut === true) return `UNS-as-Code did not answer ${what} in time (${String(reply.unavailable)}) — the hub was busy`;
  return `${what} is not available on this broker (${String(reply.unavailable)}) — it needs ${needs}`;
}
/** a work record answer that failed on the hub's moment, not on the request: UNSaC's walk timed out on the hub, or a gate was busy */
export const transientRecordError = (y: Record<string, unknown>): boolean => {
  const why = String(y['why'] ?? '');
  return (y['error'] === 'failed' && /timeout|timed out/i.test(why)) || y['error'] === 'busy' || (y['error'] === 'gate' && /no answer within|failed on the way/i.test(why));
};
/** S4: how long machine_signals with `at` reads histories one by one when UNSaC's signals query is not there */
export const AT_BUDGET_MS = 20000;
/** Scan budget a new window query asks UNSaC for: the longest it allows (120 s). The NATS connector's WINDOW_TIMEOUT_MS must stay longer than this. Needs UNSaC 0.8.1 or later. */
export const WINDOW_BUDGET_MS = 120000;

/** 0.2.21 F9 (owner 19.11.2026: „Erst abfragen, wenn alles vom Broker geladen ist. Sonst springen die Zahlen wie 80 auf 88.“): an answer whose
 *  fill left a source still loading gives no records and no counts — only which sources are still loading; a cut source ("read x of y",
 *  the newest) is said and the answer stays */
export function withLoading<T>(a: Answer<T>, more: Unknown[]): Answer<T> {
  const unknown = [...a.unknown, ...more];
  const late = more.filter((u) => / is still loading from the broker/.test(u.reason)).map((u) => u.reason.split(' is still loading')[0]!);
  if (late.length === 0) return more.length === 0 ? a : { ...a, unknown };
  return { ...a, result: { loading: { sources: late } } as unknown as T, claims: [], unknown };
}

/** 0.2.21 F10: the commits of a model file up to the loaded version, newest first, each with the file's text there (ModelRepo.history) */
export type ModelHistoryPort = (path: string, max: number) => Promise<{ commit: string; date: string; text: string }[]>;

/** an order's context and the records it holds per class (countCheck counts them against UNSaC's window query) */
type OrderContextHeld = { answer: Answer<OrderContext>; held?: Map<string, BusinessRecord[]> };
/** the session's record index, as the tools read it */
type RecordIndex = NonNullable<ReturnType<Session['records']>>;
/** the order all() gives: by source, then id. A tool reading only some sources keeps that order, so its answer lists records exactly as it
 *  did when it read every record — the same answer, the same first ids when a list is cut */
function byIndexOrder(a: BusinessRecord, b: BusinessRecord): number {
  if (a.sourceId !== b.sourceId) return a.sourceId < b.sourceId ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}
/** how many records a long pass reads before it lets the event loop through, so the app's window stays responsive */
const RECORDS_PER_BREATH = 5000;
/** the records of the sources `take` accepts (by source id and contract label), in the index's order. A tool that needs a few classes reads
 *  only their sources instead of copying and filtering every record of the session, which held the app's main process for about a second on a
 *  hub with ~250 k records. An index without ofSources (a stand-in in a test) is read whole and filtered the same way. */
function recordsOf(idx: RecordIndex, take: (sourceId: string, label: string | undefined) => boolean): BusinessRecord[] {
  if (idx.ofSources === undefined) return idx.all().filter((r) => take(r.sourceId, r.label));
  return [...idx.ofSources(take)].sort(byIndexOrder);
}
/** the same as recordsOf, keeping only the records `keep` accepts, with the event loop let through every RECORDS_PER_BREATH records */
async function recordsOfStepped(idx: RecordIndex, take: (sourceId: string, label: string | undefined) => boolean, keep: (r: BusinessRecord) => boolean): Promise<BusinessRecord[]> {
  if (idx.ofSources === undefined) return idx.all().filter((r) => take(r.sourceId, r.label) && keep(r));
  const kept: BusinessRecord[] = [];
  let read = 0;
  for (const r of idx.ofSources(take)) {
    if (keep(r)) kept.push(r);
    if (++read % RECORDS_PER_BREATH === 0) await new Promise<void>((ok) => setImmediate(ok));
  }
  return kept.sort(byIndexOrder);
}

/** builds the context the MCP tools answer from: it reads the session's current model and site, and uses the optional ports (history, loading,
 *  fill, window, signals, record …) for live data, so a tool works the same on a replay without a broker as on a live run */
export function createUnsContext(session: Session, ref: ModelRef, opts: { history?: HistoryPort; loading?: LoadingPort; fill?: FillPort; fillBudgetMs?: number; modelHistory?: ModelHistoryPort; gaps?: GapsPort; window?: WindowPort; signals?: SignalsPort; record?: RecordPort } = {}): UnsContext {
  const cur = () => {
    const m = session.model();
    const site = m?.model.sites.find((x) => x.name === m.site);
    return m && site ? { model: m.model, site, siteName: m.site } : undefined;
  };
  const answer = <T>(result: T | undefined, claims: Claim[], unknown: Unknown[]): Answer<T> => ({ ...(result !== undefined ? { result } : {}), claims, unknown, model: ref });
  const noModel = <T>(): Answer<T> => answer<T>(undefined, [], [{ question: 'which model', reason: 'the session has no model' }]);

  // the contract: nodes (label → profile, parentType) and edges
  const contract = (model: Model) => {
    const j = model.contract?.json;
    const nodes = isObj(j?.['nodes']) ? j['nodes'] : {};
    const edges: Edge[] = (Array.isArray(j?.['edges']) ? j['edges'] : []).flatMap((e) => isObj(e) && typeof e['type'] === 'string' && typeof e['from'] === 'string'
      ? [{ type: e['type'], from: e['from'], to: (Array.isArray(e['to']) ? e['to'] : []).filter((x): x is string => typeof x === 'string') }] : []);
    // the first node of each profile, looked up once per contract (asked for every step of a follow)
    const firstByProfile = new Map<unknown, string>();
    for (const [label, n] of Object.entries(nodes)) if (isObj(n) && !firstByProfile.has(n['profile'])) firstByProfile.set(n['profile'], label);
    const labelOf = (profileId: string | undefined) => firstByProfile.get(profileId);
    // a node and its parentType chain, the node first
    const chain = (label: string | undefined): string[] => {
      const out: string[] = [];
      for (let l = label; l !== undefined && !out.includes(l) && out.length < 10;) { out.push(l); const n = nodes[l]; l = isObj(n) ? str(n['parentType']) : undefined; }
      return out;
    };
    return { json: j, edges, labelOf, chain };
  };

  // a name of the data → the instance: id, code, ERP name, alias, OPC UA name (identityOf); a mirror (mirrorOf) stands for its machine
  // 0.3.0 (QA journey on v0.3.0-rc4: the app froze 24 s when the breakdown answers of rockwell-01 were checked — factCheck asks for the
  // machine of every text value of a work record's 7,577 entries, ~100 k distinct names that are no machine, and each walked every
  // instance's identity, its files and sources): every name the model gives a machine is read once per model and site into a table, a
  // name is looked up in it. The machines a name names keep the instances' order, each with its first way (identityOf's order).
  type NameTable = { byName: Map<string, { inst: Instance; via: IdentityName['via'] }[]>; byId: Map<string, Instance>; mirrorOf: Map<string, string | undefined>; display: { label: string; low: string }[]; hits: Map<string, { inst: Instance; via: ResolvedName['via']; file: string }>; elements: Map<string, string | undefined> };
  const nameTables = new WeakMap<Model, Map<string, NameTable>>();
  const nameTable = (c: NonNullable<ReturnType<typeof cur>>): NameTable => {
    let sites = nameTables.get(c.model);
    if (sites === undefined) { sites = new Map(); nameTables.set(c.model, sites); }
    let t = sites.get(c.siteName);
    if (t !== undefined) return t;
    t = { byName: new Map(), byId: new Map(), mirrorOf: new Map(), display: [], hits: new Map(), elements: new Map() };
    for (const inst of c.site.instances) {
      if (!t.byId.has(inst.id)) t.byId.set(inst.id, inst);
      for (const n of identityOf(c.model, c.siteName, inst).identity) {
        const list = t.byName.get(n.name);
        if (list === undefined) t.byName.set(n.name, [{ inst, via: n.via }]);
        else if (!list.some((x) => x.inst === inst)) list.push({ inst, via: n.via });
      }
      if (typeof inst['name'] === 'string') t.display.push({ label: `${String(inst['id'])} ("${inst['name']}")`, low: (inst['name'] as string).toLowerCase() });
    }
    // the identity file's first entry of a machine says whether it mirrors another
    for (const m of (Array.isArray(identityFile(c.site)?.json['machines']) ? identityFile(c.site)!.json['machines'] as unknown[] : []).filter(isObj)) {
      const id = m['busMachineId'];
      if (typeof id === 'string' && !t.mirrorOf.has(id)) t.mirrorOf.set(id, str(m['mirrorOf']));
    }
    sites.set(c.siteName, t);
    return t;
  };
  function resolve(name: string): { inst: Instance; via: ResolvedName['via']; file: string } | { why: string } {
    const c = cur();
    if (!c) return { why: 'the session has no model' };
    // a machine found is remembered (bounded by the model's names); a name that is none is two lookups, not kept
    const t = nameTable(c);
    const kept = t.hits.get(name);
    if (kept !== undefined) return kept;
    const r = resolve0(c, t, name);
    if (!('why' in r)) t.hits.set(name, r);
    return r;
  }
  function resolve0(c: NonNullable<ReturnType<typeof cur>>, t: NameTable, name: string): { inst: Instance; via: ResolvedName['via']; file: string } | { why: string } {
    const byElement = instanceAt(c.model, c.siteName, name);
    if (byElement) return { inst: byElement, via: 'id', file: byElement.file };
    const named = t.byName.get(name) ?? [];
    const hits = new Map<string, { inst: Instance; via: ResolvedName['via'] }>();
    for (const { inst, via: hitVia } of named) {
      const to = t.mirrorOf.get(inst.id);
      const target = to !== undefined ? t.byId.get(to) : inst;
      if (!target || hits.has(target.id)) continue;
      const own = named.find((x) => x.inst === target);
      const via = (own ?? { via: hitVia }).via;
      hits.set(target.id, { inst: target, via: via === 'bus' ? 'id' : via });
    }
    if (hits.size === 0) return { why: `no instance id, code, ERP name, alias or OPC UA name of site ${c.siteName} is "${name}"` };
    if (hits.size > 1) return { why: `"${name}" names ${hits.size} machines: ${[...hits.keys()].sort().join(', ')}` };
    const h = [...hits.values()][0]!;
    const identity = identityFile(c.site);
    // an alias recorded on the instance (core 6.6.0, with its evidence) is proven by the instance file
    const onInstance = Array.isArray(h.inst['aliases']) && (h.inst['aliases'] as unknown[]).some((a) => (isObj(a) ? a['name'] : a) === name);
    const file = onInstance ? h.inst.file : (h.via === 'erp' || h.via === 'alias') && identity ? identity.path : h.via === 'opcua' ? (c.site.sources.find((x) => x.json['instanceRef'] === h.inst.id && x.json['machineName'] === name)?.path ?? h.inst.file) : h.inst.file;
    return { inst: h.inst, via: h.via, file };
  }
  // 0.2.19 F5/F6 (18.11.2026): an IT source = its profile's category is one of the convention's worlds.it categories (as session askSources)
  const itCategories = (model: Model): unknown[] => { const w = model.convention?.json['worlds']; const it = isObj(w) ? w['it'] : undefined; return isObj(it) && Array.isArray(it['categories']) ? it['categories'] : []; };
  const isItSource = (model: Model, src: Site['sources'][number]) => itCategories(model).includes(model.profiles.find((p) => p.profileId === src.json['profileRef'])?.json['category'] ?? null);
  // the sorted smAttribute names a source maps (OPC UA nodeMappings, MTConnect dataItemMappings, REST columnMappings)
  const mappedFields = (src: Site['sources'][number]): string[] => [...new Set(['nodeMappings', 'dataItemMappings', 'columnMappings'].flatMap((k) => (Array.isArray(src.json[k]) ? src.json[k] : []).filter(isObj).flatMap((m) => (typeof m['smAttribute'] === 'string' ? [m['smAttribute']] : []))))].sort();
  const identityFile = (site: Site): ModelFile | undefined => site.files.find((f) => f.json['mapId'] === 'machine-identity' && Array.isArray(f.json['machines']));

  const resolveName = (name: string): Answer<ResolvedName> => {
    const c = cur();
    if (!c) return noModel();
    const r = resolve(name);
    if ('why' in r) {
      // own comparison runs 21.11.2026: "HB760" stands only in the display name of cnc-12 ("HB760 (Heidenhain iTNC 530)") — no alias declares
      // it, so it does not resolve; the candidate is named so a person can confirm it and the model can record the alias (machine identity)
      // 0.3.0 (rc4 freeze): the display names from the name table, lower-cased once; a name not in one is no candidate (the word match
      // needs the text in it), the word match built once per name and only for the display names that hold it
      const low = name.trim().toLowerCase();
      const holding = low.length >= 3 ? nameTable(c).display.filter((d) => d.low.includes(low)) : [];
      const word = holding.length > 0 ? new RegExp(`(?:^|[^a-z0-9])${low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`) : undefined;
      const cand = word !== undefined ? holding.filter((d) => word.test(d.low)).map((d) => d.label) : [];
      return answer<ResolvedName>(undefined, [], [{ question: `which machine is "${name}"`, reason: r.why + (cand.length > 0 ? ` — the name appears only in the display name of ${cand.slice(0, 3).join(', ')}; no alias declares it, so it is a candidate to confirm, not a resolved name` : '') }]);
    }
    const elementId = elementIdOf(c.model, c.siteName, r.inst.id);
    if (elementId === undefined) return answer<ResolvedName>(undefined, [], [{ question: `the element_id of ${r.inst.id}`, reason: 'its partOf chain breaks (a missing code or parent)' }]);
    return answer({ name, elementId, id: r.inst.id, via: r.via },
      [{ statement: `"${name}" is ${r.inst.id} (element_id ${elementId})`, file: r.file, relation: `name → element_id (${r.via})`, basis: 'model' }], []);
  };

  // resolveName's element_id without its answer: a name that is neither an element nor in the table is no machine (two lookups); a machine's
  // element_id is made once per instance
  const elementOf = (name: string): string | undefined => {
    const c = cur();
    if (!c) return undefined;
    const t = nameTable(c);
    if (!t.byName.has(name) && instanceAt(c.model, c.siteName, name) === undefined) return undefined;
    const r = resolve(name);
    if ('why' in r) return undefined;
    if (!t.elements.has(r.inst.id)) t.elements.set(r.inst.id, elementIdOf(c.model, c.siteName, r.inst.id));
    return t.elements.get(r.inst.id);
  };

  const getElement = (x: string): Answer<Element> => {
    const c = cur();
    if (!c) return noModel();
    const r = resolve(x);
    if ('why' in r) return answer<Element>(undefined, [], [{ question: `which element is "${x}"`, reason: r.why }]);
    const elementId = elementIdOf(c.model, c.siteName, r.inst.id);
    if (elementId === undefined) return answer<Element>(undefined, [], [{ question: `the element_id of ${r.inst.id}`, reason: 'its partOf chain breaks (a missing code or parent)' }]);
    const partOf: string[] = [];
    const claims: Claim[] = [];
    for (let i: Instance | undefined = r.inst; i !== undefined && !partOf.includes(i.id);) {
      partOf.push(i.id);
      const p: string | null = i.partOf;
      if (p === null || p === undefined) break;
      claims.push({ statement: `${i.id} PART_OF ${p}`, file: i.file, relation: 'PART_OF', basis: 'model' });
      i = c.site.instances.find((y) => y.id === p);
    }
    const cls = str(r.inst['class']) ?? null;
    // 0.2.19 F6 (18.11.2026, eval run 4: "no source delivers that signal" was not provable): the sources bound to the element — instanceRef =
    // its instance — with the signals they map. An IT source's instanceRef names the site it delivers for (one subject per record, the
    // element on the record): no binding of the site element, so it is not listed here
    const sources: ElementSource[] = c.site.sources.filter((x) => x.json['instanceRef'] === r.inst.id && !isItSource(c.model, x)).sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0))
      .map((x) => ({ sourceId: x.sourceId, file: x.path, sourceType: str(x.json['sourceType']) ?? '', dataCategory: str(x.json['dataCategory']) ?? '', signals: mappedFields(x) }));
    for (const x of sources) claims.push({ statement: `${x.sourceId} is bound to ${r.inst.id} (instanceRef) and maps ${x.signals.length} signals`, file: x.file, relation: 'source instanceRef → element', basis: 'model' });
    // F21 (opt-81 20.11.: the site's time zone on its instance): every other field of the instance, as the file has it
    const attributes = Object.fromEntries(Object.entries(r.inst).filter(([k]) => !['id', 'code', 'class', 'equipmentLevel', 'partOf', 'file'].includes(k)));
    return answer({ elementId, id: r.inst.id, code: str(r.inst['code']) ?? r.inst.id, class: cls, equipmentLevel: str(r.inst['equipmentLevel']) ?? '', partOf, file: r.inst.file, sources, attributes },
      [{ statement: `${r.inst.id} is ${cls ?? 'an instance without class'} at ${str(r.inst['equipmentLevel']) ?? 'no equipmentLevel'}`, file: r.inst.file, relation: 'instance', basis: 'model' }, ...claims], []);
  };

  type JoinedOpts = { from?: number; to?: number; profileId?: string; limit?: number };
  function joinedRecords(x: string, opts: JoinedOpts & { inSteps: true }): Promise<Answer<JoinedRecords>>;
  function joinedRecords(x: string, opts?: JoinedOpts): Answer<JoinedRecords>;
  function joinedRecords(x: string, opts: JoinedOpts & { inSteps?: true } = {}): Answer<JoinedRecords> | Promise<Answer<JoinedRecords>> {
    if (opts.inSteps !== true) return loadingNote(drain(joinedRecordSteps(x, opts)));
    // the tool's fill has just read whole sources: their records are put in the index's order in steps too, before the join reads them
    return (async () => { await session.records()?.settle?.(); return loadingNote(await drainAsync(joinedRecordSteps(x, opts))); })();
  }
  function* joinedRecordSteps(x: string, opts: JoinedOpts = {}): Generator<void, Answer<JoinedRecords>> {
    const c = cur();
    if (!c) return noModel();
    const r = resolve(x);
    if ('why' in r) return answer<JoinedRecords>(undefined, [], [{ question: `which machine is "${x}"`, reason: r.why }]);
    const win: { from?: number; to?: number; limit?: number } = { limit: opts.limit ?? 20 };
    if (opts.from !== undefined) win.from = opts.from;
    if (opts.to !== undefined) win.to = opts.to;
    const j = yield* machineJoinSteps(session, r.inst.id, win);
    if (!j || j.elementId === undefined) return answer<JoinedRecords>(undefined, [], [{ question: `the element_id of ${r.inst.id}`, reason: 'its partOf chain breaks (a missing code or parent)' }]);
    const k = contract(c.model);
    const instChain = k.chain(k.labelOf(str(r.inst['class'])));
    const claims = new Map<string, Claim>();
    const unknown: Unknown[] = [];
    const groups = j.groups.filter((g) => g.reference === undefined && (opts.profileId === undefined || g.profileId === opts.profileId)).map((g) => ({
      profileId: g.profileId, count: g.count, values: g.values,
      records: g.records.map((rec): RecordRef => {
        const src = c.site.sources.find((s) => s.sourceId === rec.sourceId);
        const file = src?.path ?? '';
        let relation = '';
        if (rec.how === 'edge' && rec.field.edge !== undefined) {
          const from = k.chain(k.labelOf(g.profileId));
          const e = k.edges.find((x) => x.type === rec.field.edge && from.includes(x.from) && x.to.some((t) => instChain.includes(t)));
          const to = e?.to.find((t) => instChain.includes(t));
          if (e && to) relation = `${from[0]} ${e.type} ${to}`;
          else if (!unknown.some((u) => u.question.includes(`${rec.sourceId} ${rec.field.edge}`))) unknown.push({ question: `the contract triple of ${rec.sourceId} ${rec.field.edge}`, reason: `edge target not in contract: class ${str(r.inst['class']) ?? 'none'} (${instChain.join(' → ') || 'no node'}) is no target of ${from[0] ?? g.profileId} ${rec.field.edge}` });
          if (relation !== '' && !claims.has(relation + file)) claims.set(relation + file, withStage({ statement: `${rec.sourceId} joins the machine by its edge ${rec.field.edge} (field ${rec.field.field})`, file, relation, basis: 'edge' }, rec.field.edge));
        } else if (rec.how === 'element') {
          // 0.7.2-j J5: the record's own envelope element_id named the element (the IT edge resolved it from git); its data's names do not decide
          relation = `${g.entity}.element_id`;
          if (!claims.has(relation + file)) claims.set(relation + file, { statement: `${rec.sourceId} names the element itself: element_id ${rec.value} (its envelope, resolved by the IT edge from git)`, file, relation, basis: 'element' });
        } else {
          relation = `${g.entity}.${rec.field.field} → element_id`;
          if (!claims.has(relation + file)) claims.set(relation + file, { statement: `${rec.sourceId}.${rec.field.field} names the machine; the model declares no edge to it — resolved by name (${rec.name.via})`, file, relation, basis: 'resolved' });
        }
        return { sourceId: rec.sourceId, id: rec.id, profileId: g.profileId, at: rec.at, relation, how: rec.how, data: rec.data };
      }),
    }));
    // F13: the records that name the machine only through a declared refOnly reference — counted, never joined
    const byReference = j.groups.filter((g) => g.reference !== undefined && (opts.profileId === undefined || g.profileId === opts.profileId))
      .map((g) => ({ profileId: g.profileId, field: g.reference!.field, target: g.reference!.target, count: g.count, values: g.values, ...keys(g.ids ?? g.records.map((x) => x.id)) }));
    for (const g of byReference) {
      const prof = c.model.profiles.find((p) => p.profileId === g.profileId);
      const lbl = str(prof?.json['kgNodeLabel']) ?? g.profileId;
      claims.set('ref' + g.profileId, { statement: `${g.count} ${lbl} records name ${r.inst.id} in ${g.field} — matched by value (${g.field} → ${g.target}, a declared reference), no graph path`, file: prof?.path ?? '', relation: '', basis: 'reference' });
    }
    return answer({ elementId: j.elementId, groups, ...(byReference.length > 0 ? { byReference } : {}) }, [...claims.values()], unknown);
  }

  // the index's lists by key, made in steps: a lookup by key that comes first makes them for every record in one piece, which held the app's
  // window for up to a second. Every tool that can wait awaits this before it looks a key up
  const keysReady = async (): Promise<void> => { await session.records()?.warm?.(); };
  const follow = (sourceId: string, id: string, depth = 1): Answer<FollowStepOut[]> => followWith(sourceId, id, depth);
  // given: the steps of this follow, already walked by the caller (order_context walks the same follow — walked once, not twice)
  const followWith = (sourceId: string, id: string, depth: number, given?: FollowStep[]): Answer<FollowStepOut[]> => drain(followWithSteps(sourceId, id, depth, given));
  // the follow as steps (it yields while it walks): followWith runs it in one go, followAsync with the event loop let through
  function* followWithSteps(sourceId: string, id: string, depth: number, given?: FollowStep[]): Generator<void, Answer<FollowStepOut[]>> {
    const c = cur();
    if (!c) return noModel();
    // 0.2.19 F7 (18.11.2026): no sourceId — the record is found by its key among the site's records; one hit is followed, several are an
    // unknown naming every candidate (no source guessed)
    if (sourceId === '') {
      // 0.3.0 (QA journey on rc2): from the index's lists by key and id when it has them — a scan of every record per ID held the app
      const idx = session.records();
      const hits = idx?.withKey !== undefined ? idx.withKey(id) : (idx?.all() ?? []).filter((r) => r.keyValue === id || r.id === id);
      const one = hits[0];
      if (one === undefined) return answer<FollowStepOut[]>(undefined, [], [{ question: `which record has the key ${id}`, reason: `no record with that key on the broker in site ${c.siteName} (not loaded, or none)` }]);
      if (hits.length > 1) return answer<FollowStepOut[]>(undefined, [], [{ question: `which record has the key ${id}`, reason: `${hits.length} records have that key: ${hits.map((r) => `${r.sourceId}/${r.id}`).join(', ')} — name the sourceId` }]);
      return yield* followWithSteps(one.sourceId, one.id, depth);
    }
    const steps = given ?? (yield* followSteps(session, sourceId, id, Math.max(0, Math.min(depth, 5))));
    if (!steps) return answer<FollowStepOut[]>(undefined, [], [{ question: `the record ${sourceId}/${id}`, reason: 'not on the broker (not loaded) or the source is not in the model' }]);
    const k = contract(c.model);
    const byKey = new Map<string, FollowStep>(steps.map((s) => [s.key, s]));
    const profileBySource = new Map(c.site.sources.map((s) => [s.sourceId, str(s.json['profileRef']) ?? ''] as const).reverse());
    const profileOf = (sid: string) => profileBySource.get(sid) ?? '';
    const fileOf = (sid: string) => c.site.sources.find((s) => s.sourceId === sid)?.path ?? '';
    const claims = new Map<string, Claim>();
    const unknown: Unknown[] = [];
    // F1 (0.7.2-j): the equipment a step's record names — its envelope element_id first (how element), else the source's edge to equipment
    // through the model's name table (how edge), resolved as joined_records does; a name the model lacks: no element, an unknown
    const elementOf = (sid: string, rid: string): FollowStepOut['element'] => {
      const rec = session.records()?.get(sid, rid);
      const src = c.site.sources.find((x) => x.sourceId === sid);
      if (!rec || !src) return undefined;
      const label = k.labelOf(str(src.json['profileRef']));
      const equip = equipmentFields(src);
      const stage = equip.length > 0 ? stageOf(equip[0]!.type) : undefined;
      if (rec.elementId !== undefined) {
        const inst = instanceAt(c.model, c.siteName, rec.elementId);
        if (!inst) { unknown.push({ question: `which equipment ${sid}/${rid} names`, reason: `its element_id ${rec.elementId} is no element of site ${c.siteName}` }); return undefined; }
        return { elementId: rec.elementId, id: inst.id, field: 'element_id', relation: `${label ?? profileOf(sid)}.element_id`, ...(stage ? { stage } : {}), how: 'element' };
      }
      for (const q of equip) {
        const v = str(rec.data[q.field]);
        if (v === undefined) continue;
        const r = resolve(v);
        if ('why' in r) { unknown.push({ question: `which equipment ${sid}/${rid} names`, reason: `${q.field} = "${v}": ${r.why}` }); return undefined; }
        const elementId = elementIdOf(c.model, c.siteName, r.inst.id);
        if (elementId === undefined) { unknown.push({ question: `the element_id of ${r.inst.id}`, reason: 'its partOf chain breaks (a missing code or parent)' }); return undefined; }
        const from = k.chain(label);
        const instChain = k.chain(k.labelOf(str(r.inst['class'])));
        const e = k.edges.find((x) => x.type === q.type && from.includes(x.from) && x.to.some((t) => instChain.includes(t)));
        const to = e?.to.find((t) => instChain.includes(t));
        const st = stageOf(q.type);
        return { elementId, id: r.inst.id, field: q.field, relation: e && to ? `${from[0]} ${e.type} ${to}` : '', ...(st ? { stage: st } : {}), how: 'edge' };
      }
      return undefined;
    };
    // a link's targets as a set, made once per link (a link of an order reaches thousands of lots; each lot looked its link up in the list)
    const targetSets = new WeakMap<object, Set<string>>();
    const targetsOf = (l: { targets: string[] }) => { let t = targetSets.get(l); if (t === undefined) { t = new Set(l.targets); targetSets.set(l, t); } return t; };
    // one output per step, the event loop let through between them (an order's follow has thousands of steps — K1 night 2)
    const outOne = (s: FollowStep): FollowStepOut => {
      const el = elementOf(s.sourceId, s.id);
      const o: FollowStepOut = { sourceId: s.sourceId, id: s.id, profileId: profileOf(s.sourceId), ...(el ? { element: el } : {}), data: s.data };
      if (!s.via) return o;
      const prev = byKey.get(s.via.from);
      const link = prev?.links.find((l) => l.relation === s.via!.relation && l.field === s.via!.field && l.direction === s.via!.direction && targetsOf(l).has(s.key));
      const reverse = link?.reverse === true;
      // the semantic direction (opt-b3 17.11.): an edge declared "in" and read from its own record points inwards
      const direction = (s.via.direction === 'in') !== reverse ? 'in' : 'out';
      o.via = { from: s.via.from, relation: s.via.relation, basis: s.via.basis, direction, field: s.via.field };
      // the record whose source declares the link, and the other one
      const decl = s.via.direction === 'out' ? prev : s;
      const other = s.via.direction === 'out' ? s : prev;
      const dl = decl?.label ?? k.labelOf(profileOf(decl?.sourceId ?? ''));
      const ol = other?.label ?? k.labelOf(profileOf(other?.sourceId ?? ''));
      if (s.via.basis === 'value') {
        const key = `value ${s.via.field} ${dl}`;
        if (!claims.has(key)) claims.set(key, { statement: `${dl ?? decl?.sourceId}.${s.via.field} = ${ol ?? other?.sourceId} by value — NOT a relation of the model (found by value only)`, file: fileOf(decl?.sourceId ?? ''), relation: '', basis: 'value' });
      } else if (s.via.basis === 'reference') {
        // F11 (opt-81 19.11.2026): a refOnly target declared by the model — a value reference, never a relation of the graph
        const key = `reference ${s.via.field} ${dl}`;
        const file = c.model.profiles.find((p) => p.profileId === profileOf(decl?.sourceId ?? ''))?.path ?? fileOf(decl?.sourceId ?? '');
        if (!claims.has(key)) claims.set(key, { statement: `${dl ?? decl?.sourceId}.${s.via.field} → ${ol ?? other?.sourceId}: matched by value (${s.via.field} → ${ol ?? other?.sourceId}, a declared reference), no graph path`, file, relation: '', basis: 'reference' });
      } else if (dl !== undefined && ol !== undefined) {
        const relation = reverse ? `${ol} ${s.via.relation} ${dl}` : `${dl} ${s.via.relation} ${ol}`;
        const file = s.via.basis === 'edge' ? fileOf(decl!.sourceId) : (c.model.profiles.find((p) => p.profileId === profileOf(decl!.sourceId))?.path ?? fileOf(decl!.sourceId));
        if (!claims.has(relation + file)) claims.set(relation + file, withStage({ statement: `${s.via.from} → ${s.key}: ${relation} (${s.via.basis}, field ${s.via.field})`, file, relation, basis: s.via.basis }, s.via.relation));
      }
      return o;
    };
    const out: FollowStepOut[] = [];
    for (const s of steps) { out.push(outOne(s)); yield; }
    return answer(out, [...claims.values()], unknown);
  }

  // 0.2.22: the recipe refs the machine's class (and its parents in the contract) checks by a rule — valueFrom recipe:<ref>
  // F26: a band's unit, signal and setpoint from the recipe parameter whose valueFrom names it
  const paramOf = (j: JsonObject, ref: string): { unit?: string; signal?: string; setpoint?: unknown } => {
    const k = ref.replace(/^recipe:/, '');
    const p = (Array.isArray(j['parameters']) ? j['parameters'] : []).filter(isObj).find((x) => typeof x['valueFrom'] === 'string' && x['valueFrom'].replace(/^recipe:/, '') === k);
    if (p === undefined) return {};
    return { ...(typeof p['unit'] === 'string' ? { unit: p['unit'] } : {}), ...(typeof p['smAttribute'] === 'string' ? { signal: p['smAttribute'] } : {}), ...(p['soll'] !== undefined ? { setpoint: p['soll'] } : {}) };
  };
  // F20: the recipe values the class checks by no rule — named, without numbers
  const undeclaredClaim = (recipe: string, refs: string[], file: string): Claim => ({ statement: `recipe ${recipe} carries ${refs.length} values no rule of the machine's class checks (${refs.join(', ')}): no limit of the class, not compared — their numbers are left out`, file, relation: 'recipe values without a constraint of the class', basis: 'model' });
  const declaredRefs = (inst: Instance | undefined): Set<string> => {
    const c = cur();
    const out = new Set<string>();
    if (!c || inst === undefined) return out;
    const k = contract(c.model);
    const nodes = isObj(c.model.contract?.json['nodes']) ? c.model.contract.json['nodes'] : {};
    for (const label of k.chain(k.labelOf(str(inst['class'])))) {
      const pid = isObj(nodes[label]) ? str((nodes[label] as JsonObject)['profile']) : undefined;
      const prof = c.model.profiles.find((p) => p.profileId === pid);
      for (const m of JSON.stringify(prof?.constraints ?? []).matchAll(/recipe:([A-Za-z0-9_]+)/g)) out.add(m[1]!);
    }
    return out;
  };
  const activeLimits = (x: string, opts: { article?: string; at?: number; operation?: string } = {}): Answer<ActiveLimits> => {
    const c = cur();
    if (!c) return noModel();
    const r = resolve(x);
    if ('why' in r) return answer<ActiveLimits>(undefined, [], [{ question: `which machine is "${x}"`, reason: r.why }]);
    const inst = r.inst;
    const cls = str(inst['class']);
    const claims: Claim[] = [];
    const unknown: Unknown[] = [];
    const bands: Band[] = [];
    const result: ActiveLimits = { bands };
    // the recipe: part × machine class (match.article, match.equipmentClass = the instance's class or its equipment_class_ref), a
    // machine-bound recipe (match.machine) only for that machine; the most specific one when several fit
    if (opts.article === undefined) unknown.push({ question: `which recipe runs on ${inst.id}`, reason: 'no article given — a recipe is chosen by part × machine class' });
    else {
      const settingsFile = c.site.files.find((f) => str(f.json['settingsId']) !== undefined && f.json['instanceRef'] === inst.id);
      // the machine's classes with the class tree (SGM-1300 → POOL-SGM) — a recipe for the pool fits each machine of it
      const classes = [...new Set([cls, str(inst['equipment_class_ref']), str(settingsFile?.json['equipment_class_ref']), ...machineClassesOf(inst, c.site)].filter((v): v is string => v !== undefined))];
      const fits = c.site.files.filter((f) => {
        const m = f.json['match'];
        if (str(f.json['recipeId']) === undefined || !isObj(m)) return false;
        if (m['article'] !== opts.article) return false;
        if (str(m['machine']) !== undefined && m['machine'] !== inst.id) return false;
        // werk1 0.7.11 / grammar 4.22.0: a recipe per article × operation × class (match.operation) — with an operation asked only its own
        if (opts.operation !== undefined && str(m['operation']) !== undefined && String(m['operation']) !== opts.operation) return false;
        return str(m['equipmentClass']) === undefined || classes.includes(m['equipmentClass'] as string);
      });
      const best = fits.filter((f) => str((f.json['match'] as JsonObject)['machine']) !== undefined);
      const pick = best.length === 1 ? best : best.length === 0 ? fits : best;
      if (pick.length === 0) unknown.push({ question: `which recipe runs ${opts.article} on ${inst.id}`, reason: `no recipe of site ${c.siteName} matches article ${opts.article} × ${classes.join(' / ') || 'no class'}` });
      else if (pick.length > 1) {
        // one recipe per operation of the routing: the operation decides — named, with the operations there are
        const ops = [...new Set(pick.map((f) => str((f.json['match'] as JsonObject)['operation'])).filter((v): v is string => v !== undefined))];
        unknown.push({ question: `which recipe runs ${opts.article} on ${inst.id}`, reason: ops.length === pick.length && opts.operation === undefined ? `the article has one recipe per operation (${ops.sort().join(', ')}) — ask with the operation (the job order's operation number)` : `${pick.length} recipes match: ${pick.map((f) => f.path).join(', ')}` });
      }
      else {
        const f = pick[0]!;
        const j = f.json;
        result.recipe = { recipeId: j['recipeId'] as string, version: str(j['version']) ?? '', match: j['match'] as JsonObject, file: f.path };
        const ro = str(j['owner']);
        if (ro !== undefined) { result.recipe.owner = ro; claims.push({ statement: `recipe ${j['recipeId']} is owned by ${ro}`, file: f.path, relation: 'owner', basis: 'model' }); }
        claims.push({ statement: `recipe ${j['recipeId']} ${str(j['version']) ?? ''} matches ${opts.article} × ${str((j['match'] as JsonObject)['equipmentClass']) ?? inst.id}`, file: f.path, relation: 'recipe match (part × machine class)', basis: 'model' });
        const ts = isObj(j['toleranceSource']) ? j['toleranceSource'] : {};
        const cap = isObj(j['capability']) ? j['capability'] : {};
        for (const [k, v] of Object.entries(isObj(j['values']) ? j['values'] : {})) {
          // F20 (run 5: „regrind 20 % (0–15)“ compared though undeclared): a value no rule of the class names carries no numbers
          const dec = declaredRefs(inst).has(k.replace(/^recipe:/, ''));
          const b: Band = { ref: k, value: dec ? v : undefined, owner: 'recipe', file: f.path, declared: dec, ...(dec ? paramOf(j, k) : {}) };
          const t = str(ts[k]); if (t !== undefined && dec) b.toleranceSource = t;
          if (isObj(cap[k]) && dec) b.capability = cap[k];
          bands.push(b);
        }
        const un = bands.filter((b) => b.owner === 'recipe' && b.declared === false).map((b) => b.ref.replace(/^recipe:/, ''));
        if (un.length > 0) claims.push(undeclaredClaim(String(j['recipeId']), un, f.path));
      }
    }
    const sf = c.site.files.find((f) => str(f.json['settingsId']) !== undefined && f.json['instanceRef'] === inst.id);
    if (!sf) unknown.push({ question: `the machine limits of ${inst.id}`, reason: `no settings file of site ${c.siteName} names instanceRef ${inst.id} — the class defaults of ${cls ?? 'its profile'} apply` });
    else {
      result.settings = { settingsId: sf.json['settingsId'] as string, version: str(sf.json['version']) ?? '', file: sf.path };
      const so = str(sf.json['owner']);
      if (so !== undefined) { result.settings.owner = so; claims.push({ statement: `settings ${sf.json['settingsId']} are owned by ${so}`, file: sf.path, relation: 'owner', basis: 'model' }); }
      claims.push({ statement: `settings ${sf.json['settingsId']} ${str(sf.json['version']) ?? ''} of ${inst.id}`, file: sf.path, relation: 'settings of the instance (instanceRef)', basis: 'model' });
      for (const [k, v] of Object.entries(isObj(sf.json['values']) ? sf.json['values'] : {})) bands.push({ ref: k, value: v, owner: 'settings', file: sf.path });
    }
    if (opts.at !== undefined) unknown.push({ question: `which recipe and settings version was active on ${inst.id} at ${new Date(opts.at).toISOString()}`, reason: 'no record carries a recipe or settings version — the versions given are the current ones of the model' });
    return answer(result, claims, unknown);
  };

  const checkEdge = (from: string, type: string, to: string): Answer<EdgeCheck> => {
    const c = cur();
    if (!c) return noModel();
    const k = contract(c.model);
    const asked = `${from} ${type} ${to}`;
    const fromChain = k.chain(from), toChain = k.chain(to);
    if (k.edges.some((e) => e.type === type && fromChain.includes(e.from) && e.to.some((t) => toChain.includes(t))))
      return answer<EdgeCheck>({ verdict: 'conform', triple: asked }, [{ statement: `${asked} is an edge of the contract`, file: CONTRACT, relation: asked, basis: 'model' }], []);
    const ea = isObj(k.json?.['edgeAliases']) && Array.isArray(k.json['edgeAliases']['entries']) ? k.json['edgeAliases']['entries'] : [];
    const e = ea.find((x): x is JsonObject => isObj(x) && x['alias'] === type && fromChain.includes(String(x['from'])));
    if (e) {
      const rev = e['reverseOf'];
      const use = isObj(rev) ? `${str(rev['from']) ?? to} ${str(rev['type']) ?? ''} ${from}` : `${from} ${str(e['type']) ?? ''} ${to}`;
      return answer<EdgeCheck>({ verdict: 'alias', asked, use, source: 'edgeAliases' }, [{ statement: `${type} is an old name (edgeAliases, since ${str(e['since']) ?? '?'}): read, never written`, file: CONTRACT, relation: use, basis: 'model' }], []);
    }
    const al = isObj(k.json?.['aliases']) ? str(k.json['aliases'][type]) : undefined;
    if (al !== undefined) return answer<EdgeCheck>({ verdict: 'alias', asked, use: al, source: 'aliases' }, [{ statement: `${type} is non-conformant vocabulary (aliases): never write it`, file: CONTRACT, relation: al, basis: 'model' }], []);
    return answer<EdgeCheck>({ verdict: 'not-in-contract', asked }, [], [{ question: `is ${asked} an ISA-95 edge of the model`, reason: `${CONTRACT} has no such edge and no alias for ${type}` }]);
  };

  // 0.2.21 F10 (owner 19.11.2026: „active_limits … samt der Rezept- und Settings-Version, die zur Laufzeit galt“): the recipe and settings
  // files chosen as today, each read as it was in git at `at` (the newest commit up to then) — version, owner, bands from that text
  const limitsAt = async (x: string, o: { article?: string; at?: number; operation?: string }): Promise<Answer<ActiveLimits>> => {
    if (o.at === undefined || opts.modelHistory === undefined) return activeLimits(x, o);
    const base = activeLimits(x, { ...(o.article !== undefined ? { article: o.article } : {}), ...(o.operation !== undefined ? { operation: o.operation } : {}) });
    if (base.result === undefined) return base;
    const at = o.at, atIso = new Date(at).toISOString();
    const rx = resolve(x);
    const declaredOfX = declaredRefs('why' in rx ? undefined : rx.inst);
    const r: ActiveLimits = { ...base.result, bands: [], asOf: { at: atIso } };
    let claims = [...base.claims];
    const unknown = [...base.unknown];
    for (const part of ['recipe', 'settings'] as const) {
      const cur0 = base.result[part];
      if (cur0 === undefined) continue;
      const file = cur0.file;
      claims = claims.filter((c) => c.file !== file);
      const hist = await opts.modelHistory(file, 500).catch(() => []);
      const then = hist.find((h) => Date.parse(h.date) <= at);
      let j: JsonObject | undefined;
      try { j = then !== undefined ? JSON.parse(then.text) as JsonObject : undefined; } catch { j = undefined; }
      if (then === undefined || !isObj(j)) {
        delete r[part];
        unknown.push({ question: `which ${part} version was in force at ${atIso}`, reason: `${file} did not exist in git at ${atIso} (its first commit is later)` });
        continue;
      }
      const version = str(j['version']) ?? '';
      const owner = str(j['owner']);
      const id = part === 'recipe' ? str(j['recipeId']) ?? (cur0 as { recipeId: string }).recipeId : str(j['settingsId']) ?? (cur0 as { settingsId: string }).settingsId;
      if (part === 'recipe') r.recipe = { recipeId: id, version, match: isObj(j['match']) ? j['match'] : (cur0 as { match: JsonObject }).match, file, ...(owner !== undefined ? { owner } : {}) };
      else r.settings = { settingsId: id, version, file, ...(owner !== undefined ? { owner } : {}) };
      r.asOf![part] = { commit: then.commit, date: then.date };
      claims.push({ statement: `${part} ${id} ${version} was in git at ${atIso} (commit ${then.commit.slice(0, 7)} of ${then.date})`, file, relation: part === 'recipe' ? 'recipe match (part × machine class), version at that time' : 'settings of the instance (instanceRef), version at that time', basis: 'model' });
      if (owner !== undefined) claims.push({ statement: `${part} ${id} ${version} is owned by ${owner}`, file, relation: 'owner', basis: 'model' });
      const ts = isObj(j['toleranceSource']) ? j['toleranceSource'] : {};
      const cap = isObj(j['capability']) ? j['capability'] : {};
      for (const [k, v] of Object.entries(isObj(j['values']) ? j['values'] : {})) {
        // F20: an undeclared recipe value carries no numbers (as active_limits)
        const dec = part !== 'recipe' || declaredOfX.has(k.replace(/^recipe:/, ''));
        const b: Band = { ref: k, value: dec ? v : undefined, owner: part, file, ...(part === 'recipe' ? { declared: dec } : {}), ...(dec ? paramOf(j, k) : {}) };
        if (part === 'recipe' && dec) { const t = str(ts[k]); if (t !== undefined) b.toleranceSource = t; if (isObj(cap[k])) b.capability = cap[k]; }
        r.bands.push(b);
      }
      const un = part === 'recipe' ? r.bands.filter((b) => b.owner === 'recipe' && b.declared === false).map((b) => b.ref.replace(/^recipe:/, '')) : [];
      if (un.length > 0) claims.push(undeclaredClaim(id, un, file));
    }
    unknown.push({ question: `which version the machine's edge had loaded at ${atIso}`, reason: 'the moment an edge loaded a recipe or settings version is not recorded on the broker — the versions given are the ones in git at that time (the recipe chosen by its match rule as it stands now)' });
    return answer(r, claims, unknown);
  };
  // 0.7.2-j J5c (owner 17.11.2026: an order planned on sgm-004, continued on sgm-005 — the plan history stays): every version of one record
  // (views recordVersions: the subjects from the model, the changes per field — the same the app's record detail shows)
  const recordHistory = async (sourceId: string, id: string): Promise<Answer<RecordHistory>> => {
    const c = cur();
    if (!c) return noModel();
    if (opts.history === undefined) return answer<RecordHistory>(undefined, [], [{ question: `the versions of ${sourceId}/${id}`, reason: 'no record history: the server reads no broker with history (no broker, or a replay without one)' }]);
    const rv = await recordVersions(c.model, c.siteName, sourceId, id, opts.history);
    if ('why' in rv) return answer<RecordHistory>(undefined, [], [{ question: `the subject of ${sourceId}/${id}`, reason: rv.why }]);
    if (rv.versions.length === 0) return answer<RecordHistory>(undefined, [], [{ question: `the versions of ${sourceId}/${id}`, reason: 'no version on the broker' }]);
    const versions: RecordVersion[] = rv.versions;
    const src = rv.source, entity = rv.entity;
    const k = contract(c.model);
    const equip = equipmentFields(src);
    const claims: Claim[] = [];
    const unknown: Unknown[] = [];
    const from = k.chain(entity);
    for (const v of versions) for (const q of equip) {
      const ch = v.changed[q.field];
      if (ch === undefined) continue;
      const after = str(ch[1]), before = str(ch[0]);
      const r = after !== undefined ? resolve(after) : undefined;
      const instChain = r && 'inst' in r ? k.chain(k.labelOf(str(r.inst['class']))) : [];
      const e = k.edges.find((x) => x.type === q.type && from.includes(x.from) && x.to.some((t) => instChain.includes(t)));
      const to = e?.to.find((t) => instChain.includes(t));
      const relation = e && to ? `${from[0]} ${e.type} ${to}` : '';
      if (relation === '') unknown.push({ question: `the contract triple of ${sourceId} ${q.type} → ${after ?? '(empty)'}`, reason: r && 'why' in r ? r.why : `edge target not in contract for ${after ?? '(empty)'}` });
      const word = stageOf(q.type) === 'actual' ? 'machine' : 'planned machine';
      claims.push(withStage({ statement: `${sourceId}/${id}: ${word} ${before ?? '(none)'} → ${after ?? '(none)'} (${q.field}, version seq ${v.seq}, ${new Date(v.at).toISOString()})`, file: src.path, relation, basis: 'edge' }, q.type));
    }
    return answer<RecordHistory>({ sourceId, id, versions }, claims, unknown);
  };

  // order_context (0.7.2-j, owner 17.11.2026 "ich will alles gemacht wissen"): one order for an 8D D2/D3 in one call — follow from the
  // order (the contract's ISA-95 node ProductionOrder, its key), then sorted by what the model says:
  //   actual / plan = the records whose equipment field (F1) is an ACTUAL_* / a REQUIRES_* edge, the lowest level of each (a record another
  //     one of the same stage points to is its parent: a JobOrder points FOR_SEGMENT_REQUIREMENT to its SegmentRequirement)
  //   material lots = the MaterialLot records linked to a plan record, counted per plan record
  //   inspection lots = the InspectionLot records reached through a model relation; without one, the value match on a field that holds the
  //     order number is given apart (basis value), with its code-list counts — and the missing relation is an unknown
  // 0.3.0 (QA journey on rc3, live demo ~250 k records): the order's record, the first in the index's order with that key — looked up by
  // its key (withKey: by sourceId then id, the index's order), not found by a copy and a scan of every record
  const orderRecord = (idx: ReturnType<Session['records']>, order: string) =>
    (idx?.withKey !== undefined ? idx.withKey(order) : idx?.all() ?? []).find((r) => r.label === 'ProductionOrder' && r.keyValue === order);
  // does a record name the value in one of its fields (no array of its values made per record — this runs over many records)
  const names = (data: Record<string, unknown>, v: unknown): boolean => { for (const k in data) if (data[k] === v) return true; return false; };
  const orderContext = (order: string): Answer<OrderContext> => orderContextWith(order).answer;
  const orderContextWith = (order: string): OrderContextHeld => drain(orderContextSteps(order));
  // the order's context as steps: the follow of the order is a walk over thousands of records (K1 night 2: over a second in one go on
  // the live demo) — the app's main process runs it with the event loop let through (orderContextAsync, countCheck)
  function* orderContextSteps(order: string): Generator<void, OrderContextHeld> {
    const c = cur();
    if (!c) return { answer: noModel() };
    const idx = session.records();
    const start = orderRecord(idx, order);
    if (!idx || !start) return { answer: answer<OrderContext>(undefined, [], [{ question: `the order ${order}`, reason: `no record of the order on the broker (no ProductionOrder with that key in site ${c.siteName})` }]) };
    const walked = yield* followSteps(session, start.sourceId, start.id, 2);
    const f = yield* followWithSteps(start.sourceId, start.id, 2, walked);
    const steps = walked ?? [];
    const outOf = new Map((f.result ?? []).map((s) => [`${s.sourceId}/${s.id}`, s]));
    const claims = new Map<string, Claim>(f.claims.map((x) => [x.relation + x.file + x.statement, x]));
    const unknown: Unknown[] = [...f.unknown];
    const staged = (stage: 'plan' | 'actual') => steps.filter((s) => outOf.get(s.key)?.element?.stage === stage);
    const lowest = (set: typeof steps) => set.filter((p) => !set.some((q) => q !== p && q.links.some((l) => l.direction === 'out' && l.targets.includes(p.key))));
    const asStep = (s: (typeof steps)[number]): OrderStep => { const o = outOf.get(s.key); return { sourceId: s.sourceId, id: s.id, ...(o?.element ? { element: o.element } : {}) }; };
    const plan = lowest(staged('plan'));
    const actual = lowest(staged('actual'));
    const k = contract(c.model);
    // material lots: linked to a plan record
    const planKeys = new Set(plan.map((p) => p.key));
    const stepAt = new Map<string, number>(); steps.forEach((x, i) => { if (!stepAt.has(x.key)) stepAt.set(x.key, i); });
    const byJobOrder: Record<string, number> = {};
    let lots = 0;
    const lotIds: string[] = [];
    for (const s of steps) {
      if (s.label !== 'MaterialLot') continue;
      const l = s.links.find((x) => x.targets.some((t) => planKeys.has(t)));
      if (!l) continue;
      // the first step (in the follow's order) that is a target of the link and a plan record — by position, not a scan of every step
      const to = steps[Math.min(...l.targets.filter((t) => planKeys.has(t)).map((t) => stepAt.get(t) ?? Infinity))]!;
      byJobOrder[to.id] = (byJobOrder[to.id] ?? 0) + 1;
      lots++;
      lotIds.push(s.id);
      const fromL = to.label ?? k.labelOf(str(c.site.sources.find((x) => x.sourceId === to.sourceId)?.json['profileRef'])) ?? to.sourceId;
      const relation = l.reverse === true ? `${fromL} ${l.relation} ${s.label}` : `${s.label} ${l.relation} ${fromL}`;
      const file = c.site.sources.find((x) => x.sourceId === s.sourceId)?.path ?? '';
      const key = 'lots' + relation;
      if (!claims.has(key)) claims.set(key, withStage({ statement: `material lots of the order through ${relation} (field ${l.field})`, file, relation, basis: l.basis === 'edge' ? 'edge' : l.basis }, l.relation));
    }
    // inspection lots: through a model relation (a link that is no value and no declared reference, to a record of this order), apart
    // the ones only a declared reference (refOnly target) ties to the order (F11, opt-81 19.11.2026), else the value match apart
    const stepKeys = new Set(steps.filter((x) => x.label !== 'InspectionLot').map((x) => x.key));
    const ilSteps = steps.filter((x) => x.label === 'InspectionLot');
    const isRelated = (x: (typeof steps)[number]) => x.links.some((l) => l.basis !== 'value' && l.basis !== 'reference' && l.targets.some((t) => stepKeys.has(t)));
    const relatedSteps = ilSteps.filter(isRelated);
    const related = relatedSteps.length;
    const inspectionLots: OrderContext['inspectionLots'] = { related };
    // 0.3.0 (QA compare runs 27.11.2026: an 8D stalled the app up to 44 s): a step's record by its key — never a copy and a scan of every
    // record per step (~300 k records times hundreds of steps)
    const recOf = (x: (typeof steps)[number]) => idx.get(x.sourceId, x.id);
    // the first record (in the index's order: by sourceId, then id) that is the tested one or carries its key — 0.3.0 (QA journey on rc3):
    // looked up by its key and its sourceId/id, not two maps over every record made for each call
    const before = (p: BusinessRecord, q: BusinessRecord) => (p.sourceId < q.sourceId || (p.sourceId === q.sourceId && p.id < q.id));
    const testedRec = (tested: string): BusinessRecord | undefined => {
      const value = tested.split('/').slice(1).join('/');
      const byKey = idx.withKey !== undefined ? idx.withKey(value).find((r) => r.keyValue === value) : idx.all().find((r) => r.keyValue === value);
      // "sourceId/id": a sourceId has no "/", so the first "/" splits it (an id may hold one)
      const cut = tested.indexOf('/');
      const own = cut > 0 ? idx.get(tested.slice(0, cut), tested.slice(cut + 1)) : undefined;
      return own === undefined ? byKey : byKey === undefined || before(own, byKey) || own === byKey ? own : byKey;
    };
    const profOf = (sourceId: string) => c.model.profiles.find((p) => p.profileId === str(c.site.sources.find((x) => x.sourceId === sourceId)?.json['profileRef']));
    const relatedLots = relatedSteps.length === 0 ? undefined : { ...keys(relatedSteps.map((x) => x.id)), values: codeListCounts(profOf(relatedSteps[0]!.sourceId), relatedSteps.map((x) => recOf(x)?.data ?? {})) };
    // F25 (skill rule 16; own runs: D3 depended on what Claude read): the lots to hold — every inspection lot of the order with REJECT/REWORK
    const REJECTS = /^(REJECT|REJECTED|REWORK)$/i;
    const containment: NonNullable<OrderContext['containment']> = [];
    for (const x of ilSteps) {
      const rec = recOf(x);
      const decision = Object.values(rec?.data ?? {}).find((v): v is string => typeof v === 'string' && REJECTS.test(v));
      if (rec === undefined || decision === undefined) continue;
      const tested = x.links.find((l) => l.relation === 'TESTS' && l.basis !== 'value')?.targets[0] ?? x.links.find((l) => l.relation === 'TESTS')?.targets[0];
      const lotRec = tested !== undefined ? testedRec(tested) : undefined;
      let lot: { id: string; values?: Record<string, unknown>; location?: unknown } | undefined;
      if (lotRec !== undefined) {
        const prof = profOf(lotRec.sourceId);
        const cl = (prof?.properties ?? []).filter((p) => Array.isArray(p['enum']) || isObj(p['codeList']) || typeof p['codeList'] === 'string').map((p) => p.name);
        const values = Object.fromEntries(cl.filter((k) => lotRec.data[k] !== undefined).map((k) => [k, lotRec.data[k]]));
        const loc = linksOf(lotRec, idx, c.model, c.siteName).find((l) => l.relation === 'AT_LOCATION');
        lot = { id: lotRec.keyValue ?? lotRec.id, values, ...(loc !== undefined ? { location: lotRec.data[loc.field] } : {}) };
      } else if (tested !== undefined) lot = { id: tested.split('/').slice(1).join('/') || tested };
      containment.push({ inspectionLot: rec.keyValue ?? rec.id, decision: decision.toUpperCase(), ...(lot !== undefined ? { lot } : {}) });
    }
    if (containment.length > 0) claims.set('containment', { statement: `${containment.length} inspection lots of ${order} decided REJECT or REWORK — the lots they test are the ones to hold first (${containment.slice(0, 8).map((x) => `${x.inspectionLot} ${x.decision}${x.lot ? ` → ${x.lot.id}` : ''}`).join('; ')}${containment.length > 8 ? '; …' : ''}); a proposal for the plant to decide`, file: c.site.sources.find((y) => y.sourceId === ilSteps[0]!.sourceId)?.path ?? '', relation: 'InspectionLot TESTS MaterialLot', basis: 'edge' });
    // F24 (own 8D run eightd-2: 26 proven lots counted, never said — Claude wrote "matched by value only"): the proven tie as a claim
    if (relatedSteps.length > 0) {
      const via = new Map<string, Set<string>>();
      for (const x of relatedSteps) for (const l of x.links) if (l.basis !== 'value' && l.basis !== 'reference') for (const t of l.targets) if (stepKeys.has(t)) { const k = `${l.relation}`; const g = via.get(k) ?? new Set<string>(); g.add(t.split('/').slice(1).join('/')); via.set(k, g); }
      const vals = relatedLots?.values as Record<string, Record<string, number>> | undefined;
      const per = vals !== undefined ? Object.entries(vals).map(([attr, m]) => `${attr}: ${Object.entries(m).map(([v, n]) => `${n} ${v}`).join(', ')}`).join('; ') : '';
      const lbl = relatedSteps[0]!.label ?? 'InspectionLot';
      claims.set('il-related', { statement: `${relatedSteps.length} ${lbl} records are tied to the order through their confirmation (${[...via].map(([rel, ks]) => `${rel} ${[...ks].slice(0, 5).join(', ')}${ks.size > 5 ? ` and ${ks.size - 5} more` : ''}`).join('; ')}, which responds to ${order}) — proven by the model's edges, not a value match${per !== '' ? `; ${per}` : ''}`, file: c.site.sources.find((x) => x.sourceId === relatedSteps[0]!.sourceId)?.path ?? '', relation: [...via.keys()].join(', '), basis: 'edge' });
    }
    // F17 (baseline run 20.11.: the side without context summed and counted the BDE export by grep): the records that respond to the order,
    // per class — per machine (the machine the record names, resolved by the model), the sums of attributes with a count unit (UN/ECE C62 /
    // H87), the code lists; no field name in the code
    const COUNT_UNITS = new Set(['C62', 'H87']);
    const respSteps = steps.filter((x) => x.key !== `${start.sourceId}/${start.id}` && x.links.some((l) => l.relation === 'RESPONDS_TO' && l.targets.includes(`${start.sourceId}/${start.id}`)));
    const byLabel = new Map<string, typeof respSteps>();
    for (const x of respSteps) { const l = x.label ?? x.sourceId; const g = byLabel.get(l); if (g === undefined) byLabel.set(l, [x]); else g.push(x); }
    const responses: NonNullable<OrderContext['responses']> = [];
    const held = new Map<string, BusinessRecord[]>();
    for (const [label, xs] of byLabel) {
      const prof = profOf(xs[0]!.sourceId);
      const countAttrs = (prof?.properties ?? []).filter((p) => typeof p['unit'] === 'string' && COUNT_UNITS.has(p['unit'] as string)).map((p) => p.name);
      const datas = xs.map((x) => recOf(x)?.data ?? {});
      const sums: Record<string, number> = {};
      for (const a of countAttrs) { const ns = datas.map((d) => d[a]).filter((v) => typeof v === 'number' || (typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)))).map(Number); if (ns.length > 0) sums[a] = ns.reduce((p, q) => p + q, 0); }
      const byMachine: Record<string, number> = {};
      const jf = joinFields(c.model, c.siteName, xs[0]!.sourceId);
      for (const d of datas) {
        const v = jf.map((f) => d[f.field]).find((y): y is string => typeof y === 'string' && y !== '');
        const rr = v !== undefined ? resolve(v) : undefined;
        const m = rr !== undefined && !('why' in rr) ? rr.inst.id : v !== undefined ? `${v} (not in the model)` : '(no machine named)';
        byMachine[m] = (byMachine[m] ?? 0) + 1;
      }
      responses.push({ label, count: xs.length, byMachine, sums, values: codeListCounts(prof, datas), ...keys(xs.map((x) => x.id)) });
      held.set(label, xs.map((x) => recOf(x)).filter((r): r is BusinessRecord => r !== undefined));
      const file = c.site.sources.find((x) => x.sourceId === xs[0]!.sourceId)?.path ?? '';
      claims.set('resp' + label, { statement: `${xs.length} ${label} records respond to ${order}${countAttrs.length > 0 ? ` — summed: ${countAttrs.join(', ')} (count unit in ${prof?.path ?? 'the profile'})` : ' — the profile gives no attribute a count unit, nothing summed'}`, file, relation: `${label} RESPONDS_TO ProductionOrder`, basis: 'edge' });
      if (countAttrs.length === 0) unknown.push({ question: `the quantities of the ${label} records of ${order}`, reason: `${prof?.path ?? label}: no attribute carries a count unit (C62) — the model does not say which fields are quantities` });
    }
    const byRef = ilSteps.filter((x) => !isRelated(x));
    if (byRef.length > 0) {
      const l0 = byRef[0]!.links.find((l) => l.basis === 'reference' && l.targets.some((t) => stepKeys.has(t)));
      const target = l0 === undefined ? '' : steps.find((x) => l0.targets.includes(x.key) && stepKeys.has(x.key))?.label ?? '';
      const recs = byRef.map((x) => recOf(x)).filter((r): r is NonNullable<typeof r> => r !== undefined);
      const prof = c.model.profiles.find((p) => p.profileId === str(c.site.sources.find((x) => x.sourceId === byRef[0]!.sourceId)?.json['profileRef']));
      inspectionLots.byReference = { field: l0?.field ?? '', target, count: byRef.length, values: codeListCounts(prof, recs.map((r) => r.data)), ...keys(byRef.map((x) => x.id)) };
      claims.set('il-reference', { statement: `${byRef.length} InspectionLot records name the order in ${l0?.field ?? '?'} — matched by value (${l0?.field ?? '?'} → ${target}, a declared reference), no graph path`, file: prof?.path ?? '', relation: '', basis: 'reference' });
    }
    if (related === 0 && byRef.length === 0) {
      const ils = recordsOf(idx, (_, label) => label === 'InspectionLot');
      const fieldCount = new Map<string, number>();
      for (const r of ils) for (const [fk, v] of Object.entries(r.data)) if (v === order) fieldCount.set(fk, (fieldCount.get(fk) ?? 0) + 1);
      const field = [...fieldCount].sort((a, b) => b[1] - a[1])[0]?.[0];
      unknown.push({ question: `which inspection lots belong to the order ${order}`, reason: `no model relation from InspectionLot to the order: its sources declare no edge to it and its records name no material lot or confirmation of it` });
      if (field !== undefined) {
        const hits = ils.filter((r) => r.data[field] === order);
        const prof = c.model.profiles.find((p) => p.profileId === str(c.site.sources.find((x) => x.sourceId === hits[0]!.sourceId)?.json['profileRef']));
        inspectionLots.byValue = { field, count: hits.length, values: codeListCounts(prof, hits.map((r) => r.data)), ...keys([...new Set(hits.map((r) => r.id))]) };
        const srcs = [...new Set(hits.map((r) => r.sourceId))];
        claims.set('il-value', { statement: `${hits.length} InspectionLot records carry the order number in ${field} — matched by value, NOT a relation of the model`, file: c.site.sources.find((x) => x.sourceId === srcs[0])?.path ?? '', relation: '', basis: 'value' });
      }
    }
    return { answer: answer<OrderContext>({ order: { sourceId: start.sourceId, id: start.id }, actual: actual.map(asStep), plan: plan.map(asStep), materialLots: { count: lots, byJobOrder, ...keys(lotIds) }, inspectionLots, ...(containment.length > 0 ? { containment } : {}), ...(responses.length > 0 ? { responses } : {}), ...(relatedLots !== undefined ? { relatedLots } : {}) }, [...claims.values()], unknown), held };
  }

  // F4 (0.7.2-j, live demo 18.11.2026: the first joined_records right after the start came back empty): while the broker is still scanned,
  // every answer that needs records says so — the result stays what is there so far; an empty one is no "nothing there"
  const loadingNote = <T>(a: Answer<T>): Answer<T> => {
    const l = opts.loading?.();
    if (l?.state !== 'scanning' || a.unknown.some((u) => /records still loading/.test(u.reason))) return a;
    // F9: while the broker is still read, no records and no counts — they would grow between two calls
    return { ...a, result: { loading: { streams: { done: l.done, of: l.streams } } } as unknown as T, claims: [], unknown: [...a.unknown, { question: 'are all records of the broker read', reason: `records still loading (${l.done} of ${l.streams} streams scanned) — no records and no counts are given until the scan is done; ask again in a minute` }] };
  };
  // 0.2.19 F7 (18.11.2026, owner: "ssot sind die git schemas", no plant facts in the skill): the site's sources of one profile, from git —
  // by profileId or by its kgNodeLabel / contract node label; fields = the sorted smAttribute names of each source's mappings
  const modelSources = (name: string): Answer<ModelSources> => {
    const c = cur();
    if (!c) return noModel();
    const k = contract(c.model);
    const profile = c.model.profiles.find((p) => p.profileId === name)
      ?? c.model.profiles.find((p) => p.json['kgNodeLabel'] === name || k.labelOf(p.profileId) === name);
    if (profile === undefined) return answer<ModelSources>(undefined, [], [{ question: `which profile is "${name}"`, reason: `no profile of the model has the id or the label "${name}"` }]);
    const label = str(profile.json['kgNodeLabel']) ?? k.labelOf(profile.profileId) ?? profile.profileId;
    const sources = c.site.sources.filter((x) => x.json['profileRef'] === profile.profileId).sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0))
      .map((x) => ({ sourceId: x.sourceId, file: x.path, sourceType: str(x.json['sourceType']) ?? '', fields: mappedFields(x) }));
    const claims: Claim[] = [{ statement: `${profile.profileId} (${label}) is a class of the standard`, file: profile.path, relation: 'profile', basis: 'model' },
      ...sources.map((x): Claim => ({ statement: `${x.sourceId} delivers ${label} (profileRef ${profile.profileId})`, file: x.file, relation: 'source profileRef → profile', basis: 'model' }))];
    const folder = `sites/${c.siteName}/sources`;
    const unknown: Unknown[] = sources.length > 0 ? [] : [{ question: `which source of site ${c.siteName} delivers ${label}`, reason: `no source in ${folder} has profileRef ${profile.profileId}` }];
    return answer<ModelSources>({ profileId: profile.profileId, label, sources }, claims, unknown);
  };

  // 0.2.19 F5 (18.11.2026, live demo: order_context said "no record of the order" — BUSINESS holds 1.94 M records, the scan reads 20 000
  // per stream and never sampled the rare ProductionOrder): a record answer loads what its question needs before it answers — the asked
  // record by its key, the sources its records join from whole (the newest first). Which sources, the model says: their profile (contract
  // node key) and their source edges; only IT sources (convention worlds.it.categories). Each key and source asked once within 120 s.
  const FILL_AGAIN_MS = 120000;
  const asked = new Map<string, { at: number; run: Promise<Unknown[]> }>();
  const once = (key: string, ask: () => Promise<Unknown[]>): Promise<Unknown[]> => {
    const now = Date.now();
    const a = asked.get(key);
    if (a !== undefined && now - a.at < FILL_AGAIN_MS) return a.run;
    const run = ask().catch((): Unknown[] => []);
    asked.set(key, { at: now, run });
    return run;
  };
  const fillRecord = (port: FillPort, sourceId: string, id: string) => once(`record\u0000${sourceId}\u0000${id}`, async () => {
    const n = await port.record(sourceId, id).catch(() => undefined);
    return n === undefined ? [{ question: `the record ${sourceId}/${id}`, reason: `${sourceId}/${id} could not be read from the broker` }] : [];
  });
  // F14 (owner 19.11.2026: „nach Auftrag oder Zeitfenster“): from = the window's start — read from then on (asked once per source and window)
  const fillIndexed = async (port: FillPort, node: string, value: string) => {
    let r: { pointers: number; read: number } | undefined;
    await once(`index\u0000${node}\u0000${value}`, async () => { r = await port.indexed!(node, value).catch(() => undefined); indexedDone.set(`${node}\u0000${value}`, r); return []; });
    return r ?? indexedDone.get(`${node}\u0000${value}`);
  };
  const indexedDone = new Map<string, { pointers: number; read: number } | undefined>();
  const fillSource = (port: FillPort, sourceId: string, from?: number) => once(`source\u0000${sourceId}${from !== undefined ? `\u0000${from}` : ''}`, async () => {
    const r = await port.source(sourceId, from !== undefined ? { from } : undefined).catch(() => undefined);
    if (r === undefined) return [{ question: `the records of ${sourceId}`, reason: `${sourceId} could not be read from the broker — its records may be missing from this answer` }];
    if (from !== undefined) return [];
    if (r.read < r.subjects) return [{ question: `are all records of ${sourceId} read`, reason: `${sourceId}: read ${r.read} of ${r.subjects} records (the newest) — older ones are not in this answer` }];
    return [];
  });
  // the model's view of the IT sources: profile, its contract node key, the keys its source edges point to
  const sourceGraph = (model: Model, site: Site) => {
    const nodes = isObj(model.contract?.json['nodes']) ? model.contract.json['nodes'] : {};
    const keyOf = (profileId: string | undefined) => { const n = Object.values(nodes).find((v): v is JsonObject => isObj(v) && v['profile'] === profileId); return n !== undefined ? str(n['key']) : undefined; };
    return site.sources.filter((x) => isItSource(model, x)).map((x) => {
      const targets = new Set<string>();
      for (const e of (Array.isArray(x.json['edges']) ? x.json['edges'] : []).filter(isObj)) {
        for (const a of alternativesOf(e) ?? [{ fkColumn: '', targetIdProp: e['targetIdProp'] }]) for (const t of [a.targetIdProp].flat()) if (typeof t === 'string') targets.add(t);
      }
      const profileId = str(x.json['profileRef']);
      return { sourceId: x.sourceId, profileId, key: keyOf(profileId), targets };
    });
  };
  const sourcesOfLabel = (model: Model, srcs: ReturnType<typeof sourceGraph>, label: string) => {
    const n = model.contract?.json['nodes'];
    const pid = isObj(n) && isObj(n[label]) ? str(n[label]['profile']) : undefined;
    return srcs.filter((x) => pid !== undefined && x.profileId === pid);
  };
  // 0.2.21 F15 (owner 19.11.2026: „prüfen, ob die geplante Maschinenklasse zum Arbeitsplan passt“): per plan record of the order (a record
  // whose source has a REQUIRES_* edge to equipment) the machine it plans (edge to the Machine key) and the class it plans (edge to the
  // EquipmentClass key); the machine's classes = every equipment_class_ref the model gives it (instance, its settings, …) and the codes of
  // the instances it is part of. Fits when the planned class is one of them; else unknown — a mismatch needs a declared membership
  const planCheck = (order: string): Answer<PlanCheck> => {
    const c = cur();
    if (!c) return noModel();
    const nodes = isObj(c.model.contract?.json['nodes']) ? c.model.contract.json['nodes'] : {};
    const keyOf = (label: string) => (isObj(nodes[label]) ? str((nodes[label] as JsonObject)['key']) : undefined);
    const mKey = keyOf('Machine') ?? 'element_id', cKey = keyOf('EquipmentClass') ?? 'equipment_class_id';
    const idx = session.records();
    const claims: Claim[] = [];
    const unknown: Unknown[] = [];
    const steps: PlanCheck['steps'] = [];
    const names = (v: unknown) => typeof v === 'string' && (v === order || v.startsWith(order + '.'));
    for (const src of c.site.sources) {
      const cms = Array.isArray(src.json['columnMappings']) ? src.json['columnMappings'].filter(isObj) : [];
      const fieldOf = (col: unknown) => (typeof col === 'string' ? str(cms.find((m) => m['column'] === col)?.['smAttribute']) : undefined);
      const eqEdges = (Array.isArray(src.json['edges']) ? src.json['edges'] : []).filter(isObj).filter((e) => /^REQUIRES_/.test(String(e['type'])) && /EQUIPMENT/.test(String(e['type'])));
      const mField = fieldOf(eqEdges.find((e) => [e['targetIdProp']].flat().includes(mKey))?.['fkColumn']);
      const cField = fieldOf(eqEdges.find((e) => [e['targetIdProp']].flat().includes(cKey))?.['fkColumn']);
      if (mField === undefined) continue;
      const ofSrc = idx === undefined ? [] : recordsOf(idx, (sourceId) => sourceId === src.sourceId);
      for (const rec of ofSrc.filter((r) => Object.values(r.data).some(names))) {
        const mv = str(rec.data[mField]);
        const res = mv !== undefined ? resolve(mv) : undefined;
        const inst = res !== undefined && !('why' in res) ? res.inst : undefined;
        const planned = cField !== undefined ? str(rec.data[cField]) : undefined;
        const classes = new Set<string>(inst !== undefined ? machineClassesOf(inst, c.site) : []);
        const list = [...classes];
        const verdict: PlanCheck['steps'][number]['verdict'] = planned !== undefined && inst !== undefined && classes.has(planned) ? 'fits' : 'unknown';
        steps.push({ sourceId: rec.sourceId, id: rec.id, ...(inst !== undefined ? { machine: inst.id } : {}), ...(planned !== undefined ? { plannedClass: planned } : {}), machineClasses: list, verdict });
        if (verdict === 'fits') claims.push({ statement: `${rec.sourceId}/${rec.id} plans ${inst!.id} in class ${planned} — it fits: ${inst!.id} is a ${planned} in the model`, file: src.path, relation: 'REQUIRES_EQUIPMENT Machine / EquipmentClass', basis: 'edge' });
        else if (inst === undefined) unknown.push({ question: `which machine ${rec.sourceId}/${rec.id} plans`, reason: mv === undefined ? `the record names no machine in ${mField}` : `"${mv}" resolves to no machine of the model` });
        else if (planned === undefined) unknown.push({ question: `which class the routing plans for ${rec.sourceId}/${rec.id}`, reason: cField === undefined ? `the source declares no REQUIRES_EQUIPMENT edge to EquipmentClass` : `the record names no class in ${cField}` });
        else unknown.push({ question: `does ${inst.id} fit class ${planned} (${rec.sourceId}/${rec.id})`, reason: `the model ties ${inst.id} to ${list.join(', ') || 'no class'}; no membership in ${planned} is declared — not decidable from the model` });
      }
    }
    if (steps.length === 0) unknown.push({ question: `the plan of ${order}`, reason: 'no plan record (with a REQUIRES_* edge to equipment) names the order on the broker' });
    return answer<PlanCheck>({ order, steps }, claims, unknown);
  };
  // F15 (owner 19.11.2026: „Maschinensignale über die Modell-ID mit abfragen (Zustand, Programm, Werkzeug)“): the machine's topics on the broker
  // F23 (owner's 8D test 20.11.: the signals decide D4): a machine's signals over a window come from UNSaC (unsac.query.signals), every page
  const signalsWindow = async (x: string, o: { from: number; to: number; match?: string; bucketMin?: number }): Promise<Answer<MachineSignals>> => {
    const q = { question: `the signals of ${x} over ${new Date(o.from).toISOString()} … ${new Date(o.to).toISOString()}` };
    const no = (why: string) => answer<MachineSignals>(undefined, [], [{ ...q, reason: why }]);
    if (opts.signals === undefined) return no('the signals over a window are not available on this broker (no connection) — they need UNSaC with unsac.query.signals; no signal is invented');
    type R = { element?: string; resolvedFrom?: string; zone?: string; signals?: WindowSignal[]; complete?: boolean; scanned?: number; next?: string | null; notes?: string[]; unavailable?: string; error?: string; why?: string };
    const ask = async (r: Record<string, unknown>): Promise<R> => { const y = await opts.signals!(r).catch((e: unknown) => ({ unavailable: (e as Error).message })); return (isObj(y) ? y : {}) as R; };
    const request = { element: x, from: new Date(o.from).toISOString(), to: new Date(o.to).toISOString(), ...(o.bucketMin !== undefined ? { bucketMin: o.bucketMin } : {}) };
    let first = await ask(request);
    // the hub's moment, not the request (a disk that stood still): asked once more. Without it one side of a comparison had no machine
    // signals while the same question got its answer a minute later for the other side
    if ((first as { timedOut?: unknown }).timedOut === true || transientRecordError(first as Record<string, unknown>)) first = await ask(request);
    if (typeof first.unavailable === 'string') return no(`${unansweredWhy(first, 'the signals query', 'UNSaC with unsac.query.signals')}; no signal is invented`);
    if (!Array.isArray(first.signals)) return no(`UNSaC refused the signals query: ${first.why ?? first.error ?? 'no answer'}`);
    const signals = [...first.signals];
    let scanned = first.scanned ?? 0;
    for (let next = first.next, n = 0; typeof next === 'string' && n < 200; n++) {
      const p = await ask({ cursor: next });
      if (!Array.isArray(p.signals)) return no(`a page of the signals query failed: ${p.why ?? p.unavailable ?? p.error ?? 'no answer'} — no part of the signals is given`);
      signals.push(...p.signals);
      next = p.next;
    }
    const keep = o.match !== undefined ? signals.filter((y) => y.attribute.toLowerCase().includes(o.match!.toLowerCase())) : signals;
    const elementId = first.element ?? x;
    const claims: Claim[] = [{ statement: `UNSaC read ${keep.length} signals of ${elementId}${first.resolvedFrom ? ` (found by ${first.resolvedFrom})` : ''} over ${new Date(o.from).toISOString()} … ${new Date(o.to).toISOString()} in zone ${first.zone ?? 'UTC'}: ${scanned} messages scanned`, file: '', relation: 'signals query (unsac.query.signals), read where the data is', basis: 'model' }];
    const unknown = first.complete === false ? [{ ...q, reason: `not complete: ${(first.notes ?? []).join('; ') || 'UNSaC marked the answer incomplete'}` }] : [];
    return answer<MachineSignals>({ elementId, signals: [], window: { from: new Date(o.from).toISOString(), to: new Date(o.to).toISOString(), ...(first.zone !== undefined ? { zone: first.zone } : {}), complete: first.complete !== false, scanned, signals: keep } }, claims, unknown);
  };
  const machineSignals = async (x: string, o: { at?: number; match?: string; from?: number; to?: number; bucketMin?: number } = {}): Promise<Answer<MachineSignals>> => {
    if (o.from !== undefined && o.to !== undefined) return signalsWindow(x, { from: o.from, to: o.to, ...(o.match !== undefined ? { match: o.match } : {}), ...(o.bucketMin !== undefined ? { bucketMin: o.bucketMin } : {}) });
    // S4 (own 8D run: the at-read timed out): with UNSaC's signals query, `at` is the value each signal held then — the window ending at `at`
    if (o.at !== undefined && opts.signals !== undefined) {
      const w = await signalsWindow(x, { from: o.at - 5 * 60e3, to: o.at, ...(o.match !== undefined ? { match: o.match } : {}) });
      const ws = w.result?.window;
      if (ws !== undefined) {
        const signals = ws.signals.map((y) => {
          const last = y.kind === 'numeric' ? y.numeric?.last ?? y.atFrom ?? undefined : (() => { const st = y.stretches?.at(-1); return st !== undefined ? { value: st.value, at: st.from } : undefined; })();
          return { attribute: y.attribute, value: last?.value, at: last?.at ?? '', topic: y.topic ?? '', ...(typeof y.unit === 'string' ? { unit: y.unit } : {}) };
        }).sort((p1, p2) => (p1.attribute < p2.attribute ? -1 : p1.attribute > p2.attribute ? 1 : 0));
        return answer<MachineSignals>({ elementId: w.result!.elementId, signals }, w.claims, w.unknown);
      }
      // without UNSaC's answer (none on this broker, or none in time) the value at `at` is read from the topics' histories instead
      if (!w.unknown.some((u) => /not available on this broker|did not answer .* in time/.test(u.reason))) return w;
    }
    const c = cur();
    if (!c) return noModel();
    const r = resolve(x);
    if ('why' in r) return answer<MachineSignals>(undefined, [], [{ question: `which machine is "${x}"`, reason: r.why }]);
    const elementId = elementIdOf(c.model, c.siteName, r.inst.id) ?? r.inst.id;
    const claims: Claim[] = [];
    const unknown: Unknown[] = [];
    const signals: MachineSignals['signals'] = [];
    const valueOf = (v: unknown) => (isObj(v) && Object.hasOwn(v, 'value') ? v['value'] : v);
    const t0s = Date.now();
    // 0.3.0 (QA journey on rc3): the machine's topics looked up in the session, not every topic of the hub gone over
    for (const t of session.topicsOf?.(r.inst.id) ?? session.topics()) {
      const rs = t.resolution;
      if (rs === undefined || rs.previous !== undefined || (rs.kind !== 'property' && rs.kind !== 'moved') || rs.instance.id !== r.inst.id) continue;
      const attr = rs.kind === 'property' ? rs.property.name : rs.attribute;
      if (o.match !== undefined && !attr.toLowerCase().includes(o.match.toLowerCase())) continue;
      let value: unknown, at: number | undefined;
      if (o.at === undefined) { value = t.last?.ok === true ? valueOf(t.last.value) : undefined; at = t.samples.at(-1)?.receivedAt; }
      else {
        if (Date.now() - t0s > AT_BUDGET_MS) { unknown.push({ question: `${attr} of ${r.inst.id} at ${new Date(o.at).toISOString()}`, reason: `not read: the history read took longer than ${AT_BUDGET_MS / 1000} s (without UNSaC's signals query each signal's history is read one by one)` }); continue; }
        const hist = opts.history !== undefined ? (await opts.history(t.topic).catch(() => [])).map((h) => { let v: unknown; try { v = valueOf(JSON.parse(new TextDecoder().decode(h.payload))); } catch { v = undefined; } return { receivedAt: h.receivedAt, value: v }; })
          : t.history.map((h) => ({ receivedAt: h.receivedAt, value: valueOf(h.value) }));
        const hit = hist.filter((h) => h.receivedAt <= o.at!).sort((a, b) => b.receivedAt - a.receivedAt)[0];
        if (hit === undefined) { unknown.push({ question: `${attr} of ${r.inst.id} at ${new Date(o.at).toISOString()}`, reason: `no value of ${t.topic} held for ${new Date(o.at).toISOString()} or before` }); continue; }
        value = hit.value; at = hit.receivedAt;
      }
      const unit = rs.kind === 'property' ? str(rs.property['unit']) : undefined;
      signals.push({ attribute: attr, value, at: at !== undefined ? new Date(at).toISOString() : '', topic: t.topic, ...(unit !== undefined ? { unit } : {}) });
      const src = c.site.sources.find((s) => s.json['instanceRef'] === r.inst.id && mappedFields(s).includes(attr));
      claims.push({ statement: `signal ${attr} of ${r.inst.id} on ${t.topic}${src ? ` (mapped by ${src.sourceId})` : ''}`, file: src?.path ?? (rs.kind === 'property' ? rs.profile.path : ''), relation: 'source mapping → profile attribute', basis: 'model' });
    }
    signals.sort((a, b) => (a.attribute < b.attribute ? -1 : a.attribute > b.attribute ? 1 : 0));
    if (signals.length === 0 && unknown.length === 0) unknown.push({ question: `the signals of ${r.inst.id}${o.match ? ` matching "${o.match}"` : ''}`, reason: 'no topic of this machine has arrived in this session' });
    return answer<MachineSignals>({ elementId, signals }, claims, unknown);
  };
  // F16: the app's gaps for Claude — topics the model does not know grouped by their reason (a device the model lacks: one line, counted);
  // every gap's items at most 100, the rest counted
  // F27 (own 8D run 3: 395 of 1,133 confirmations through the index, nothing said): the order's records per class, counted by UNSaC's
  // window query against those held; the field is the one the held records name the order in (their link to it)
  const countCheck = async (order: string): Promise<Unknown[]> => {
    await keysReady();
    const { answer: oc, held: heldBy } = await drainAsync(orderContextSteps(order));
    if (oc.result === undefined) return [];
    if (opts.window === undefined) return [{ question: `whether all records of ${order} were read`, reason: 'unchecked: UNSaC\'s window query is not available here — the counts are those the index gave' }];
    const orderRec = orderRecord(session.records(), order);
    const times = Object.values(orderRec?.data ?? {}).filter((v): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)).map((v) => Date.parse(v)).filter((t) => !Number.isNaN(t));
    const from = (times.length > 0 ? Math.min(...times) : Date.now() - 7 * 86400e3) - 86400e3;
    const out: Unknown[] = [];
    for (const r of oc.result.responses ?? []) {
      // 0.3.0 (QA journey on rc3): the records of the class that respond to the order, as order_context found them through the index —
      // not every record of the hub gone over (with a copy of its values) once per class
      const held = (heldBy?.get(r.label) ?? []).filter((x) => names(x.data, order));
      const field = held.length > 0 ? Object.entries(held[0]!.data).find(([, v]) => v === order)?.[0] : undefined;
      if (field === undefined) continue;
      const w = await opts.window({ class: r.label, from: new Date(from).toISOString(), to: new Date().toISOString(), count: true, groupBy: [], where: { [field]: order } }).catch(() => undefined);
      const g = isObj(w) && Array.isArray(w['groups']) ? (w['groups'] as { count?: number }[]) : undefined;
      if (g === undefined) { out.push({ question: `whether all ${r.label} records of ${order} were read`, reason: 'unchecked: the window query gave no count' }); continue; }
      const n = g.reduce((a, x) => a + (x.count ?? 0), 0);
      if (n > held.length) out.push({ question: `all ${r.label} records of ${order}`, reason: `${r.label}: ${held.length} of ${n} read — the index read is incomplete (UNSaC counts ${n} in the stream where ${field} = ${order}); sums and counts here cover the ${held.length} read` });
    }
    return out;
  };
  // context layer (owner 20.11.2026: „99% nach ISA-95“): the WorkRecord (ISA-95 2018 Part 4 / B2MML 0701) UNSaC builds for a spec and an
  // anchor — passed through as UNSaC gives it, every page; its entries are the context, nothing joined here
  // own 8D run 23.11.2026 (an order with 5,559 lots: 32 pages, 8 MB): every work_record call — the head, then each type a page at a time —
  // fetched the whole record again; one record is built once and kept 10 minutes for the same spec, anchor and window (a failure is not kept)
  const recordCache = new Map<string, { at: number; p: Promise<Answer<Record<string, unknown>>> }>();
  const workRecord = (req: { spec: string; anchor: { type: string; id: string }; from?: string; to?: string }): Promise<Answer<Record<string, unknown>>> => {
    const key = JSON.stringify([req.spec, req.anchor.type, req.anchor.id, req.from ?? null, req.to ?? null]);
    const hit = recordCache.get(key);
    if (hit !== undefined && Date.now() - hit.at < RECORD_KEEP_MS) return hit.p;
    const p = workRecordOnce(req);
    recordCache.set(key, { at: Date.now(), p });
    void p.then((a) => { if (a.result === undefined) recordCache.delete(key); }, () => recordCache.delete(key));
    return p;
  };
  const workRecordOnce = async (req: { spec: string; anchor: { type: string; id: string }; from?: string; to?: string }): Promise<Answer<Record<string, unknown>>> => {
    const q ={ question: `the work record ${req.spec} for ${req.anchor.type} ${req.anchor.id}` };
    const no = (why: string) => answer<Record<string, unknown>>(undefined, [], [{ ...q, reason: why }]);
    if (opts.record === undefined) return no('the work record query is not available on this broker (no connection) — it needs UNSaC with unsac.query.record');
    const ask = async (r: Record<string, unknown>) => { const y = await opts.record!(r).catch((e: unknown) => ({ unavailable: (e as Error).message })); return (isObj(y) ? y : {}) as Record<string, unknown>; };
    // own 8D run 24.11.2026 on PROD: the record came with 6,767 entries — every confirmation and lot, no inspection lot and no NCR — while
    // its counts name 421 inspection lots and 23 NCRs; minutes later the same record had all 7,604. The entries are checked against the
    // record's own counts per type; a short record is asked once more, and a gap that stays is said per type, never passed on as whole
    const key = 'entries';
    const fetchAll = async (): Promise<{ first: Record<string, unknown>; entries: unknown[] } | { why: string }> => {
      let first = await ask({ ...req });
      // QA review rc2 (8D on the live demo broker): UNSaC's walk failed on a hub TIMEOUT ({error: failed, why: TIMEOUT} after 11.6 s, the hub
      // busy filling its index) and the comparison went without its record, while the same call a minute later took 3.5 s — a failure of
      // the hub's moment (a TIMEOUT inside the walk, busy) is asked again after a pause; a refusal (unknown spec, bad anchor) is not
      for (const pause of RECORD_RETRY_MS) { if (!transientRecordError(first)) break; await new Promise((ok) => setTimeout(ok, pause)); first = await ask({ ...req }); }
      if (typeof first['unavailable'] === 'string') return { why: unansweredWhy(first, 'the work record query', 'UNSaC with unsac.query.record') };
      if (first['error'] !== undefined) return { why: `UNSaC refused the work record query: ${String(first['why'] ?? first['error'])}` };
      const entries = [...((first[key] as unknown[]) ?? [])];
      for (let next = first['next'], n = 0; typeof next === 'string' && n < 1000; n++) {
        const p = await ask({ cursor: next });
        if (!Array.isArray(p[key])) return { why: `a page of the work record failed: ${String(p['why'] ?? p['unavailable'] ?? p['error'] ?? 'no answer')} — no part of the record is given` };
        entries.push(...(p[key] as unknown[]));
        next = p['next'];
      }
      return { first, entries };
    };
    const shortOf = (first: Record<string, unknown>, entries: unknown[]): string[] => {
      const counts = isObj(first['counts']) ? first['counts'] : {};
      const got = new Map<string, number>();
      for (const e of entries) { const c = isObj(e) ? str(e['informationObjectType']) : undefined; if (c !== undefined) got.set(c, (got.get(c) ?? 0) + 1); }
      return Object.entries(counts).filter(([c, n]) => typeof n === 'number' && (got.get(c) ?? 0) < n).map(([c, n]) => `${c}: ${got.get(c) ?? 0} of ${n as number} entries came`);
    };
    let got = await fetchAll();
    if ('why' in got) return no(got.why);
    // UNSaC's walk has one time budget (opt-73 24.11., record.mjs: 20 s for the whole walk; the types after the cut stay empty and the head
    // says complete:false, "walk stopped after 20000 ms") — a record UNSaC calls incomplete is asked once more too, as a short one is
    if (got.first['complete'] === false || shortOf(got.first, got.entries).length > 0) { const again = await fetchAll(); if (!('why' in again)) got = again; }
    const { first, entries } = got;
    const short = shortOf(first, entries);
    const rec = { ...first, [key]: entries, next: null, ...(short.length > 0 ? { complete: false, notes: [...(Array.isArray(first['notes']) ? first['notes'] : []), ...short.map((s) => `not all entries came: ${s}`)] } : {}) };
    const claims: Claim[] = [{ statement: `UNSaC built the work record ${req.spec} for ${req.anchor.type} ${req.anchor.id}: ${entries.length} entries${typeof rec['complete'] === 'boolean' ? (rec['complete'] ? ', complete' : ', NOT complete') : ''} (ISA-95 Work Record: each entry is an information object reached from the anchor through the model's relations)`, file: '', relation: 'WorkRecord RECORDS (unsac.query.record)', basis: 'model' }];
    const unknown = rec['complete'] === false ? [{ ...q, reason: `not complete: ${(Array.isArray(rec['notes']) ? (rec['notes'] as unknown[]).join('; ') : '') || 'UNSaC marked the record incomplete'}` }] : [];
    return answer<Record<string, unknown>>(rec, claims, unknown);
  };
  // F22 (owner 20.11.2026: robust for every question, window figures summed where the data is): the window query of UNSaC central
  const windowQuery = async (req: Record<string, unknown>): Promise<Answer<WindowResult>> => {
    const q = { question: req['cursor'] !== undefined ? `the next page of a window query (cursor ${String(req['cursor'])})` : `${String(req['class'] ?? '?')} summed over ${String(req['from'] ?? '?')} … ${String(req['to'] ?? '?')}` };
    const na = (why: string) => answer<WindowResult>(undefined, [], [{ ...q, reason: `the window query is not available on this broker (${why}) — it needs UNSaC 0.7.7 (unsac.query.window); no figure without it, never summed from raw records here` }]);
    if (opts.window === undefined) return na('no broker connection');
    // A new window query asks for UNSaC's longest scan budget, because a window of several days of records needs it; with the old fixed
    // 20 s scan such windows came back incomplete. A cursor's next page is not a new scan, and an older UNSaC ignores the key.
    const ask = req['cursor'] !== undefined || req['budgetMs'] !== undefined ? req : { ...req, budgetMs: WINDOW_BUDGET_MS };
    const r = await opts.window(ask).catch((e: unknown) => ({ unavailable: (e as Error).message }));
    if (!isObj(r)) return na('no answer');
    // a timeout is no missing service: UNSaC did not answer in time (a window too large for its cap) — said as such
    if (r['timedOut'] === true || (typeof r['unavailable'] === 'string' && /timeout/i.test(r['unavailable']))) return answer<WindowResult>(undefined, [], [{ ...q, reason: `UNSaC's window query did not answer in time (${r['unavailable']}) — ask a smaller window or fewer groups; no figure without it, never summed from raw records here` }]);
    if (typeof r['unavailable'] === 'string') return answer<WindowResult>(undefined, [], [{ ...q, reason: `${unansweredWhy(r, 'the window query', 'UNSaC 0.7.7 (unsac.query.window)')}; no figure without it, never summed from raw records here` }]);
    if (r['error'] !== undefined) return answer<WindowResult>(undefined, [], [{ ...q, reason: `UNSaC refused the query: ${String(r['why'] ?? r['error'])}` }]);
    const w = r as unknown as WindowResult;
    const pg = w.page !== undefined && w.groupsTotal !== undefined ? ` (page: groups ${w.page.offset + 1}–${w.page.offset + w.page.count} of ${w.groupsTotal}${w.next ? `; next page: window_query with cursor ${w.next}` : ''})` : '';
    const claims: Claim[] = [{ statement: `UNSaC summed ${w.class} over ${w.from} … ${w.to} by ${w.time ?? 'its event time'} in zone ${w.zone ?? 'UTC'}: ${w.scanned ?? '?'} records scanned, ${w.groups.length} groups${pg}${w.asOf ? `, as of ${w.asOf}` : ''}`, file: '', relation: 'window query (unsac.query.window), summed where the data is', basis: 'model' }];
    const unknown = w.complete === false ? [{ ...q, reason: `not complete: ${(w.notes ?? []).join('; ') || 'UNSaC marked the answer incomplete'}` }] : [];
    return answer<WindowResult>(w, claims, unknown);
  };
  const modelGaps = async (): Promise<Answer<ModelGaps>> => {
    const c = cur();
    if (!c) return noModel();
    if (opts.gaps === undefined) return answer<ModelGaps>(undefined, [], [{ question: 'the gaps between model and broker', reason: 'computed by the Explorer app (Gaps tab); this server has none' }]);
    const raw = await opts.gaps().catch(() => []);
    const claims: Claim[] = [];
    const gaps: ModelGaps['gaps'] = raw.map((g) => {
      let items = g.items;
      if (g.kind === 'unknown-topics') {
        const by = new Map<string, number>();
        for (const it of g.items) { const i = it.lastIndexOf(' — '); const k = i >= 0 ? it.slice(i + 3) : it; by.set(k, (by.get(k) ?? 0) + 1); }
        items = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k}: ${n} topics`);
      }
      claims.push({ statement: g.title, file: g.evidence.find((e) => /git|sites\/|standard\//.test(e)) ?? '', relation: g.kind, basis: 'model' });
      return { kind: g.kind, severity: g.severity, title: g.title, items: items.slice(0, 100), ...(items.length > 100 ? { more: items.length - 100 } : {}) };
    });
    return answer<ModelGaps>({ gaps }, claims, []);
  };
  // 0.2.21 F12 (live run 19.11.2026: the first record questions after connecting answered "still loading"): every IT source of the site
  // asked once in the background, before Claude asks — the reads go on, a question within 120 s finds them (once)
  const warm = async (): Promise<void> => {
    const port = opts.fill;
    const c = cur();
    if (port === undefined || !c) return;
    // one after another (all at once blocked the app right after the scan, 19.11.); a question meanwhile starts its own source at once
    const ids = sourceGraph(c.model, c.site).map((x) => x.sourceId);
    void (async () => { for (const id of ids) await fillSource(port, id); })();
  };
  const fill = async (tool: string, args: Record<string, unknown>): Promise<Unknown[]> => {
    const port = opts.fill;
    const c = cur();
    if (port === undefined || !c) return [];
    const srcs = sourceGraph(c.model, c.site);
    // the sources whose edges point to the key of one of these
    const pointingTo = (to: typeof srcs) => { const keys = new Set(to.flatMap((x) => (x.key !== undefined ? [x.key] : []))); return srcs.filter((x) => [...x.targets].some((t) => keys.has(t))); };
    const records: { sourceId: string; id: string }[] = [];
    const sources = new Set<string>();
    if (tool === 'orderContext' && typeof args['order'] === 'string') {
      // the order by its key; whole: the sources that point to the order and to those (follow's two steps: confirmations, steps, job
      // orders), and the material lots and inspection lots order_context reads by their contract node
      const own = sourcesOfLabel(c.model, srcs, 'ProductionOrder');
      for (const x of own) records.push({ sourceId: x.sourceId, id: args['order'] });
      const step1 = pointingTo(own);
      for (const x of [...step1, ...pointingTo(step1), ...sourcesOfLabel(c.model, srcs, 'MaterialLot'), ...sourcesOfLabel(c.model, srcs, 'InspectionLot')]) if (!own.includes(x)) sources.add(x.sourceId);
    } else if (tool === 'follow' && (args['sourceId'] === undefined || args['sourceId'] === '') && typeof args['id'] === 'string' && args['id'] !== '') {
      // 0.2.19 F7: by key alone — the key asked of every IT source of the site (none guessed, none skipped)
      for (const x of srcs) records.push({ sourceId: x.sourceId, id: args['id'] });
    } else if (tool === 'follow' && typeof args['sourceId'] === 'string' && typeof args['id'] === 'string') {
      // the record by its key; whole: the sources with an edge to its profile, and those its own edges point to (equipment is no source)
      const self = srcs.find((x) => x.sourceId === args['sourceId']);
      records.push({ sourceId: args['sourceId'], id: args['id'] });
      if (self !== undefined) for (const x of [...pointingTo([self]), ...srcs.filter((y) => y.key !== undefined && y.key !== 'element_id' && self.targets.has(y.key))]) if (x !== self) sources.add(x.sourceId);
    } else if (tool === 'joinedRecords' && typeof args['element'] === 'string') {
      if ('why' in resolve(args['element'])) return [];   // no machine: its own answer says why, nothing to load
      // whole: the sources whose records name equipment (joinFields) where the model gives them an edge to it — a source edge to element_id,
      // or a contract edge of their node (or its parentType) to element_id. A Link the model keeps as a value only, whose edge lives in
      // another source (ProductionOrder.machine_ref: the SegmentRequirement's REQUIRES_EQUIPMENT), is no reason to read a source whole.
      const k = contract(c.model);
      const raw = (Array.isArray(k.json?.['edges']) ? k.json['edges'] : []).filter(isObj);
      const toElement = (e: JsonObject) => [e['targetIdProp']].flat().includes('element_id');
      for (const x of srcs) {
        if (joinFields(c.model, c.siteName, x.sourceId).length === 0) continue;
        const chain = k.chain(k.labelOf(x.profileId));
        if (x.targets.has('element_id') || raw.some((e) => typeof e['from'] === 'string' && chain.includes(e['from']) && toElement(e))) sources.add(x.sourceId);
      }
    } else return [];
    // F18 (owner: „Das 20.000-Limit … oberste Priorität“, index „will ich“): with the broker's pointer index the records of the target are read
    // completely by their keys — the order (then the records that name it and are themselves referenced: confirmations, steps), the machine
    // under each of its names, the record followed; the sources are then not read whole
    if (port.indexed !== undefined) {
      const k = contract(c.model);
      const targets: { node: string; value: string }[] = [];
      if (tool === 'orderContext' && typeof args['order'] === 'string') targets.push({ node: 'ProductionOrder', value: args['order'] });
      if (tool === 'joinedRecords' && typeof args['element'] === 'string') {
        const r = resolve(args['element']);
        if (!('why' in r)) {
          const nodes = k.chain(k.labelOf(str(r.inst['class'])));
          const names = [r.inst.id, ...(typeof r.inst['code'] === 'string' ? [r.inst['code'] as string] : []), ...identityOf(c.model, c.siteName, r.inst).identity.map((x) => x.name)];
          for (const n of nodes) for (const v of new Set(names)) targets.push({ node: n, value: v });
        }
      }
      if (tool === 'follow' && typeof args['id'] === 'string' && args['id'] !== '') {
        const self = srcs.find((x) => x.sourceId === args['sourceId']);
        const labels = self !== undefined ? [k.labelOf(self.profileId)] : srcs.map((x) => k.labelOf(x.profileId));
        for (const l of new Set(labels)) if (l !== undefined) targets.push({ node: l, value: args['id'] });
      }
      // F18b (run 3, 20.11.: order_context „timed out" — the index path had no budget): the index reads within the fill's budget too; what is
      // not read by then goes on in the background (asked once) and is named as still loading
      const t0i = Date.now(), totalI = opts.fillBudgetMs ?? FILL_BUDGET_MS;
      const leftI = () => Math.max(0, totalI - (Date.now() - t0i));
      const within = <T>(p: Promise<T>): Promise<T | 'late'> => Promise.race([p, new Promise<'late'>((r) => setTimeout(() => r('late'), leftI()))]);
      const first = await within(Promise.all(targets.map((t) => fillIndexed(port, t.node, t.value))));
      if (first === 'late') return [{ question: `the records that name ${targets[0]?.value ?? 'the target'}`, reason: `${targets[0]?.value ?? 'the target'} is still loading from the broker's index (not read within ${Math.round(totalI / 1000)} s) — no records and no counts until it is read; ask again in a minute` }];
      if (first.some((x) => x !== undefined)) {
        if (tool === 'orderContext' && typeof args['order'] === 'string') {
          // the second level: records of the order that other records reference (a confirmation its inspection lots, a step its lots)
          const referenced = new Set<string>();
          for (const e of (Array.isArray(k.json?.['edges']) ? k.json['edges'] : []).filter(isObj)) for (const t of [e['to']].flat()) if (typeof t === 'string') referenced.add(t);
          const rts = k.json?.['refTargets'];
          if (isObj(rts)) for (const spec of Object.values(rts)) if (isObj(spec) && Array.isArray(spec['targets'])) for (const t of spec['targets']) { const n = typeof t === 'string' ? t : isObj(t) ? str(t['node']) : undefined; if (n !== undefined) referenced.add(n); }
          const order = args['order'];
          // the order's own class is the first level, read above; the rest are the classes other records reference
          const idx = session.records();
          const cand = idx === undefined ? [] : await recordsOfStepped(idx, (_, label) => label !== undefined && label !== 'ProductionOrder' && referenced.has(label), (r) => names(r.data, order));
          // the smaller classes first (a confirmation before hundreds of lots), at most 2 000 index reads
          const size = new Map<string, number>();
          for (const r of cand) size.set(r.label!, (size.get(r.label!) ?? 0) + 1);
          // a class with more than 300 records of the order (its lots) is not read one by one — what references them names the order or a
          // confirmation of it, which the first level and the small classes already read; said as an unknown
          const big = [...size].filter(([, n]) => n > 300).map(([l]) => l);
          const lvl2 = cand.filter((r) => !big.includes(r.label!)).sort((a, b) => (size.get(a.label!) ?? 0) - (size.get(b.label!) ?? 0));
          let next = 0;
          // 0.2.22 L: 24 index reads at a time (each is ~4 round trips to the broker, the time is its answer time)
          const all = Promise.all(Array.from({ length: 24 }, async () => { while (next < lvl2.length) { const r = lvl2[next++]!; await fillIndexed(port, r.label!, r.keyValue); } }));
          const skipped = big.map((l) => ({ question: `what references each of the ${size.get(l)} ${l} records of ${order}`, reason: `not read record by record (${size.get(l)} records) — what names the order or its confirmations is read; a reference only to one of these records is not` }));
          if ((await within(all)) === 'late') return [...skipped, { question: `the records that reference the records of ${order}`, reason: `${order} is still loading from the broker's index (${next} of ${lvl2.length} records read within ${Math.round(totalI / 1000)} s) — no counts until it is read; ask again in a minute` }];
          return skipped;
        }
        return [];
      }
    }
    // F14: the window — joinedRecords' from; for an order its own earliest time (a date of its record, read by key first) minus one day
    let from = typeof args['from'] === 'number' ? args['from'] : undefined;
    const recRuns = records.map((r) => ({ name: `${r.sourceId}/${r.id}`, q: `the record ${r.sourceId}/${r.id}`, run: fillRecord(port, r.sourceId, r.id) }));
    if (tool === 'orderContext' && typeof args['order'] === 'string') {
      await Promise.race([Promise.all(recRuns.map((x) => x.run)), new Promise((r) => setTimeout(r, Math.min(opts.fillBudgetMs ?? FILL_BUDGET_MS, 10000)))]);
      await keysReady();
      const rec = orderRecord(session.records(), args['order']);
      const times = Object.values(rec?.data ?? {}).filter((v): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)).map((v) => Date.parse(v)).filter((t) => !Number.isNaN(t));
      if (times.length > 0) from = Math.min(...times) - 24 * 3600e3;
    }
    // F8: every key and source asked at once; the answer waits at most the budget — a read not done by then goes on (asked once, so the
    // next question within 120 s gets it) and is named as an unknown
    const runs = [...recRuns, ...[...sources].map((x) => ({ name: x, q: `the records of ${x}`, run: fillSource(port, x, from) }))];
    // F9: first the broker's scan — waited for within the same budget, so the answer comes from everything the broker holds
    const t0 = Date.now(), total = opts.fillBudgetMs ?? FILL_BUDGET_MS;
    while (opts.loading?.()?.state === 'scanning' && Date.now() - t0 < total) await new Promise((r) => setTimeout(r, 100));
    const budget = Math.max(0, total - (Date.now() - t0));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), budget); });
    const done = await Promise.all(runs.map((x) => Promise.race([x.run, late])));
    clearTimeout(timer);
    const unknown: Unknown[] = [];
    done.forEach((d, i) => {
      if (d === 'late') unknown.push({ question: runs[i]!.q, reason: `${runs[i]!.name} is still loading from the broker (not read within ${Math.round(budget / 1000)} s) — its records may be missing from this answer; ask again in a minute` });
      else unknown.push(...d);
    });
    return unknown;
  };

  return {
    resolveName, elementOf, getElement, activeLimits, limitsAt, checkEdge, fill, warm, modelSources, planCheck, machineSignals, modelGaps, windowQuery, countCheck, workRecord, joinedRecords,
    follow: (...a: Parameters<typeof follow>) => loadingNote(follow(...a)),
    followAsync: async (sourceId: string, id: string, depth = 1) => { await keysReady(); return loadingNote(await drainAsync(followWithSteps(sourceId, id, depth))); },
    recordHistory: async (...a: Parameters<typeof recordHistory>) => loadingNote(await recordHistory(...a)),
    orderContext: (...a: Parameters<typeof orderContext>) => loadingNote(orderContext(...a)),
    orderContextAsync: async (order: string) => { await keysReady(); return loadingNote((await drainAsync(orderContextSteps(order))).answer); },
  };
}

/** the work record as Claude reads it (own 8D run 21.11.2026: an order with 1,515 lots gave a 2.8 MB answer, which Claude Code saved to a
 * file and never read — it fell back to order_context): without `type` the record's head, its counts per type and five keys each, no
 * entries; with `type` (a class or its ISA-95 type) the entries of that type with their data, a page at a time */
export function recordPage(rec: Record<string, unknown>, o: { type?: string; offset?: number; limit?: number }): Record<string, unknown> {
  type E = { informationObjectType?: string; isa95InformationObjectType?: string; object?: { id?: string } };
  const entries = (Array.isArray(rec['entries']) ? rec['entries'] : []) as E[];
  const { entries: _e, next: _n, page: _p, groupsTotal: _g, ...head } = rec;
  if (o.type === undefined) {
    const types = new Map<string, { class: string; isa95?: string; entries: number; keys: string[] }>();
    for (const e of entries) {
      const c = e.informationObjectType ?? '?';
      const t = types.get(c) ?? { class: c, ...(e.isa95InformationObjectType !== undefined ? { isa95: e.isa95InformationObjectType } : {}), entries: 0, keys: [] };
      t.entries++;
      if (t.keys.length < 5 && e.object?.id !== undefined) t.keys.push(e.object.id);
      types.set(c, t);
    }
    return { ...head, entriesTotal: entries.length, types: [...types.values()], read: 'the entries of one type with their data and paths: work_record again with the same spec and anchor plus type = the class (or its ISA-95 type), offset and limit (≤ 500) for the next page' };
  }
  const want = o.type.toLowerCase();
  const mine = entries.filter((e) => (e.informationObjectType ?? '').toLowerCase() === want || (e.isa95InformationObjectType ?? '').toLowerCase() === want);
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(500, Math.max(1, o.limit ?? 100));
  const page = mine.slice(offset, offset + limit);
  return { ...head, type: o.type, entriesOfType: mine.length, page: { offset, count: page.length }, entries: page, nextOffset: offset + page.length < mine.length ? offset + page.length : null };
}

/** the classes the model ties a machine to: its own class (equipmentClass since core 6.5.0 / werk1 0.7.8 — ISA-95 Part 2
 *  Equipment.EquipmentClassID; earlier equipment_class_ref), the class a settings file names, every parent class of those (the equipment
 *  class source's `parent`: SGM-1300 → POOL-SGM) and the places above it (partOf). Own comparison runs 21.11.2026: plan_check said
 *  "sgm-006 not in POOL-SGM" although 0.7.8 declares sgm-006 equipmentClass SGM-1300, a child of POOL-SGM — the new field was not read. */
export function machineClassesOf(inst: Record<string, unknown>, site: { instances: Record<string, unknown>[]; files: { json: Record<string, unknown> }[] }): string[] {
  const s = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
  const classes = new Set<string>();
  for (const v of [inst['equipmentClass'], inst['equipment_class_ref'], inst['equipmentClassRef']]) { const x = s(v); if (x) classes.add(x); }
  for (const f of site.files) if (f.json['instanceRef'] === inst['id'] && s(f.json['equipment_class_ref'])) classes.add(f.json['equipment_class_ref'] as string);
  // the class tree: every record of a source that lists equipment classes with a parent
  const parent = new Map<string, string>();
  for (const f of site.files) for (const r of Array.isArray(f.json['records']) ? f.json['records'] : []) {
    if (r === null || typeof r !== 'object') continue;
    const id = s((r as Record<string, unknown>)['equipment_class_id']), up = s((r as Record<string, unknown>)['parent']);
    if (id && up) parent.set(id, up);
  }
  for (const c0 of [...classes]) { let c: string | undefined = c0; for (let i = 0; c !== undefined && i < 20; i++) { c = parent.get(c); if (c) classes.add(c); } }
  let p = s(inst['partOf']);
  for (let i = 0; p !== undefined && i < 20; i++) { const up = site.instances.find((x) => x['id'] === p); if (!up) break; classes.add(String(up['id'])); const code = s(up['code']); if (code) classes.add(code); p = s(up['partOf']); }
  return [...classes];
}
