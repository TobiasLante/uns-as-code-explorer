// The contract of classify. Written by the orchestrator; classify.ts implements it.
import type { Value } from '@uns-explorer/decoder-api';

/** what is known about ONE topic */
export interface ClassifyInput {
  /** the decoded payload of its last message (undefined when it was not decodable) */
  value?: Value;
  /** NATS JetStream: the stream the topic is stored in */
  stream?: string;
  kafka?: { key: boolean; compacted: boolean };
  mqtt?: { qos: 0 | 1 | 2; retained: boolean };
  /** receivedAt of its recent messages, ascending (ms) */
  times: readonly number[];
}

export interface Classification {
  kind: 'telemetry' | 'transactional' | 'unknown';
  /** true only for a hint the broker or the payload states; heuristics are "probably" (false) */
  certain: boolean;
  reason: string;
}
