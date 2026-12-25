import type { Json, JsonObject, Model } from '@uns-explorer/model-git';
import type { BusinessRecord, RecordIndex, RecordInput } from './types.ts';

// a stepped pass looks at the clock after this many records, and lets the event loop through once this much time has passed
const STEP_RECORDS = 2000;
const SLICE_MS = 15;
// up to this many changes are put into the sorted view one by one; more are merged in one pass over it
const FEW_CHANGES = 256;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// Makes the in-memory index of the business records of one site. The records arrive one by one from the broker, so the index is kept up
// to date record by record (add, replace, delete) and answers the reads — by source and id, by key value, by field value, in one stable
// order — without sorting or copying all records anew for each question. The model gives it each source's label and key name.
export function createRecordIndex(model: Model, site: string): RecordIndex {
  // Records are stored per source and then by id, so the index keeps no combined "source + id" key string per record. This lowers the object count and the garbage collector's marking time.
  const records = new Map<string, Map<string, BusinessRecord>>();
  const getRec = (sourceId: string, id: string) => records.get(sourceId)?.get(id);
  const setRec = (r: BusinessRecord) => { let m = records.get(r.sourceId); if (m === undefined) { m = new Map(); records.set(r.sourceId, m); } m.set(r.id, r); };
  const delRec = (r: BusinessRecord) => { const m = records.get(r.sourceId); if (m !== undefined && m.delete(r.id) && m.size === 0) records.delete(r.sourceId); };
  const allRecs = (): BusinessRecord[] => { const out: BusinessRecord[] = []; for (const m of records.values()) for (const r of m.values()) out.push(r); return out; };
  const cmp = (a: BusinessRecord, b: BusinessRecord) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  let sorted: BusinessRecord[] | undefined;
  // byKey(): key name -> key value -> records. A key value that matches a single record stores that record directly. Only values with several records store a list, ordered like the index. This avoids a combined key string and a one-element list per record.
  type Keyed = Map<string, Map<string, BusinessRecord | BusinessRecord[]>>;
  let keyed: Keyed | undefined;
  // where(): per source, per field, the records by their value — made on the first ask, then kept up to date record by record
  const fields = new Map<string, Map<string, Map<string, BusinessRecord[]>>>();
  // 0.3.0 (QA compare runs 27.11.2026: the main process stalled 1–5 s again and again while Compare answered): every record the broker
  // sends (several a second) threw the sorted view away, so the next read sorted all ~300 k records anew (~0.75 s each, measured) — and
  // the MCP tools read it many times per call. The view is kept now: what changed since it was made (the records that left it, replaced or
  // deleted, and those that joined it) is merged in on the next read, in one pass instead of a new sort.
  // 0.3.0 (QA code audit): a record that joined since the last read and is replaced or deleted before the next one only leaves `joined` —
  // it never was in the view, so it does not go to `gone`. `gone` holds only records of the view, `joined` only records that are live now:
  // a record updated 5×/s for an hour without a read keeps one pending entry, not ~18 000 superseded records.
  const gone = new Set<BusinessRecord>();
  const joined = new Set<BusinessRecord>();
  // byKey() and where() lists in the index's order: a record leaves its list and joins its new one in its place (binary search), instead
  // of every list made anew from all records after each record from the broker (the 8D's order_context: 2–5 s per call, measured)
  const place = (list: BusinessRecord[], r: BusinessRecord) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cmp(list[m]!, r) < 0) lo = m + 1; else hi = m; } return lo; };
  const leave = <K>(m: Map<K, BusinessRecord[]>, k: K, r: BusinessRecord) => {
    const list = m.get(k); if (list === undefined) return;
    const i = place(list, r); if (list[i] !== r) return;
    if (list.length === 1) m.delete(k); else list.splice(i, 1);
  };
  const join = <K>(m: Map<K, BusinessRecord[]>, k: K, r: BusinessRecord) => { const list = m.get(k); if (list === undefined) m.set(k, [r]); else list.splice(place(list, r), 0, r); };
  // Add a record to the byKey index. `last` is true when the caller adds records in sorted order, so the record can be appended without a binary search. keyedLeave turns a list that is down to one record back into a single entry, and keyedOf always returns a fresh array.
  const keyedJoin = (m: Keyed, r: BusinessRecord, last: boolean) => {
    let byValue = m.get(r.key!);
    if (byValue === undefined) { byValue = new Map(); m.set(r.key!, byValue); }
    const had = byValue.get(r.keyValue);
    if (had === undefined) byValue.set(r.keyValue, r);
    else if (!Array.isArray(had)) byValue.set(r.keyValue, last || cmp(had, r) < 0 ? [had, r] : [r, had]);
    else if (last) had.push(r);
    else had.splice(place(had, r), 0, r);
  };
  const keyedLeave = (m: Keyed, r: BusinessRecord) => {
    const byValue = m.get(r.key!); if (byValue === undefined) return;
    const had = byValue.get(r.keyValue);
    if (had === r) { byValue.delete(r.keyValue); if (byValue.size === 0) m.delete(r.key!); return; }
    if (!Array.isArray(had)) return;
    const i = place(had, r); if (had[i] !== r) return;
    had.splice(i, 1);
    if (had.length === 1) byValue.set(r.keyValue, had[0]!);
  };
  const keyedOf = (m: Keyed, keyProp: string, value: string): BusinessRecord[] => {
    const had = m.get(keyProp)?.get(value);
    return had === undefined ? [] : Array.isArray(had) ? [...had] : [had];
  };
  const fieldValue = (r: BusinessRecord, field: string) => { const v = r.data[field]; return typeof v === 'string' || typeof v === 'number' ? String(v) : undefined; };
  // warm(): the byKey lists made in steps; what changes meanwhile is kept and put in once they are made
  let warming: [BusinessRecord | undefined, BusinessRecord | undefined][] | undefined;
  let warmed: Promise<void> | undefined;
  const changed = (left: BusinessRecord | undefined, came: BusinessRecord | undefined) => {
    if (keyed === undefined && warming !== undefined) warming.push([left, came]);
    if (keyed !== undefined) {
      if (left?.key !== undefined) keyedLeave(keyed, left);
      if (came?.key !== undefined) keyedJoin(keyed, came, false);
    }
    for (const r of [left, came]) {
      if (r === undefined) continue;
      for (const [field, m] of fields.get(r.sourceId) ?? []) {
        const v = fieldValue(r, field);
        if (v !== undefined) (r === left ? leave : join)(m, v, r);
      }
    }
    since?.push([left, came]);
    if (sorted !== undefined) pend(left, came);
  };
  // settle(): the view made ahead in steps. What changes meanwhile is kept in `since`; `viewsMade` tells the pass that a reader made the view itself
  let since: [BusinessRecord | undefined, BusinessRecord | undefined][] | undefined;
  let settling: Promise<void> | undefined;
  let viewsMade = 0;
  const pend = (left: BusinessRecord | undefined, came: BusinessRecord | undefined) => {
    if (left !== undefined && !joined.delete(left)) gone.add(left);
    if (came !== undefined) joined.add(came);
  };
  // `add` sorted and merged with `base` (sorted already, without the records in `left`), as a pass that yields between pieces of work: the
  // records arrive in no order of their ids, so the sort is what takes long — pieces are sorted and merged two by two
  function* mergedSteps(base: readonly BusinessRecord[], left: ReadonlySet<BusinessRecord>, add: readonly BusinessRecord[]): Generator<void, BusinessRecord[]> {
    let from: BusinessRecord[] = [];
    for (let i = 0; i < add.length; i += STEP_RECORDS) { for (const r of add.slice(i, i + STEP_RECORDS).sort(cmp)) from.push(r); yield; }
    for (let size = STEP_RECORDS; size < from.length; size *= 2) {
      const to: BusinessRecord[] = [];
      for (let start = 0; start < from.length; start += 2 * size) {
        const mid = Math.min(start + size, from.length), end = Math.min(start + 2 * size, from.length);
        for (let a = start, b = mid; a < mid || b < end;) {
          to.push(b >= end || (a < mid && cmp(from[a]!, from[b]!) <= 0) ? from[a++]! : from[b++]!);
          if (to.length % STEP_RECORDS === 0) yield;
        }
      }
      from = to;
    }
    if (base.length === 0) return from;
    const out: BusinessRecord[] = [];
    let j = 0, n = 0;
    for (const r of base) {
      if (++n % STEP_RECORDS === 0) yield;
      if (left.has(r)) continue;
      while (j < from.length && cmp(from[j]!, r) < 0) { out.push(from[j++]!); if (j % STEP_RECORDS === 0) yield; }
      out.push(r);
    }
    while (j < from.length) { out.push(from[j++]!); if (j % STEP_RECORDS === 0) yield; }
    return out;
  }
  const settleNow = async (): Promise<void> => {
    const made = viewsMade;
    const steps = mergedSteps(sorted ?? [], new Set(gone), sorted === undefined ? allRecs() : [...joined]);
    since = [];
    try {
      let at = performance.now();
      for (let s = steps.next(); ; s = steps.next()) {
        if (s.done === true) {
          sorted = s.value;
          gone.clear(); joined.clear();
          for (const [left, came] of since) pend(left, came);
          return;
        }
        if (performance.now() - at < SLICE_MS) continue;
        await new Promise<void>((ok) => setImmediate(ok));
        // a reader could not wait and made the view itself: it is up to date, and the list this pass reads may have changed
        if (viewsMade !== made) return;
        at = performance.now();
      }
    } finally { since = undefined; }
  };
  const settle = (): Promise<void> => {
    if (settling !== undefined) return settling;
    if (sorted !== undefined && gone.size + joined.size <= FEW_CHANGES) return Promise.resolve();
    settling = settleNow().finally(() => { settling = undefined; });
    return settling;
  };
  const view = (): BusinessRecord[] => {
    if (sorted !== undefined && gone.size === 0 && joined.size === 0) return sorted;
    viewsMade++;
    if (sorted === undefined) { gone.clear(); joined.clear(); return (sorted = allRecs().sort(cmp)); }
    const add = [...joined].sort(cmp);
    // a few changes (the usual case between two reads): each put in its place by a binary search
    if (gone.size + add.length <= FEW_CHANGES) {
      const at = (r: BusinessRecord) => { let lo = 0, hi = sorted!.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cmp(sorted![m]!, r) < 0) lo = m + 1; else hi = m; } return lo; };
      for (const r of gone) { const i = at(r); if (sorted[i] === r) sorted.splice(i, 1); }
      for (const r of add) sorted.splice(at(r), 0, r);
      gone.clear(); joined.clear();
      return sorted;
    }
    const out: BusinessRecord[] = [];
    let j = 0;
    for (const r of sorted) {
      if (gone.has(r)) continue;
      while (j < add.length && cmp(add[j]!, r) < 0) out.push(add[j++]!);
      out.push(r);
    }
    while (j < add.length) out.push(add[j++]!);
    gone.clear(); joined.clear();
    return (sorted = out);
  };
  // 0.2.18 R0218-MAPPINGS-FAST: per source, how many of its records carry each attribute name — kept on every add, update and delete
  const names = new Map<string, Map<string, number>>();
  const count = (r: BusinessRecord, by: 1 | -1) => {
    let m = names.get(r.sourceId);
    if (m === undefined) { m = new Map(); names.set(r.sourceId, m); }
    for (const f of Object.keys(r.data)) { const n = (m.get(f) ?? 0) + by; if (n > 0) m.set(f, n); else m.delete(f); }
  };

  const keyedNow = (): Keyed => {
    if (keyed === undefined) {
      keyed = new Map();
      for (const r of view()) if (r.key !== undefined) keyedJoin(keyed, r, true);
    }
    return keyed;
  };

  // per source once (the model of an index never changes) — it was looked up for every record from the broker
  const lkOf = new Map<string, { label: string; key: string } | undefined>();
  function labelAndKey(sourceId: string): { label: string; key: string } | undefined {
    if (lkOf.has(sourceId)) return lkOf.get(sourceId);
    const v = labelAndKey0(sourceId);
    lkOf.set(sourceId, v);
    return v;
  }
  function labelAndKey0(sourceId: string): { label: string; key: string } | undefined {
    const ref = model.sites.find((x) => x.name === site)?.sources.find((x) => x.sourceId === sourceId)?.json.profileRef;
    const nodes = model.contract?.json.nodes;
    if (typeof ref !== 'string' || !isObj(nodes)) return undefined;
    for (const [label, node] of Object.entries(nodes)) {
      if (isObj(node) && node.profile === ref && typeof node.key === 'string') return { label, key: node.key };
    }
    return undefined;
  }

  return {
    add(i: RecordInput): BusinessRecord | undefined {
      if (i.eventType === 'deleted') { const old = getRec(i.sourceId, i.id); if (old !== undefined) { delRec(old); count(old, -1); changed(old, undefined); } return undefined; }
      if (!isObj(i.value) || !isObj(i.value.data)) return undefined;
      const existing = getRec(i.sourceId, i.id);
      if (existing && i.receivedAt < existing.receivedAt) return existing;
      const data = i.value.data as JsonObject;
      const lk = labelAndKey(i.sourceId);
      const kv = lk ? data[lk.key] : undefined;
      const keyValue = typeof kv === 'string' || typeof kv === 'number' ? String(kv) : i.id;
      const el = i.value['element_id'];
      // Build each record as one complete object literal. Adding label, key or elementId afterwards would make V8 allocate a second property store per record. The four literals cover every combination of the optional fields.
      const { topic, sourceId, id, eventType, receivedAt } = i;
      const rec: BusinessRecord = typeof el === 'string' && el !== ''
        ? (lk ? { topic, sourceId, keyValue, id, eventType, data, receivedAt, label: lk.label, key: lk.key, elementId: el } : { topic, sourceId, keyValue, id, eventType, data, receivedAt, elementId: el })
        : (lk ? { topic, sourceId, keyValue, id, eventType, data, receivedAt, label: lk.label, key: lk.key } : { topic, sourceId, keyValue, id, eventType, data, receivedAt });
      if (existing) count(existing, -1);
      setRec(rec);
      count(rec, 1);
      changed(existing, rec);
      return rec;
    },
    get(sourceId: string, id: string): BusinessRecord | undefined {
      return getRec(sourceId, id);
    },
    byKey(keyProp: string, value: string): BusinessRecord[] {
      return keyedOf(keyedNow(), keyProp, value);
    },
    withKey(value: string): BusinessRecord[] {
      const m = keyedNow();
      const hits = new Set<BusinessRecord>();
      // a keyed record by its key value (each key name the model gives a source); every record (keyed or not) by its id, per source
      for (const kp of new Set([...lkOf.values()].flatMap((x) => (x !== undefined ? [x.key] : [])))) for (const r of keyedOf(m, kp, value)) hits.add(r);
      for (const sid of names.keys()) { const r = getRec(sid, value); if (r !== undefined) hits.add(r); }
      return [...hits].sort(cmp);
    },
    warm(): Promise<void> {
      if (keyed !== undefined) return Promise.resolve();
      if (warmed !== undefined) return warmed;
      warmed = (async () => {
        // the view first, in steps too: sorting every record in one piece took longer than the lists themselves
        await settle();
        if (keyed !== undefined) return;
        warming = [];
        const snapshot = [...view()];
        const m: Keyed = new Map();
        let n = 0;
        for (const r of snapshot) {
          if (++n % 5000 === 0) { await new Promise<void>((ok) => setImmediate(ok)); if (keyed !== undefined) return; }
          if (r.key !== undefined) keyedJoin(m, r, true);
        }
        // a byKey() meanwhile made them itself: kept
        if (keyed !== undefined) return;
        keyed = m;
        for (const [left, came] of warming ?? []) {
          if (left?.key !== undefined) keyedLeave(keyed, left);
          if (came?.key !== undefined) keyedJoin(keyed, came, false);
        }
      })().finally(() => { warming = undefined; warmed = undefined; });
      return warmed;
    },
    settle,
    fieldsOf(sourceId: string): string[] {
      return [...(names.get(sourceId)?.keys() ?? [])].sort();
    },
    // the records are kept per source, so a source the caller does not take is skipped whole
    *ofSources(take: (sourceId: string, label: string | undefined) => boolean): Iterable<BusinessRecord> {
      for (const [sourceId, m] of records) if (take(sourceId, labelAndKey(sourceId)?.label)) yield* m.values();
    },
    all(): BusinessRecord[] {
      return [...view()];
    },
    where(sourceId: string, field: string, value: string): BusinessRecord[] {
      let bySource = fields.get(sourceId);
      if (bySource === undefined) { bySource = new Map(); fields.set(sourceId, bySource); }
      let m = bySource.get(field);
      if (m === undefined) {
        m = new Map<string, BusinessRecord[]>();
        // the view is sorted by source first: only this source's stretch of it is read
        const v = view();
        let lo = 0, hi = v.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (v[mid]!.sourceId < sourceId) lo = mid + 1; else hi = mid; }
        for (let i = lo; i < v.length && v[i]!.sourceId === sourceId; i++) {
          const r = v[i]!;
          const k = fieldValue(r, field);
          if (k === undefined) continue;
          const list = m.get(k);
          if (list === undefined) m.set(k, [r]);
          else list.push(r);
        }
        bySource.set(field, m);
      }
      return [...(m.get(value) ?? [])];
    },
  };
}
