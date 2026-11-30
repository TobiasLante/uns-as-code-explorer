// The contract of decisions. Written by the orchestrator; explain.ts implements it.
import type { Constraint, Json, JsonObject, Model, ReleaseTag } from '@uns-explorer/model-git';
import type { RuleBand } from '@uns-explorer/model-match';

/** a message as it came from the broker (payload decoded) */
export interface BrokerMessage { topic: string; payload: JsonObject; receivedAt: number }

export interface DecisionContext {
  site: string;
  /** every release tag of the model git */
  tags: ReleaseTag[];
  /** the model at the decision's release tag (the caller loads it); absent when that tag is not in the git */
  modelAtRelease?: Model;
  /** the model the Explorer shows now, to tell whether the rule changed since */
  currentModel?: Model;
  /** the article / program running at that moment (for a recipe band) */
  article?: string;
  /** unsac.receipt.<consumer> messages */
  receipts: BrokerMessage[];
}

export interface Explanation {
  ruleId: string;
  /** raised, cleared, resting, … as the broker says */
  value: string;
  ruleVersion?: string;
  severity?: string;
  /** payload.timestamp, else the receive time as ISO */
  at: string;
  /** payload.observed; a JSON string is parsed */
  observed?: Json;
  machine?: string;
  profileId?: string;
  releaseVersion?: string;
  release?: ReleaseTag;
  /** the rule as it was in that release */
  rule?: Constraint;
  /** compared with the current model: same, changed, missing — unknown when either side is not known */
  ruleInCurrent: 'same' | 'changed' | 'missing' | 'unknown';
  /** the attributes the rule reads: require.attr, then when.attr */
  reads: string[];
  band?: RuleBand;
  /** the latest receipt of the machine's edge (consumerId edge-<machine>) */
  receipt?: { consumerId: string; commit: string; accepted: boolean; sameRelease: boolean };
  problems: string[];
}
