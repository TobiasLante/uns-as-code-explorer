// The contract of records. Written by the orchestrator; index.ts implements it.
import type { JsonObject } from '@uns-explorer/model-git';
import type { Value } from '@uns-explorer/decoder-api';

/** the latest state of one record of an IT source */
export interface BusinessRecord {
  topic: string;
  sourceId: string;
  /** contract node label of the source's profile, e.g. "JobOrder" (absent when the source or profile is unknown) */
  label?: string;
  /** that node's key property, e.g. "job_order_no" */
  key?: string;
  /** data[key] as text, else the id from the subject */
  keyValue: string;
  id: string;
  eventType: string;
  data: JsonObject;
  receivedAt: number;
  /** 0.7.2-j J5: the envelope's element_id (next to eventType / id / data) — the element the record names; absent before -j */
  elementId?: string;
}

/** one business message: the parts of its subject (id decoded) and its decoded payload */
export interface RecordInput {
  topic: string;
  sourceId: string;
  eventType: string;
  id: string;
  value: Value | undefined;
  receivedAt: number;
}

/** the in-memory index of the latest state of every business record, kept from the messages of the IT sources. It answers the
 *  lookups callers need (by source and id, by key, by field value) from views kept between calls, so no caller has to scan all records */
export interface RecordIndex {
  /** the record's new state, or undefined when the message is no record state (no data object, or deleted) */
  add(input: RecordInput): BusinessRecord | undefined;
  get(sourceId: string, id: string): BusinessRecord | undefined;
  /** records whose key is keyProp and whose keyValue is value, by sourceId then id */
  byKey(keyProp: string, value: string): BusinessRecord[];
  /** 0.2.18 R0218-MAPPINGS-FAST: the attribute names the records of sourceId carry now (the keys of their data), sorted; kept on every
   *  add, update and delete — no walk of the records. The array is the caller's. */
  fieldsOf(sourceId: string): string[];
  /** 0.3.0 (QA journey on rc1: the first order_context over ~245 k records held the app ~0.8 s, ~0.5 s of it making the byKey lists):
   *  the byKey lists made ahead in steps with the event loop let through; records that come meanwhile are put in. Optional: a stand-in
   *  index of a test may lack it */
  warm?(): Promise<void>;
  /** 0.3.0 (QA journey on rc2: the answer check after Compare stalled the app 1.3 s — each ID of an answer was looked up by a scan of every
   *  record): the records whose keyValue or id is value, by sourceId then id — from the byKey lists and the records by id, no scan. Optional:
   *  a stand-in index of a test may lack it */
  withKey?(value: string): BusinessRecord[];
  /** every record, by sourceId then id */
  all(): BusinessRecord[];
  /** makes the order all() gives ahead, in steps with the event loop let through: after many records came (a source read whole) the next
   *  all() sorts them in one piece, which held the app's window for up to a second. A caller that may wait awaits this first; all() gives
   *  the same records with or without it. Optional: a stand-in index of a test may lack it */
  settle?(): Promise<void>;
  /** the live records of the sources `take` accepts (by the source's id and its contract label), source by source, in no given order —
   *  no copy and no sort, and the other sources are not touched, so a caller that needs a few classes does not go over every record. A
   *  caller may let the event loop through between records; a record added meanwhile may or may not come. Optional: a stand-in index of a
   *  test may lack it */
  ofSources?(take: (sourceId: string, label: string | undefined) => boolean): Iterable<BusinessRecord>;
  /** UX-P8C: the records of sourceId whose data[field] is value (a string, or a number as its String), by id. Like byKey and all
   *  it answers from views kept between calls (rebuilt only after an add), so a caller asking per record stays fast on a hub
   *  with ~12 000 records. The returned arrays are the caller's: changing one never changes the index. */
  where(sourceId: string, field: string, value: string): BusinessRecord[];
}
