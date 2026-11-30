// The contract of gaps. Written by the orchestrator; model-gaps.ts implements it.
import type { Model } from '@uns-explorer/model-git';
import type { Resolution } from '@uns-explorer/model-match';
import type { Value } from '@uns-explorer/decoder-api';
import type { RecordIndex } from '@uns-explorer/records';

export type GapKind = 'silent-sources' | 'silent-machines' | 'unknown-topics' | 'not-json' | 'connection' | 'release-title' | 'release-format' | 'model-problems'
  | 'broken-keys' | 'unchecked-keys' | 'unmapped-edges' | 'programs-without-recipe' | 'join-broken'
  /** UX-G1/G2 (0.2.13) */
  | 'previous-form' | 'unseen-sources'
  /** 0.2.19: machines the model gives no OT source (they cannot be silent) */
  | 'machines-without-source';

/** one thing the model promises and the broker does not deliver (or the other way round) */
export interface Gap {
  kind: GapKind;
  severity: 'break' | 'mismatch' | 'note';
  title: string;
  /** where the two sides were read */
  evidence: string[];
  items: string[];
}

/** a topic seen on the broker, resolved against the model */
export interface ObservedTopic {
  topic: string;
  resolution: Resolution;
  /** the decoded last payload; undefined when it was not decodable */
  lastValue?: Value;
  /** UX-G1 (0.2.13): when its last message was stored / received (ms) */
  at?: number;
}

export interface GapInput {
  model: Model;
  site: string;
  topics: ObservedTopic[];
  /** the broker URL connected to, e.g. "tls://unsac-hub-nats:4222" */
  connectedUrl?: string;
  /** UX-G2 (0.2.13): the scan read part of a stream only (its kinds come from a sample) — a source not seen may still be there */
  partial?: boolean;
  /** UX-G2: IT sources the broker was asked for after the scan (by the source's subject filter): how many subjects it holds (0 = none) */
  checked?: Record<string, number>;
}

export interface RecordGapInput {
  model: Model;
  site: string;
  index: RecordIndex;
  /** the programs / articles seen running on the machines (program_ref values) */
  programs: string[];
  /** UX-P10C: sources of which only part of the records was read (by sourceId): read of total subjects. A key that points into
   *  such a source and finds nothing is not broken — it is unchecked (the record may be older than what was read). */
  partial?: Record<string, { read: number; total: number }>;
}
