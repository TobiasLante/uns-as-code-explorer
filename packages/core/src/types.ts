// The contract of the live topic tree. Written by the orchestrator; the tree (tree.ts) implements it.

/** One message as a connector hands it over. receivedAt is milliseconds since the epoch. */
export interface Message {
  topic: string;
  payload: Uint8Array;
  receivedAt: number;
  meta?: Readonly<Record<string, string>>;
}

export interface TopicNode {
  readonly name: string;
  /** the levels from the root to this node; the root has [] */
  readonly path: readonly string[];
  readonly children: Map<string, TopicNode>;
  /** messages on exactly this topic */
  count: number;
  /** messages on this topic and every topic below it */
  total: number;
  /** the message with the highest receivedAt on exactly this topic; on equal receivedAt the one inserted later */
  last?: Message;
  /** messages on exactly this topic, ascending receivedAt (equal: insert order), at most historySize — the newest kept */
  history: Message[];
  /** receivedAt of the messages on exactly this topic, ascending, none older than (newest receivedAt here − rateWindowMs) */
  recent: number[];
}

export interface TreeOptions {
  /** level separator: "/" for MQTT, "." for NATS and Kafka */
  separator: string;
  /** default 20 */
  historySize?: number;
  /** default 10000 */
  rateWindowMs?: number;
  /** 0.3.0 memory: false = the nodes keep no message (last and history stay empty) — for a caller that keeps the last message itself
   *  (the session: ~285 k topics on the demo hub); default true */
  keepMessages?: boolean;
}

/** sibling leaves that differ only by a trailing index, e.g. hotrunnerTempC#0 … hotrunnerTempC#7 */
export interface LeafGroup {
  base: string;
  separator: string;
  /** ascending by the numeric index */
  members: TopicNode[];
}
