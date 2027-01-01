// @uns-explorer/connector-api — The interface every broker connector implements. Read only: there is no publish.
import type { Message } from '@uns-explorer/core';

export interface ConnectOptions {
  /** e.g. "nats://host:4222", "tls://host:4222", "mqtt://host:1883", "kafka://host:9092" */
  url: string;
  user?: string;
  password?: string;
  /** NATS: a .creds file (JWT + nkey seed) */
  credsFile?: string;
  /** NATS (0.2.2): the access key — one line, a bearer user JWT (the demo broker); used when no creds file is given */
  accessKey?: string;
  /** a CA file (PEM); given → TLS is required. SEC-17 (audit 0.2.14 #17): with ws:// the connect is refused ("a CA file needs wss://") */
  caFile?: string;
}

/** full (0.2.20-rc5): the broker refused the connection at its connection cap ("maximum … connections exceeded") */
export type ConnectFailure = 'unreachable' | 'auth' | 'tls' | 'full' | 'other';

/** why a connect failed — the reason the Connect screen shows */
export class ConnectError extends Error {
  readonly reason: ConnectFailure;
  constructor(reason: ConnectFailure, message: string) {
    super(message);
    this.name = 'ConnectError';
    this.reason = reason;
  }
}

/** SEC-1 (audit 0.2.14 #1, critical): a subject or subject filter that may go into a request to the broker. nats.js puts a consumer's
 *  filter and a direct get's subject into the request subject and checks only "not empty"; the protocol line ends at CR/LF, so a filter
 *  from a model or a broker with CR/LF became protocol lines of their own, sent with the user's rights. Safe: no whitespace, no control
 *  character, no empty token; '*' and '>' only as a whole token, '>' only as the last. */
export function isSafeSubject(subject: string): boolean {
  if (typeof subject !== 'string' || subject === '' || /[\s\u0000-\u001f\u007f]/.test(subject)) return false;
  const tokens = subject.split('.');
  return tokens.every((t, i) => t !== '' && (t === '*' || (t === '>' ? i === tokens.length - 1 : !/[*>]/.test(t))));
}

export interface StreamInfo { name: string; subjects: string[] }

/** one version of a record subject (Connector.historyOf) */
export interface HistoryEntry { seq: number; receivedAt: number; msgId: string; payload: Uint8Array; repeats: number }

/** Snapshot of a connector's state, returned by Connector.info(): broker kind and URL, the streams the login may list, and the connection and scan progress, so the Explorer can show them without reading the broker itself */
export interface ConnectorInfo {
  kind: 'nats' | 'mqtt' | 'kafka';
  url: string;
  /** NATS JetStream streams the login may list ([] when none or not allowed) */
  streams: StreamInfo[];
  /** UX-P13E: the kinds of records (subject without its last token) of which subscribeAll read only the newest share: a stream
   *  with more subjects than the history limit. read = the share, subjects = how many subjects of that kind the stream holds.
   *  SEC-10 (audit 0.2.14 #10): kind ">" = the whole stream, the scan's deadline passed before it was read to the end (read = what it
   *  read of it, 0 when not reached; subjects = how many subjects the stream holds). */
  partial?: { stream: string; kind: string; read: number; subjects: number }[];
  /** 0.2.22 F18: the broker's pointer index (stream holding only index.* subjects): its name and how many pointers it held when listed */
  index?: { stream: string; pointers: number };
  /** 0.2.0 L1: what the connection does now — open, reconnecting (with why) or closed; absent before connect.
   *  MQTT does not reconnect and gives it only once the connection is closed: absent there also means open */
  link?: { state: 'open' | 'reconnecting' | 'closed'; reason?: string };
  /** 0.2.7 UX-SC1 (owner 29.10.2026: "einloggen -> connected -> scanning"): reading what the broker holds after the connect —
   *  streams = how many hold something, done = how many are read, stream = the one being read now, read = values so far.
   *  Absent where there is nothing to read back (MQTT, Kafka). */
  scan?: { state: 'scanning' | 'done'; streams: number; done: number; stream?: string; read: number };
}

/** what every broker connector (NATS, MQTT, Kafka) implements, so the Explorer reads any broker the same way. Read only: connect,
 *  scan, read history and live values. The optional methods exist only where the broker can do them. */
export interface Connector {
  readonly kind: 'nats' | 'mqtt' | 'kafka';
  /** rejects with a ConnectError */
  connect(opts: ConnectOptions): Promise<void>;
  /** everything the login may read; meta.stream when the message's subject lies in a known stream */
  subscribeAll(onMessage: (m: Message) => void): Promise<void>;
  info(): ConnectorInfo;
  /** UX-G2 (0.2.13): after the scan, read what the broker holds under one subject filter (the last value per subject, up to the history
   *  limit) through subscribeAll's onMessage (meta.history "true"); subjects = how many it holds (0 = nothing), read = handed on.
   *  undefined when the connector cannot (no history on this broker, not subscribed yet). Optional: MQTT and Kafka have none.
   *  SEC-1 (audit 0.2.14 #1): a filter that is not isSafeSubject is never sent — { subjects: 0, read: 0 }. */
  readFilter?(filter: string): Promise<{ subjects: number; read: number } | undefined>;
  /** UX-F2 (0.2.14, owner 11.11.2026: Follow loads a target it misses): the last message of every subject under these narrow filters
   *  (one record each, e.g. business.*.werk1.*.erp-customer-orders.*.CO-1 — a record has a subject per event type), handed on through
   *  subscribeAll's onMessage like history (meta.history "true"); how many. Fast also for a miss (no consumer, no wait). A filter is cut
   *  at a few subjects: no way to read a kind. undefined before the streams are known or after close. Optional: MQTT and Kafka have none.
   *  SEC-1: a filter, or a subject the stream holds, that is not isSafeSubject is skipped (never sent). */
  readLast?(filters: string[]): Promise<number | undefined>;
  /** 0.7.2-j J5c (owner 17.11.2026, plan history: BUSINESS keeps up to 100 versions per subject): the versions of ONE record subject in
   *  stream order; consecutive versions with the same Nats-Msg-Id (the daily full walk re-sending an unchanged record) are one entry,
   *  repeats = how many more times it came. A→B→A stays three entries. undefined before the streams are known or after close, [] for a
   *  subject no stream holds. Optional: MQTT and Kafka have none. SEC-1: an unsafe subject is never sent ([]). */
  historyOf?(subject: string): Promise<HistoryEntry[] | undefined>;
  /** 0.2.19 F5 (18.11.2026, live demo: order_context said "no record of the order" — the scan's sample never reached the rare kind): what
   *  the broker holds under one subject filter, like readFilter, but where it holds more subjects than the history limit the NEWEST are
   *  read (from the stream sequence where the newest limit messages begin), not the oldest. subjects = how many it holds, read = how many
   *  different subjects were handed on (meta.history "true"). Works as soon as the streams are known (also during the scan); its consumers
   *  are removed after use; it stops at its deadline. undefined before the streams are known or after close. Optional: MQTT and Kafka have
   *  none. SEC-1: a filter that is not isSafeSubject is never sent — { subjects: 0, read: 0 }.
   *  0.2.21 F14 (owner 19.11.2026: „nach Auftrag oder Zeitfenster, nicht die neuesten 20.000“): with `from` (epoch ms) the filter is read from
   *  that time on (the window's start, forward), at most the limit — not the newest of the stream. */
  /** 0.2.23-rc1 (own six-question run 24.11.2026: the app ran out of memory after six questions — every period read stayed in the session):
   *  with `deliver` what is read goes to it instead of the subscriber, and nothing is kept */
  readNewest?(filter: string, opts?: { from?: number; deliver?: (m: Message) => void }): Promise<{ subjects: number; read: number; complete?: boolean } | undefined>;
  /** 0.2.21 F18 (owner 19./20.11.2026: index „will ich“; UNSaC 0.7.5 UNS_INDEX): the pointers under an index filter
   *  (index.<target class>.<token(key)>.>) — each { subject, seq, at } of a business record; all of them, not cut at the history limit.
   *  undefined when the broker has no index stream. Index subjects are never handed on as topics (scan and live). */
  readIndex?(filter: string): Promise<{ subject: string; seq: number; at: string }[] | undefined>;
  /** 0.2.22 Q (owner 20.11.2026, decision: window questions summed in UNSaC central): the window query, request/reply on the fixed subject
   *  unsac.query.window (opt-81 0.7.7 contract) — the parsed reply; { unavailable } when no UNSaC answers (never a throw) */
  queryWindow?(req: Record<string, unknown>): Promise<unknown>;
  /** 0.2.22 Q2: the signals query of UNSaC (unsac.query.signals, opt-81 contract 20.11.) — a machine's signals over a window; { unavailable } when no UNSaC answers */
  querySignals?(req: Record<string, unknown>): Promise<unknown>;
  /** 0.2.22 context layer (owner 20.11.: 99 % ISA-95): UNSaC's work record query (unsac.query.record) — the WorkRecord of a WorkRecordSpecification for an anchor */
  queryRecord?(req: Record<string, unknown>): Promise<unknown>;
  /** 0.2.24: the model of the UNSaC on this broker, so a person sees the model without reaching the model git (unsac.query.model, UNSaC
   *  0.8.1 M1) — versions and gzip pages of its files; { unavailable } when no UNSaC answers */
  queryModel?(req: Record<string, unknown>): Promise<unknown>;
  /** idempotent; no message is delivered after it resolved */
  close(): Promise<void>;
}
