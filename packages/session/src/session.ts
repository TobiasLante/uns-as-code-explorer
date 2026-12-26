import { TopicTree } from '@uns-explorer/core';
import type { Message } from '@uns-explorer/core';
import { isSafeSubject } from '@uns-explorer/connector-api';
import type { ConnectOptions } from '@uns-explorer/connector-api';
import { decodeWith } from '@uns-explorer/decoder-api';
import { classify } from '@uns-explorer/classify';
import type { ClassifyInput } from '@uns-explorer/classify';
import { assess } from '@uns-explorer/quality';
import type { QualityReport, Sample } from '@uns-explorer/quality';
import type { Value } from '@uns-explorer/decoder-api';
import type { Model } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '@uns-explorer/model-match';
import type { SubjectPattern } from '@uns-explorer/model-match';
import { createRecordIndex, inSlices, mergedSteps } from '@uns-explorer/records';
import type { RecordIndex } from '@uns-explorer/records';
import type { Decoded } from '@uns-explorer/decoder-api';
import type { Classification } from '@uns-explorer/classify';
import type { TopicNode } from '@uns-explorer/core';
import type { Resolution } from '@uns-explorer/model-match';
import type { Session, SessionOptions, TopicState } from './types.ts';

const utf8 = new TextEncoder();
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** 0.3.0 memory: the strings of a decoded JSON value that recur from record to record ("transactional", "factory.werk1", a status, a
 *  machine) as one string each — V8's string table (weak: a string no topic holds any more goes) gives the one copy of a property name.
 *  In place, the value stays equal; strings over 64 characters stay as they are. ~1/3 of a decoded record on the demo hub. */
function shareStrings(v: Value): Value {
  if (typeof v === 'string') return v.length <= 64 ? Object.keys({ [v]: 0 })[0]! : v;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = shareStrings(v[i]!); return v; }
  if (v !== null && typeof v === 'object') for (const k of Object.keys(v)) (v as Record<string, Value>)[k] = shareStrings((v as Record<string, Value>)[k]!);
  return v;
}

/** 0.3.0 (QA journey on the live demo broker: major GCs of 0.4–1.1 s on a ~500 MB heap, almost all marking — per object): the strings a
 *  record's resolution takes from its topic (entity, event type, id) as V8's one copy — the id is the record's id in its payload, the
 *  entity and the event type are a handful for all topics; not three strings of their own per topic. In place, the values stay equal. */
function shareResolution(r: Resolution): Resolution {
  if (r.kind === 'record') {
    const x = r as { entity: string; eventType: string; id: string };
    x.entity = shareStrings(x.entity) as string; x.eventType = shareStrings(x.eventType) as string; x.id = shareStrings(x.id) as string;
  }
  // the reason of a topic the model does not resolve ("Signal_7 is no property … of InjectionMoldingMachine"): one flat string, not the
  // pieces it was put together from
  if (r.kind === 'unknown') (r as { reason: string }).reason = Object.keys({ [r.reason]: 0 })[0]!;
  return r;
}
// 0.3.0 (same): a topic without messages yet shares this empty list (ingest gives the topic its own list, never writes into it)
const NO_SAMPLES: Sample[] = Object.freeze([]) as unknown as Sample[];
const SAME_AS_SAMPLES = Symbol('same as samples');

/** 0.3.0 memory (QA compare 0.2.24: 2,096 MB peak; the demo hub ~285 k topics held ~250 MB of payload bytes next to the same JSON decoded):
 *  one topic's state. The bytes of the last message are kept only when they are not exactly the JSON text of the decoded value — else
 *  payload gives that text back, byte for byte, when asked. The newest receive time and the last ok value live here, not in maps. */
class TopicEntry implements TopicState {
  declare meta?: Readonly<Record<string, string>>;
  declare previous?: Value;
  declare changedAt?: number;
  declare resolution?: Resolution;
  topic: string;
  node: TopicNode;
  /** 0.3.0 (same, most topics hold one message): one sample is kept as itself, not in a list of its own; history is SAME_AS_SAMPLES while
   *  it holds the same entries as samples; the last decoded message, when it is the plain { ok, format, value } of the last ok value, is
   *  kept as its format alone. Each read gives the same lists and the same decoded message as before (a list of one made when asked). */
  #samples: Sample | Sample[] = NO_SAMPLES;
  #history: Sample | Sample[] | typeof SAME_AS_SAMPLES = SAME_AS_SAMPLES;
  #last: Decoded | string | undefined;
  /** the payload bytes of the topic's first sample while it is its only one (-1 after): not in the session's WeakMap of sample sizes */
  firstBytes = -1;
  classification: Classification = { kind: 'unknown', certain: false, reason: 'no hint' };
  #raw: Uint8Array | undefined;
  /** the newest receivedAt of this topic (kept only when it is not the last sample's: most topics hold one), the last value that decoded ok */
  #newest: number | undefined;
  get newest(): number | undefined { const x = this.#samples; return this.#newest ?? (Array.isArray(x) ? x.at(-1) : x)?.receivedAt; }
  set newest(t: number | undefined) { const x = this.#samples; this.#newest = t === (Array.isArray(x) ? x.at(-1) : x)?.receivedAt ? undefined : t; }
  lastOk: Value | undefined;
  constructor(topic: string, node: TopicNode, payload: Uint8Array) { this.topic = topic; this.node = node; this.#raw = payload; }
  get samples(): Sample[] { const x = this.#samples; return Array.isArray(x) ? x : [x]; }
  set samples(xs: Sample[]) { this.#samples = xs.length === 1 ? xs[0]! : xs; }
  get history(): Sample[] { const x = this.#history; return x === SAME_AS_SAMPLES ? this.samples : Array.isArray(x) ? x : [x]; }
  set history(xs: Sample[]) {
    const ss = this.#samples;
    const same = Array.isArray(ss) ? xs === ss || (xs.length === ss.length && xs.every((x, i) => x === ss[i])) : xs.length === 1 && xs[0] === ss;
    this.#history = same ? SAME_AS_SAMPLES : xs.length === 1 ? xs[0]! : xs;
  }
  get last(): Decoded | undefined { const d = this.#last; return typeof d === 'string' ? { ok: true, format: d, value: this.lastOk! } : d; }
  set last(d: Decoded | undefined) {
    const keys = d?.ok === true ? Object.keys(d) : undefined;
    this.#last = d?.ok === true && d.value === this.lastOk && keys!.length === 3 && keys![0] === 'ok' && keys![1] === 'format' && keys![2] === 'value' ? d.format : d;
  }
  get payload(): Uint8Array { return this.#raw ?? (this.last?.ok ? utf8.encode(JSON.stringify(this.last.value)) : new Uint8Array(0)); }
  set payload(p: Uint8Array) { this.#raw = p; }
  /** the last message's bytes; dropped when the JSON text of the decoded value gives them back exactly */
  keep(p: Uint8Array, d: Decoded | undefined): void {
    this.#raw = d?.ok === true && d.format === 'json' && sameBytes(utf8.encode(JSON.stringify(d.value)), p) ? undefined : p;
  }
}

// an id as a subject token: as it is when it can stand there, percent-encoded as the Explorer decodes it (a dot, a blank, a wildcard).
// SEC-9: none for an id encodeURIComponent cannot encode (a lone surrogate threw, and Follow failed with it)
function idTokens(id: string): string[] {
  let encoded: string;
  try { encoded = encodeURIComponent(id).replace(/\./g, '%2E').replace(/\*/g, '%2A'); } catch { return []; }
  return [...new Set([...(/^[^\s.*>]+$/.test(id) ? [id] : []), encoded])];
}
// SEC-1 (audit 0.2.14 #1, critical): a filter from model strings (pattern, sourceId, site) with whitespace, a control character, an
// empty token or a wildcard inside a token is dropped here — CR/LF in it became protocol lines on the customer's broker
function filterOf(pattern: string, values: Record<string, string>): string | undefined {
  const f = pattern.split('.').map((t) => { const m = /^\{(\w+)\}$/.exec(t); return m === null ? t : Object.hasOwn(values, m[1]!) ? values[m[1]!]! : '*'; }).join('.');
  return isSafeSubject(f) ? f : undefined;
}

/** the IT business patterns that carry all of the given tokens ("{sourceId}", "{id}"): the current form first, then the previous one,
 *  each pattern once */
function itPatterns(patterns: SubjectPattern[], tokens: string[]): SubjectPattern[] {
  return patterns.filter((p, i, all) => p.world === 'it' && p.separator === '.' && tokens.every((t) => p.pattern.includes(t)) && all.findIndex((q) => q.pattern === p.pattern) === i);
}

/** what the classifier gets to see of one topic */
function classifyInputOf(state: TopicState): ClassifyInput {
  const input: ClassifyInput = { times: state.samples.map((s) => s.receivedAt) };
  if (state.last?.ok) input.value = state.last.value;
  const meta = state.meta;
  if (meta) {
    if (meta.stream !== undefined) input.stream = meta.stream;
    if (meta.qos !== undefined) input.mqtt = { qos: Number(meta.qos) as 0 | 1 | 2, retained: meta.retained === 'true' };
    if (meta.key !== undefined) input.kafka = { key: meta.key === 'true', compacted: meta.compacted === 'true' };
  }
  return input;
}

/** 0.3.0 memory: the same classification and the same meta (stream, history) are one object for all topics that have them, not one per
 *  topic (both are only read); at most SHARED_MAX remembered, then a new one stays the topic's own */
function createSharedPools(): { classification(c: Classification): Classification; meta(m: Readonly<Record<string, string>>): Readonly<Record<string, string>> } {
  const sharedOnes = new Map<string, Classification>();
  const sharedMeta = new Map<string, Readonly<Record<string, string>>>();
  const SHARED_MAX = 10000;
  return {
    classification(c) {
      const k = `${c.kind}\u0000${c.certain}\u0000${c.reason}`;
      const had = sharedOnes.get(k);
      if (had !== undefined) return had;
      if (sharedOnes.size < SHARED_MAX && Object.keys(c).length === 3) sharedOnes.set(k, c);
      return c;
    },
    meta(meta) {
      let k = '';
      for (const [a, b] of Object.entries(meta)) k += `${a}\u0000${b}\u0000`;
      const had = sharedMeta.get(k);
      if (had !== undefined) return had;
      if (sharedMeta.size < SHARED_MAX) sharedMeta.set(k, meta);
      return meta;
    },
  };
}

const byTopic = (a: TopicState, b: TopicState) => (a.topic < b.topic ? -1 : a.topic > b.topic ? 1 : 0);

// up to this many new topics are put into the sorted list one by one; more are merged in one pass over it
const FEW_TOPICS = 256;
/** the new topics put in their place of the sorted list (in place for a few, one merge pass for many); gives the sorted list */
function mergeSorted(sorted: TopicState[], add: TopicState[]): TopicState[] {
  if (add.length <= FEW_TOPICS) {
    for (const t of add) { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (byTopic(sorted[m]!, t) < 0) lo = m + 1; else hi = m; } sorted.splice(lo, 0, t); }
    return sorted;
  }
  const out: TopicState[] = [];
  let j = 0;
  for (const t of sorted) { while (j < add.length && byTopic(add[j]!, t) < 0) out.push(add[j++]!); out.push(t); }
  while (j < add.length) out.push(add[j++]!);
  return out;
}

/** the IT sources of the site that send nothing yet, and how many topics each has in the current and the previous form (undefined when
 *  nothing could be asked) */
async function askSources(cur: { model: Model; site: string; patterns: SubjectPattern[] }, states: Map<string, TopicEntry>, read: (filter: string) => Promise<{ subjects: number; read: number } | undefined>): Promise<Record<string, { now: number; before: number }> | undefined> {
  const site = cur.model.sites.find((x) => x.name === cur.site);
  if (!site) return undefined;
  const worlds = cur.model.convention?.json['worlds'];
  const it = worlds !== null && typeof worlds === 'object' && !Array.isArray(worlds) ? (worlds as Record<string, unknown>)['it'] : undefined;
  const cats = it !== null && typeof it === 'object' && Array.isArray((it as { categories?: unknown }).categories) ? (it as { categories: unknown[] }).categories : [];
  const isIt = (src: { json: Record<string, unknown> }) => cats.includes(cur.model.profiles.find((p) => p.profileId === src.json['profileRef'])?.json['category']);
  const sendingNow = new Set([...states.values()].flatMap((st) => (st.resolution?.kind === 'record' && st.resolution.previous === undefined ? [st.resolution.source.sourceId] : [])));
  // the business patterns of the current form first, then of the previous one (each pattern once)
  const pats = itPatterns(cur.patterns, ['{sourceId}']);
  const result: Record<string, { now: number; before: number }> = {};
  let able = false;
  for (const src of site.sources) {
    if (!isIt(src) || sendingNow.has(src.sourceId)) continue;
    const e = { now: 0, before: 0 };
    let asked = false;
    for (const p of pats) {
      const filter = filterOf(p.pattern, { sourceId: src.sourceId, site: cur.site });
      if (filter === undefined) continue;
      const r = await read(filter);
      if (r === undefined) continue;
      asked = true;
      if (p.previous !== undefined) e.before += r.subjects; else e.now += r.subjects;
    }
    if (asked) { result[src.sourceId] = e; able = true; }
  }
  if (!able && Object.keys(result).length === 0 && pats.length > 0 && site.sources.some((x) => isIt(x) && !sendingNow.has(x.sourceId))) return undefined;
  return result;
}

const ASK_AGAIN_MS = 120000;
const ASKED_MAX = 5000, LOAD_RECORDS_MAX = 100, LOAD_FILTERS_MAX = 400;

/** the subject filters of the wanted records that are worth asking now; marks the records as asked (in `asked`, the oldest forgotten first) */
function pickFilters(wanted: { sourceId: string; id: string }[], cur: { site: string }, site: { sources: { sourceId: string }[] }, pats: SubjectPattern[], asked: Map<string, number>): Set<string> {
  const filters = new Set<string>();
  const now = Date.now();
  let records = 0;
  for (const w of wanted) {
    if (records >= LOAD_RECORDS_MAX) break;
    if (w.id === '' || !site.sources.some((x) => x.sourceId === w.sourceId)) continue;
    const k = w.sourceId + '\u0000' + w.id;
    const at = asked.get(k);
    if (at !== undefined && now - at < ASK_AGAIN_MS) continue;
    const mine = new Set<string>();
    for (const token of idTokens(w.id)) for (const p of pats) {
      const f = filterOf(p.pattern, { sourceId: w.sourceId, site: cur.site, id: token });
      if (f !== undefined && !filters.has(f)) mine.add(f);
    }
    if (mine.size === 0) continue;
    // SEC-9: what does not fit any more is left for the next call, not marked as asked
    if (filters.size + mine.size > LOAD_FILTERS_MAX) break;
    for (const f of mine) filters.add(f);
    records++;
    asked.delete(k);
    asked.set(k, now);
    if (asked.size > ASKED_MAX) asked.delete(asked.keys().next().value!);
  }
  return filters;
}

interface Limits { size: number; historyMs: number; historyMax: number; historyBytes: number; bytesOf: WeakMap<Sample, number> }

// SEC-10: how many of the oldest entries to drop so that the payloads of the rest fit in historyBytes — the newest always stays
function overBudget(xs: Sample[], lim: Limits): number {
  let sum = 0;
  for (let i = xs.length - 1; i >= 0; i--) {
    sum += lim.bytesOf.get(xs[i]!) ?? 0;
    if (sum > lim.historyBytes && i < xs.length - 1) return i + 1;
  }
  return 0;
}

/** the new sample into the topic's samples and history, within the limits of count, age and bytes; `newest` is the topic's newest receive
 *  time including this sample */
function addSample(state: TopicEntry, sample: Sample, newest: number, lim: Limits): void {
  // the entry's lists to change here: its own, or a new one (of one sample; for the empty one); history never the same list as samples
  let ss = state.samples;
  if (ss === NO_SAMPLES) ss = [];
  let hs = state.history;
  if (hs === ss || hs === NO_SAMPLES) hs = hs.slice();
  // 0.3.0 memory: a first entry as an array of one (a push on [] reserves room for 17 — most topics hold one message)
  if (ss.length === 0) ss = [sample]; else ss.push(sample);
  if (ss.length > lim.size) ss.splice(0, ss.length - lim.size);
  const over = overBudget(ss, lim);
  if (over > 0) ss.splice(0, over);
  // the entries older than newest − historyMs go (in place; the same entries in the same order as a filter)
  let kept = 0;
  for (let i = 0; i < hs.length; i++) if (hs[i]!.receivedAt >= newest - lim.historyMs) hs[kept++] = hs[i]!;
  hs.length = kept;
  if (sample.receivedAt >= newest - lim.historyMs) { if (hs.length === 0) hs = [sample]; else hs.push(sample); }
  if (hs.length > lim.historyMax) hs.splice(0, hs.length - lim.historyMax);
  const overH = overBudget(hs, lim);
  if (overH > 0) hs.splice(0, overH);
  state.samples = ss;
  state.history = hs;
  state.newest = newest;
}

// loadSource / readSource: a whole IT source, its subject filter in each form; deliver = where the messages go instead of the session
async function readSourceWith(opts: SessionOptions, cur: { model: Model; site: string; patterns: SubjectPattern[] } | undefined, sourceId: string, lo: { from?: number }, deliver: ((m: Message) => void) | undefined): Promise<{ subjects: number; read: number; complete?: boolean } | undefined> {
  const read = opts.connector.readNewest?.bind(opts.connector);
  const site = cur?.model.sites.find((x) => x.name === cur.site);
  if (!cur || !site || read === undefined || !site.sources.some((x) => x.sourceId === sourceId)) return undefined;
  const pats = itPatterns(cur.patterns, ['{sourceId}']);
  let out: { subjects: number; read: number; complete?: boolean } | undefined;
  for (const p of pats) {
    const filter = filterOf(p.pattern, { sourceId, site: cur.site });
    if (filter === undefined) continue;
    const r = await read(filter, { ...(lo.from !== undefined ? { from: lo.from } : {}), ...(deliver !== undefined ? { deliver } : {}) });
    if (r === undefined) continue;
    // 0.2.22 D: complete only when every filter was read to its end
    out = { subjects: (out?.subjects ?? 0) + r.subjects, read: (out?.read ?? 0) + r.read, ...(r.complete !== undefined ? { complete: r.complete && (out?.complete ?? true) } : {}) };
  }
  return out;
}

/** the records the pointer index names for one node and value, read 500 subjects at a time */
async function loadIndexed(connector: SessionOptions['connector'], node: string, value: string): Promise<{ pointers: number; read: number } | undefined> {
  const ri = connector.readIndex?.bind(connector);
  const rl = connector.readLast?.bind(connector);
  if (ri === undefined || rl === undefined) return undefined;
  const ps = await ri(`index.${indexToken(node)}.${indexToken(value)}.>`);
  if (ps === undefined) return undefined;
  const subjects = [...new Set(ps.map((p) => p.subject))];
  let read = 0;
  for (let i = 0; i < subjects.length; i += 500) read += (await rl(subjects.slice(i, i + 500))) ?? 0;
  return { pointers: subjects.length, read };
}

/** the live picture of one broker connection: each topic's latest state, the records by source, what the model expects */
export function createSession(opts: SessionOptions): Session {
  // 0.3.0 memory: the tree keeps no messages — the session keeps the last one (TopicEntry), nothing read the tree's copies
  const tree = new TopicTree({ separator: opts.separator, keepMessages: false });
  const size = opts.sampleSize ?? 50;
  const historyMs = opts.historyMs ?? 300000;
  const historyMax = opts.historyMax ?? 3000;
  // SEC-10 (audit 0.2.14 #10): per topic at most this many payload bytes in history and in samples (the oldest go, the newest stays)
  const historyBytes = opts.historyBytes ?? 2 * 1024 * 1024;
  const bytesOf = new WeakMap<Sample, number>();
  const limits: Limits = { size, historyMs, historyMax, historyBytes, bytesOf };
  const states = new Map<string, TopicEntry>();
  // 0.2.17 R0217-GAPS-FAST: the topics sorted once per new topic, not on every call (the app asks every second; 30,000 topics on the demo)
  let sorted: TopicState[] | undefined;
  // 0.3.0 (QA compare runs 27.11.2026: the demo hub grows by thousands of topics while Compare runs, ~270 k in all): a new topic no longer
  // throws the sorted list away — it waits here and is put in its place on the next read, instead of all topics sorted anew (~0.5 s)
  let newTopics: TopicState[] = [];
  // settleTopics(): the list made ahead in steps. `listsMade` tells the pass that a reader made the list itself
  let settling: Promise<void> | undefined;
  let listsMade = 0;
  const settleNow = async (): Promise<void> => {
    const made = listsMade;
    const taken = newTopics.length;
    // the first time all topics are put in order, later only the new ones; given up when a reader could not wait and made the list itself
    const unordered = sorted === undefined ? [...states.values()] : newTopics.slice();
    const steps = mergedSteps(byTopic, sorted ?? [], new Set(), unordered);
    const list = await inSlices(steps, () => listsMade !== made);
    if (list === undefined || listsMade !== made) return;
    sorted = list;
    // the topics that came meanwhile wait for the next read
    newTopics = newTopics.slice(taken);
  };
  let current: { model: Model; site: string; patterns: SubjectPattern[] } | undefined;
  let index: RecordIndex | undefined;
  // 0.3.0 (QA journey on rc3: machine_signals went over all ~285 k topics, a copy of the sorted list each call): the topics per instance
  // they resolve to — kept when a topic comes and made anew with a model
  const byInstance = new Map<string, TopicEntry[]>();
  const ofInstance = (state: TopicEntry) => {
    const r = state.resolution;
    const id = r !== undefined && 'instance' in r ? r.instance?.id : undefined;
    if (id === undefined) return;
    const list = byInstance.get(id);
    if (list === undefined) byInstance.set(id, [state]); else list.push(state);
  };

  let completed: { model: Model; site: string; result: Record<string, { now: number; before: number }> } | undefined;
  // UX-F2 (0.2.14): the records loadRecords asked for (sourceId \0 id → when), cleared with a new model; asked again after two minutes.
  // SEC-9 (audit 0.2.14 #9): at most ASKED_MAX remembered (the oldest go first); per call at most LOAD_RECORDS_MAX records in at most
  // LOAD_FILTERS_MAX filters — a record with 2,000 *_ref fields gave 4,000 filters in one call
  const asked = new Map<string, number>();
  let completing: { model: Model; site: string; run: Promise<Record<string, { now: number; before: number }> | undefined> } | undefined;
  const pools = createSharedPools();
  function classifyState(state: TopicState): void {
    state.classification = pools.classification(classify(classifyInputOf(state)));
  }
  function addRecord(state: TopicState): void {
    if (!index) return;
    const resolution = state.resolution;
    if (resolution?.kind !== 'record') return;
    const last = state.samples.at(-1);
    index.add({
      topic: state.topic,
      sourceId: resolution.source.sourceId,
      eventType: resolution.eventType,
      id: resolution.id,
      value: state.last?.ok ? state.last.value : undefined,
      receivedAt: last?.receivedAt ?? 0,
    });
  }

  function ingest(m: Message): void {
    const node = tree.insert(m);
    const d = decodeWith(opts.decoders, m);
    if (d?.ok === true && d.format === 'json') shareStrings(d.value);
    let state = states.get(m.topic);
    if (!state) {
      state = new TopicEntry(m.topic, node, m.payload);
      states.set(m.topic, state);
      // while the list is put in order (settling) a new topic waits too: the pass works on the topics it started with
      if (sorted !== undefined || settling !== undefined) newTopics.push(state);
      if (current) { state.resolution = shareResolution(resolveTopic(m.topic, current.model, current.site, current.patterns)); ofInstance(state); }
    }
    state.node = node;
    if (m.meta !== undefined) state.meta = pools.meta(m.meta); else delete state.meta;
    state.keep(m.payload, d);
    const sample: Sample = d?.ok ? { receivedAt: m.receivedAt, value: d.value } : { receivedAt: m.receivedAt };
    // 0.3.0 (same: a weak map entry per topic is marked in an extra pass): the size of a topic's first sample stays on the topic while it is
    // its only one — the budget never drops the newest entry, so a lone sample's size is read only once a second one came
    if (state.firstBytes >= 0) { const first = state.samples[0] ?? state.history[0]; if (first !== undefined) bytesOf.set(first, state.firstBytes); state.firstBytes = -1; }
    if (state.samples.length === 0 && state.history.length === 0) state.firstBytes = m.payload.byteLength; else bytesOf.set(sample, m.payload.byteLength);
    // before the lists change (newest is read from the last sample when it is that one's)
    const newest = Math.max(state.newest ?? m.receivedAt, m.receivedAt);
    addSample(state, sample, newest, limits);
    if (d?.ok) {
      const before = state.lastOk;
      if (before !== undefined && JSON.stringify(before) !== JSON.stringify(d.value)) {
        state.previous = before;
        state.changedAt = m.receivedAt;
      }
      state.lastOk = d.value;
    }
    // after lastOk: the decoded message kept as its format when it is the plain one of that value
    state.last = d;
    classifyState(state);
    addRecord(state);
  }

  return {
    tree,
    async start(o: ConnectOptions): Promise<void> {
      await opts.connector.connect(o);
      // 0.2.7 UX-SC1 (owner 29.10.2026: "wir müssen verbinden und scannen trennen", 2-4 min until connected): connected is said at
      // once, the history goes on behind it. A subscribe the broker refuses (MQTT SUBACK, a NATS permission) answers within moments,
      // so it still fails the connect; a later failure ends only the scan.
      const all = opts.connector.subscribeAll((m) => ingest(m));
      const early = await Promise.race([all.then(() => 'done' as const), new Promise<'later'>((r) => setTimeout(() => r('later'), opts.startWaitMs ?? 1500))]);
      if (early === 'later') all.catch(() => undefined);
    },
    ingest,
    setModel(model: Model, site: string): void {
      current = { model, site, patterns: collectPatterns(model, site) };
      asked.clear();
      index = createRecordIndex(model, site);
      byInstance.clear();
      for (const state of [...states.values()].sort((a, b) => (a.topic < b.topic ? -1 : a.topic > b.topic ? 1 : 0))) {
        state.resolution = shareResolution(resolveTopic(state.topic, model, site, current.patterns));
        ofInstance(state);
        addRecord(state);
      }
    },
    model(): { model: Model; site: string; patterns: SubjectPattern[] } | undefined {
      return current;
    },
    topic(topic: string): TopicState | undefined {
      return states.get(topic);
    },
    // The number of topics without sorting and copying the list; the status line asks for it every second and topics() is too slow for that with many topics.
    topicCount(): number {
      return states.size;
    },
    topicsOf(instanceId: string): TopicState[] {
      return [...(byInstance.get(instanceId) ?? [])].sort(byTopic);
    },
    topics(): TopicState[] {
      if (sorted === undefined) { listsMade++; sorted = [...states.values()].sort(byTopic); newTopics = []; }
      else if (newTopics.length > 0) {
        listsMade++;
        const add = newTopics.sort(byTopic);
        newTopics = [];
        sorted = mergeSorted(sorted, add);
      }
      return sorted.slice();
    },
    settleTopics(): Promise<void> {
      if (settling !== undefined) return settling;
      if (sorted !== undefined && newTopics.length <= FEW_TOPICS) return Promise.resolve();
      settling = settleNow().finally(() => { settling = undefined; });
      return settling;
    },
    quality(topic: string, now: number): QualityReport | undefined {
      const state = states.get(topic);
      return state ? assess(state.samples, now) : undefined;
    },
    records(): RecordIndex | undefined {
      return index;
    },
    async completeSources() {
      const cur = current;
      const read = opts.connector.readFilter?.bind(opts.connector);
      if (!cur || read === undefined) return undefined;
      if (completed?.model === cur.model && completed.site === cur.site) return completed.result;
      // one asking at a time: a second call while the first runs waits for it (the app asks from its status poll and from Gaps)
      if (completing?.model === cur.model && completing.site === cur.site) return completing.run;
      const run = askSources(cur, states, read).then((r) => { if (r !== undefined) completed = { model: cur.model, site: cur.site, result: r }; return r; });
      completing = { model: cur.model, site: cur.site, run };
      try { return await run; } finally { if (completing?.run === run) completing = undefined; }
    },
    async loadRecords(wanted: { sourceId: string; id: string }[]): Promise<number> {
      const cur = current;
      const read = opts.connector.readLast?.bind(opts.connector);
      const site = cur?.model.sites.find((x) => x.name === cur.site);
      if (!cur || !site || read === undefined) return 0;
      // the business patterns that name the source and the id: the current form first, then the previous one (each pattern once)
      const pats = itPatterns(cur.patterns, ['{sourceId}', '{id}']);
      const filters = pickFilters(wanted, cur, site, pats, asked);
      if (filters.size === 0) return 0;
      return (await read([...filters])) ?? 0;
    },
    // 0.2.19 F5 (18.11.2026): a whole source, the newest first — its IT subject filter in the current and the previous form (as askSources
    // builds it), each read by connector.readNewest; what comes in is ingested like any message
    async loadSource(sourceId: string, lo: { from?: number } = {}): Promise<{ subjects: number; read: number; complete?: boolean } | undefined> {
      return readSourceWith(opts, current, sourceId, lo, undefined);
    },
    // 0.2.23-rc1 (own six-question run 24.11.2026: out of memory after six questions — each period read stayed in the session for good):
    // the source read like loadSource, but each record handed to onRecord (its newest version wins at the caller) and nothing kept
    async readSource(sourceId: string, lo: { from?: number }, onRecord: (r: { sourceId: string; id: string; data: unknown; receivedAt: number }) => void): Promise<{ subjects: number; read: number; complete?: boolean } | undefined> {
      const cur = current;
      if (!cur) return undefined;
      return readSourceWith(opts, current, sourceId, lo, (m) => {
        const res = resolveTopic(m.topic, cur.model, cur.site, cur.patterns);
        if (res?.kind !== 'record' || res.source.sourceId !== sourceId) return;
        const d = decodeWith(opts.decoders, m);
        // a record's data as the session's records hold it: the envelope's data object; a message without one is no record (QA review
        // 0.3.1: the whole envelope went into the period's exports — a column "data" with JSON in it, "packed records that cannot be totalled")
        const value = d?.ok ? d.value : undefined;
        const data = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>)['data'] : undefined;
        if (typeof data === 'object' && data !== null && !Array.isArray(data)) onRecord({ sourceId, id: res.id, data, receivedAt: m.receivedAt });
      });
    },
    async loadIndexed(node: string, value: string): Promise<{ pointers: number; read: number } | undefined> {
      return loadIndexed(opts.connector, node, value);
    },
    async stop(): Promise<void> {
      await opts.connector.close();
    },
  };
}

/** 0.2.21 F18: a subject token of the pointer index (UNS convention, opt-81 19.11.2026): every UTF-8 byte outside [A-Za-z0-9_-] as "%" + two
 *  upper-case hex digits ("." → "%2E") */
export function indexToken(v: string): string {
  let out = '';
  for (const b of new TextEncoder().encode(v)) { const ch = String.fromCharCode(b); out += /[A-Za-z0-9_-]/.test(ch) && b < 128 ? ch : '%' + b.toString(16).toUpperCase().padStart(2, '0'); }
  return out;
}
