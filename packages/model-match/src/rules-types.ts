// The contract of the rules part of model-match. Written by the orchestrator; rules.ts implements it.
import type { Constraint, Json } from '@uns-explorer/model-git';

/** where a rule's band comes from */
export interface RuleBand {
  origin: 'profile' | 'recipe' | 'settings' | 'none';
  /** the band / limits / value (absent for origin none) */
  band?: Json;
  /** the recipe or settings file it was read from (recipe and settings only) */
  file?: string;
  /** require.valueFrom, e.g. "recipe:mould_temp_band" (valueFrom rules only) */
  key?: string;
}

export interface RuleView {
  constraint: Constraint;
  /** require.op */
  op: string;
  band: RuleBand;
}
