// The contract of quality. Written by the orchestrator; assess.ts implements it.
import type { Value } from '@uns-explorer/decoder-api';

/** one message of a topic: when it arrived and its decoded payload (undefined: not decodable) */
export interface Sample { receivedAt: number; value?: Value }

export interface QualityReport {
  messages: number;
  /** median of the receivedAt intervals; undefined with fewer than 2 samples */
  medianIntervalMs?: number;
  /** at least 3 samples, median > 0, and now − last receivedAt > 3 × median */
  stale: boolean;
  /** intervals > 3 × median (median > 0) */
  gaps: number;
  /** samples whose value is undefined */
  notJson: number;
  /** object samples without a payload time */
  timestampMissing: number;
  /** median of (receivedAt − payload time) over the samples that have a payload time; undefined if none */
  latencyMs?: number;
  /** consecutive samples (both with a payload time) whose payload time goes back */
  outOfOrder: number;
  /** consecutive decoded samples whose value type differs */
  typeChanges: number;
  /** consecutive object samples whose set of keys differs */
  fieldSetChanges: number;
  /** the string `unit` of the LAST object sample that has one */
  unit?: string;
  /** among object samples with a string `quality`: the share equal to "good" (any case); undefined if none */
  goodShare?: number;
}
