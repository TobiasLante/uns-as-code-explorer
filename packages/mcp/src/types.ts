// The contract of @uns-explorer/mcp (feat/mcp, opt-b3, 17.11.2026). Written by the orchestrator; tools.ts implements it, apps/mcp
// serves it over MCP stdio. READ ONLY: no tool writes to a broker, a system or the repository.
// Every answer says what it rests on: claims carry the file and the ISA-95 relation (a triple of standard/contract.json, or a
// declared name → element_id mapping); what the model cannot answer is an unknown with its reason — never a guess.
import type { JsonObject } from '@uns-explorer/model-git';

/** the model an answer came from */
/** standard = standard/standard.json "version" (7.3.0 for core 6.3.0). The core version is no field of the model; never call the
 *  standard version "core" (opt-b3 fix 17.11.: the first contract had core: '7.3.0'). */
export interface ModelRef { branch: string; commit: string; standard: string }

/** what a claim rests on — the same words as FollowLink.basis / JoinedRecord.how, plus "model" for a file of the model itself */
/** 'element' (0.7.2-j J5): the record's own envelope element_id named the element (the IT edge resolved it from git) */
export type Basis = 'model' | 'edge' | 'relationship' | 'target' | 'reference' | 'resolved' | 'value' | 'element';

export interface Claim {
  statement: string;
  /** repo-relative file of the model, e.g. "sites/werk1/sources/rest/erp-segment-responses.json" */
  file: string;
  /** "SegmentResponse ACTUAL_EQUIPMENT Machine" (a contract triple, From TYPE To) or "name → element_id (<via>)" */
  relation: string;
  basis: Basis;
  /** "plan" for REQUIRES_* / SPECIFIES_*, "actual" for ACTUAL_*; absent where the distinction does not apply */
  stage?: 'plan' | 'actual';
}

export interface Unknown { question: string; reason: string }

export interface Answer<T> {
  /** absent when the question has no answer in the model (then unknown is not empty) */
  result?: T;
  claims: Claim[];
  unknown: Unknown[];
  model: ModelRef;
}

export interface ResolvedName {
  name: string;
  elementId: string;
  /** the instance id */
  id: string;
  via: 'id' | 'code' | 'erp' | 'alias' | 'opcua';
}

export interface Element {
  elementId: string;
  id: string;
  code: string;
  /** profileId of the instance's class, e.g. SMProfile-InjectionMoldingMachine */
  class: string | null;
  equipmentLevel: string;
  /** instance ids from the element up to the root, the element first */
  partOf: string[];
  /** the instance file */
  file: string;
  /** 0.2.19 F6: the sources bound to the element (instanceRef = its instance id), by sourceId; [] when none */
  sources: ElementSource[];
  /** 0.2.22 F21: every other field the instance carries, as its file has it (e.g. a site's timeZone); {} when none */
  attributes: Record<string, unknown>;
}

/** 0.2.19 F6 (18.11.2026): one source bound to an element — signals = the sorted smAttribute names of its nodeMappings / dataItemMappings /
 *  columnMappings */
export interface ElementSource { sourceId: string; file: string; sourceType: string; dataCategory: string; signals: string[] }

export interface RecordRef {
  sourceId: string;
  id: string;
  profileId: string;
  /** ms since epoch, the record's time on the broker */
  at: number;
  /** the contract triple that joins it, e.g. "SegmentResponse ACTUAL_EQUIPMENT Machine"; for a resolved Link: "<Entity>.<field> → element_id";
   *  for how 'element' (0.7.2-j J5): "<Entity>.element_id" — the record's envelope names the element */
  relation: string;
  how: 'edge' | 'resolved' | 'element' | 'reference';
  data: JsonObject;
}

/** F3 (0.7.2-j): values = per enum property of the group's profile (a code list in git) the counts of its values over ALL joined records */
export interface JoinedRecords { elementId: string; groups: { profileId: string; count: number; records: RecordRef[]; values: Record<string, Record<string, number>> }[];
  /** F13: records naming the machine only through a declared refOnly reference — matched by value, no graph path */
  byReference?: { profileId: string; field: string; target: string; count: number; values: Record<string, Record<string, number>>; ids: string[]; more?: number }[] }

export interface FollowStepOut {
  sourceId: string;
  id: string;
  profileId: string;
  /** absent for the start */
  via?: { from: string; relation: string; basis: 'edge' | 'relationship' | 'target' | 'reference' | 'value'; direction: 'out' | 'in'; field: string };
  /** F1 (0.7.2-j): the equipment this record names — its envelope element_id (how 'element') or a source edge to equipment resolved through the
   *  model's name table (how 'edge'); absent when it names none or a name the model lacks (then an unknown) */
  element?: { elementId: string; id: string; field: string; relation: string; stage?: 'plan' | 'actual'; how: 'element' | 'edge' };
  /** F16 (owner 20.11.2026: „der Erstellzeitpunkt des Loses kommt nicht zurück“): the record's fields as it was sent */
  data?: Record<string, unknown>;
}

export interface Band {
  /** e.g. "recipe:mould_temp_band" or "capability:injection_speed" */
  ref: string;
  value: unknown;
  toleranceSource?: string;
  capability?: JsonObject;
  /** 0.2.22 (opt-81 20.11.: „compare only bands the class declares, never undeclared monitored values“): a recipe value the machine's
   *  class checks by a rule (valueFrom recipe:<ref>) — undeclared values are carried but no limit of the class */
  declared?: boolean;
  /** 0.2.22 F26 (own 8D run 2: „the recipe gives these bands without a unit“): the recipe parameter whose valueFrom is this band — its unit
   *  (UN/ECE), the signal it bands (smAttribute) and its setpoint (soll) */
  unit?: string;
  signal?: string;
  setpoint?: unknown;
  /** where it comes from */
  owner: 'recipe' | 'settings';
  file: string;
}

export interface ActiveLimits {
  /** owner: the file's "owner" verbatim (e.g. "Process Engineering", "Maintenance") — absent when the file names none, never a default */
  recipe?: { recipeId: string; version: string; match: JsonObject; file: string; owner?: string };
  settings?: { settingsId: string; version: string; file: string; owner?: string };
  bands: Band[];
  /** 0.2.21 F10: the versions are those in git at `at` — the commit of each file then (date = committer time, ISO UTC) */
  asOf?: { at: string; recipe?: { commit: string; date: string }; settings?: { commit: string; date: string } };
}

export type EdgeCheck =
  | { verdict: 'conform'; triple: string }
  /** the contract's aliases / edgeAliases give the conformant form */
  | { verdict: 'alias'; asked: string; use: string; source: 'aliases' | 'edgeAliases' }
  | { verdict: 'not-in-contract'; asked: string };


/** 0.7.2-j J5c (owner 17.11.2026: an order planned on sgm-004, continued on sgm-005 — the plan history stays): one version of a record */
export interface RecordVersion {
  /** stream sequence */
  seq: number;
  /** ms since epoch (Uns-Stored-At, else the stream time) */
  at: number;
  eventType: string;
  /** the walk's re-sends of this unchanged version (consecutive equal Nats-Msg-Id), folded */
  repeats: number;
  /** the fields whose value differs from the previous version: field → [before, after]; the first version: {} */
  changed: Record<string, [unknown, unknown]>;
  data: JsonObject;
}
export interface RecordHistory { sourceId: string; id: string; versions: RecordVersion[] }
/** where the broker's versions of one record subject come from (connector-nats historyOf); absent ⇒ record history unknown */
export type HistoryPort = (subject: string) => Promise<{ seq: number; receivedAt: number; msgId: string; payload: Uint8Array; repeats: number }[]>;

/** order_context (0.7.2-j, owner 17.11.2026 "ich will alles gemacht wissen"): one order for an 8D D2/D3 in one call */
export interface OrderStep { sourceId: string; id: string; element?: { elementId: string; id: string; field: string; relation: string; stage?: 'plan' | 'actual'; how: 'element' | 'edge' } }
export interface OrderContext {
  order: { sourceId: string; id: string } | null;
  /** the confirmations that respond to the order, each with the machine it ran on (actual) */
  actual: OrderStep[];
  /** the job orders / steps of the order, each with its planned machine (plan) */
  plan: OrderStep[];
  /** material lots linked to the order's job orders (REQUIRES_MATERIAL, plan) */
  materialLots: { count: number; byJobOrder: Record<string, number>; ids?: string[]; more?: number };
  /** F17: the records that respond to the order (RESPONDS_TO), per class: count, per machine, sums of count-unit attributes, code lists, keys */
  responses?: { label: string; count: number; byMachine: Record<string, number>; sums: Record<string, number>; values: Record<string, Record<string, number>>; ids: string[]; more?: number }[];
  /** F16: the keys of the inspection lots on the graph path (related) */
  relatedLots?: { ids: string[]; more?: number; values: Record<string, Record<string, number>> };
  /** 0.2.22 F25 (skill rule 16, own 8D runs): the inspection lots with REJECT/REWORK and the lot each tests — status and location as recorded */
  containment?: { inspectionLot: string; decision: string; lot?: { id: string; values?: Record<string, unknown>; location?: unknown } }[];
  /** related = through a model relation; byValue = matched by a field value, no model relation (basis value), counted per code list */
  inspectionLots: { related: number; byReference?: { field: string; target: string; count: number; values: Record<string, Record<string, number>>; ids: string[]; more?: number }; byValue?: { field: string; count: number; values: Record<string, Record<string, number>>; ids: string[]; more?: number } };
}

/** 0.2.19 F5 (18.11.2026, live demo: order_context said "no record of the order" although the broker held it — the scan never read the
 *  rare kind): where a record answer loads what its question needs before it answers. record = one record by its key (session.loadRecords:
 *  how many messages came); source = a whole source, the newest first (session.loadSource: subjects held, subjects read; undefined = it
 *  could not be read). Absent ⇒ nothing is loaded (a replay is read whole before the server answers). */
export interface FillPort {
  record(sourceId: string, id: string): Promise<number | undefined>;
  /** 0.2.21 F14: from = the window's start (epoch ms) — the source read from then on, not its newest */
  source(sourceId: string, opts?: { from?: number }): Promise<{ subjects: number; read: number } | undefined>;
  /** 0.2.21 F18: every record the broker's pointer index lists for a target (node, key) — complete; undefined = no index on the broker */
  indexed?(node: string, value: string): Promise<{ pointers: number; read: number } | undefined>;
}
/** the record tools that fill first, with their arguments */
export type FillTool = 'orderContext' | 'follow' | 'joinedRecords';

/** The contract of the UNS-as-Code MCP server: every question the model can answer, as a method.
 *  Each method returns an Answer whose claims say what they rest on (a file, a relation, a basis);
 *  what the model cannot answer is an unknown with its reason — never a guess. */
export interface UnsContext {
  resolveName(name: string): Answer<ResolvedName>;
  /** Returns the element_id a name resolves to (the same value as resolveName's result), or undefined. It is a lookup in the model's name
   *  table and builds no answer or explanation, so it is cheap enough for checks that run on every value of thousands of records
   *  (the answer check, the linked exports). */
  elementOf(name: string): string | undefined;
  getElement(nameOrElementId: string): Answer<Element>;
  /** inSteps: the same answer with the event loop let through while every record is read — the app's main process asks for it so */
  joinedRecords(nameOrElementId: string, opts: { from?: number; to?: number; profileId?: string; limit?: number; inSteps: true }): Promise<Answer<JoinedRecords>>;
  joinedRecords(nameOrElementId: string, opts?: { from?: number; to?: number; profileId?: string; limit?: number }): Answer<JoinedRecords>;
  follow(sourceId: string, id: string, depth?: number): Answer<FollowStepOut[]>;
  /** the same follow with the event loop let through while it walks — the app's main process asks this one */
  followAsync?(sourceId: string, id: string, depth?: number): Promise<Answer<FollowStepOut[]>>;
  activeLimits(nameOrElementId: string, opts?: { article?: string; at?: number; operation?: string }): Answer<ActiveLimits>;
  /** 0.2.21 F10: the limits in force at `at` — the recipe and settings versions in git then (needs the model's git history) */
  limitsAt?(nameOrElementId: string, opts: { article?: string; at?: number; operation?: string }): Promise<Answer<ActiveLimits>>;
  /** 0.2.21 F12: every IT source of the site asked once in the background (no fill port: nothing) */
  warm?(): Promise<void>;
  /** 0.2.21 F15 (owner 19.11.2026): the plan of an order against the routing — per plan record its planned machine and planned class, the
   *  classes the model ties the machine to, and whether the class fits (fits / unknown; mismatch only against a declared membership) */
  planCheck?(order: string): Answer<PlanCheck>;
  /** 0.2.21 F15 (owner 19.11.2026: „Maschinensignale über die Modell-ID … Zustand, Programm, Werkzeug“): the machine's signals on the
   *  broker by its model id; match narrows by attribute name; at = the value held then (the broker's history of the topic) */
  machineSignals?(nameOrElementId: string, opts?: { at?: number; match?: string; from?: number; to?: number; bucketMin?: number }): Promise<Answer<MachineSignals>>;
  /** 0.2.21 F16 (owner 20.11.2026: „ein Gerät schickt Signale, und das Modell kennt es nicht … müsste das Modell als Erstes melden“): the app's
   *  gaps between model and broker — topics the model does not know grouped by reason, silent machines, programs without recipe, … */
  modelGaps?(): Promise<Answer<ModelGaps>>;
  /** 0.2.22 F22: figures over a time window, summed by UNSaC where the data is */
  windowQuery?(req: Record<string, unknown>): Promise<Answer<WindowResult>>;
  checkEdge(from: string, type: string, to: string): Answer<EdgeCheck>;
  /** 0.7.2-j J5c: every version of one record (all its eventType subjects, merged in stream order) */
  recordHistory(sourceId: string, id: string): Promise<Answer<RecordHistory>>;
  /** 0.7.2-j: the order in one call (plan, actual machines, material lots, inspection lots) */
  orderContext?(order: string): Answer<OrderContext>;
  /** the same context with the event loop let through while the order is followed — the app's main process asks this one */
  orderContextAsync?(order: string): Promise<Answer<OrderContext>>;
  /** 0.2.22 F27: the order's records per class counted by UNSaC's window query against those held — a gap is an unknown */
  countCheck?(order: string): Promise<Unknown[]>;
  /** 0.2.22 context layer (ISA-95 Work Record): the WorkRecord of a WorkRecordSpecification for an anchor, every page */
  workRecord?(req: { spec: string; anchor: { type: string; id: string }; from?: string; to?: string }): Promise<Answer<Record<string, unknown>>>;
  /** 0.2.19 F5: load what the tool's answer needs (orderContext {order}, follow {sourceId, id}, joinedRecords {element}) — each record key
   *  and each source asked once within 120 s; the unknowns: a source read only in part (the newest) or not at all. [] without a fill port */
  fill?(tool: FillTool | string, args: Record<string, unknown>): Promise<Unknown[]>;
  /** 0.2.19 F7: the site's sources of a profile (profileId or label), from git */
  modelSources?(profile: string): Answer<ModelSources>;
}

/** 0.2.19 F7 (18.11.2026): which sources of the site deliver a profile — fields = the sorted smAttribute names of each source's mappings */
export interface ModelSources { profileId: string; label: string; sources: { sourceId: string; file: string; sourceType: string; fields: string[] }[] }

/** 0.2.21 F15 */
export interface PlanCheck { order: string; steps: { sourceId: string; id: string; machine?: string; plannedClass?: string; machineClasses: string[]; verdict: 'fits' | 'unknown' | 'mismatch' }[] }
/** 0.2.22 F23: one signal over a window (UNSaC unsac.query.signals) — numeric statistics or the state stretches */
export interface WindowSignal { attribute: string; topic?: string; unit?: string | null; kind: 'numeric' | 'state'; numeric?: { count: number; min: number; max: number; avg: number; first?: { value: unknown; at: string }; last?: { value: unknown; at: string } } | null; atFrom?: { value: unknown; at: string } | null; buckets?: { from: string; to: string; count: number; min: number | null; max: number | null; avg: number | null }[]; stretches?: { value: unknown; from: string; to: string }[] }
export interface MachineSignals { elementId: string; signals: { attribute: string; value: unknown; at: string; topic: string; unit?: string }[]; window?: { from: string; to: string; zone?: string; complete: boolean; scanned?: number; signals: WindowSignal[] } }
export interface ModelGaps { gaps: { kind: string; severity: string; title: string; items: string[]; more?: number }[] }
/** F16: the app's gaps (the Gaps tab), as computed there */
/** 0.2.22 F22 (owner 20.11.2026, decision: window questions summed in UNSaC central): the window query — the request as the contract
 *  of opt-81 0.7.7 (unsac.query.window) has it; the reply, a rejection { error, why }, or { unavailable } */
export type WindowPort = (req: Record<string, unknown>) => Promise<unknown>;
/** 0.2.22 F23: the signals query of UNSaC (unsac.query.signals) */
export type SignalsPort = (req: Record<string, unknown>) => Promise<unknown>;
/** 0.2.22 context layer: UNSaC's work record query (unsac.query.record) */
export type RecordPort = (req: Record<string, unknown>) => Promise<unknown>;
export interface WindowGroup { key: Record<string, unknown>; count: number; sums?: Record<string, { value: number; unit: string | null }> }
export interface WindowResult { class: string; from: string; to: string; time?: string; zone?: string; groups: WindowGroup[]; complete: boolean; scanned?: number; ms?: number; asOf?: string; source?: string; notes?: string[]; groupsTotal?: number; page?: { offset: number; count: number }; next?: string | null }
export type GapsPort = () => Promise<{ kind: string; severity: string; title: string; evidence: string[]; items: string[] }[]>;
