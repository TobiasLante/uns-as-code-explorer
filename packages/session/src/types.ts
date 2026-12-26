// The contract of a session. Written by the orchestrator; session.ts implements it.
import type { Message, TopicNode, TopicTree } from '@uns-explorer/core';
import type { Connector, ConnectOptions } from '@uns-explorer/connector-api';
import type { Decoded, Decoder, Value } from '@uns-explorer/decoder-api';
import type { Classification } from '@uns-explorer/classify';
import type { QualityReport, Sample } from '@uns-explorer/quality';
import type { Model } from '@uns-explorer/model-git';
import type { Resolution, SubjectPattern } from '@uns-explorer/model-match';
import type { RecordIndex } from '@uns-explorer/records';

export interface SessionOptions {
  connector: Connector;
  decoders: Decoder[];
  /** 0.2.7 UX-SC1: how long start waits for the subscription before it says connected and reads the rest behind (default 1500) */
  startWaitMs?: number;
  /** "." for NATS and Kafka, "/" for MQTT */
  separator: '.' | '/';
  /** samples kept per topic for classify and quality; default 50 */
  sampleSize?: number;
  /** UX-P15A: how far back `history` reaches, in ms before the topic's newest receivedAt; default 300000 (5 minutes) */
  historyMs?: number;
  /** UX-P15A: at most this many history entries per topic (the oldest go first); default 3000 */
  historyMax?: number;
  /** SEC-10 (audit 0.2.14 #10): per topic, history and samples each hold at most this many payload bytes (the oldest go first, the
   *  newest always stays); default 2 MiB */
  historyBytes?: number;
}

/** everything the session knows about one topic */
export interface TopicState {
  topic: string;
  node: TopicNode;
  /** decodeWith(decoders, last message); undefined when no decoder could decode it */
  last?: Decoded;
  /** the last sampleSize messages: receivedAt and the decoded value (when ok), ascending */
  samples: Sample[];
  /** meta of the last message */
  meta?: Readonly<Record<string, string>>;
  /** UX-P15A: the bytes of the last message, as they came */
  payload: Uint8Array;
  /** UX-P15A: every message of the last historyMs (receivedAt ≥ the newest receivedAt of this topic − historyMs), in arrival
   *  order, at most historyMax (and historyBytes of payload); like samples: receivedAt and the decoded value when ok */
  history: Sample[];
  /** UX-P15A: when the last message decoded ok to a value that differs (JSON.stringify) from the last ok value before it:
   *  that earlier value and the receivedAt of the change. Unchanged by a message with the same value or one that does not decode. */
  previous?: Value;
  changedAt?: number;
  classification: Classification;
  /** only when a model is set */
  resolution?: Resolution;
}

/** The live picture of one broker connection (see createSession): it keeps the topic tree, the last messages and the model
 *  resolution of every topic, so the app asks this one object instead of the broker each time it needs to show something. */
export interface Session {
  readonly tree: TopicTree;
  /** connect, then subscribe to everything; every message goes through ingest. 0.2.7 UX-SC1: resolves once connected and
   *  subscribed — what the broker holds is read behind it (the connector's info().scan); a failure in the first moment still rejects */
  start(opts: ConnectOptions): Promise<void>;
  ingest(m: Message): void;
  /** set (or replace) the model: resolve every known topic again and rebuild the record index from the last messages */
  setModel(model: Model, site: string): void;
  model(): { model: Model; site: string; patterns: SubjectPattern[] } | undefined;
  topic(topic: string): TopicState | undefined;
  /** every topic, by name */
  topics(): TopicState[];
  /** makes the order topics() gives ahead, in steps with the event loop let through: after many topics came (the scan of a broker) the next
   *  topics() sorts them in one piece, which held the app's window for over a second. A caller that may wait awaits this first; topics()
   *  gives the same topics with or without it. Optional: a stand-in session of a test may lack it */
  settleTopics?(): Promise<void>;
  /** the number of topics, without building the list */
  topicCount(): number;
  /** The topics that resolve to one instance (its signals, rules, KPIs), sorted by topic name, from a lookup rather than a scan of
   *  all topics. Optional: callers fall back to topics() when a session does not provide it. */
  topicsOf?(instanceId: string): TopicState[];
  quality(topic: string, now: number): QualityReport | undefined;
  /** undefined until a model is set */
  records(): RecordIndex | undefined;
  /** UX-G2 (0.2.13): after the scan, ask the broker for every IT source of the model that has no record in the current subject form —
   *  by its subject filter in the current and in the previous form (connector.readFilter); what comes in is ingested like any message.
   *  Per source asked: subjects found now / in the previous form. Asked once per model (later calls give the same answer). undefined
   *  when there is no model or the connector cannot read by filter. SEC-1 (audit 0.2.14 #1): a filter from model strings (pattern,
   *  sourceId, site) with whitespace, a control character or an empty token is never asked. */
  completeSources(): Promise<Record<string, { now: number; before: number }> | undefined>;
  /** UX-F2 (0.2.14, owner 11.11.2026: Follow loads a target it misses): ask the broker for these records by id — the subject of each in
   *  the current and the previous form (other tokens open: a record has a subject per event type) — in one question to the connector;
   *  what comes in is a record like any other. Each record once per model (a miss too, for two minutes). How many messages came; 0 when
   *  the connector cannot (MQTT, Kafka), for an unknown source or an empty id. SEC-9 (audit 0.2.14 #9): per call at most 100 records in
   *  at most 400 filters, in the order given (the rest is left for the next call); an id that cannot be encoded is skipped; at most
   *  5,000 records remembered. SEC-1: a filter from model strings with whitespace or a control character is never asked. */
  loadRecords(wanted: { sourceId: string; id: string }[]): Promise<number>;
  /** 0.2.19 F5 (18.11.2026): read one IT source of the model whole — its subject filter in the current and the previous form — through
   *  connector.readNewest (where it holds more than the history limit: the newest); what comes in is ingested like any message. Summed
   *  over the forms: subjects held, subjects read. undefined without a model, for a source the site lacks, when the connector cannot
   *  (MQTT, Kafka, a replay) or no form could be read. SEC-1: a filter from model strings that is not a safe subject is never asked. */
  /** 0.2.21 F14: with `from` (epoch ms) the source is read from that time on (connector.readNewest's window) */
  loadSource(sourceId: string, opts?: { from?: number }): Promise<{ subjects: number; read: number; complete?: boolean } | undefined>;
  /** 0.2.23-rc1: the source read as loadSource does, each record handed to onRecord and nothing kept in the session (a comparison's period
   *  export — kept, six questions ran the app out of memory) */
  readSource?(sourceId: string, opts: { from?: number }, onRecord: (r: { sourceId: string; id: string; data: unknown; receivedAt: number }) => void): Promise<{ subjects: number; read: number; complete?: boolean } | undefined>;
  /** 0.2.21 F18: every record the pointer index lists for one target (index.<node>.<token(value)>.>), read by its subject — complete,
   *  not the newest N. undefined when the broker has no index. */
  loadIndexed(node: string, value: string): Promise<{ pointers: number; read: number } | undefined>;
  stop(): Promise<void>;
}
