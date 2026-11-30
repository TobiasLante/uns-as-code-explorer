// The contract of resolveTopic. Written by the orchestrator; resolve.ts implements it.
import type { Constraint, Instance, Profile, Property, Source } from '@uns-explorer/model-git';

/** what a topic is in the model; previous (UX-G1, 0.2.13): the topic has the previous subject form of the convention */
export type Resolution = ResolutionKind & { previous?: { changedIn: string; until: string; version: string } };
export type ResolutionKind =
  /** a property of the machine's profile; index from a trailing "#<n>" of the attribute */
  | { kind: 'property'; instance: Instance; profile: Profile; property: Property; index?: number; deliveryMatches: boolean }
  /** "deviation_<constraint>": the result of a rule of the profile */
  | { kind: 'decision'; instance: Instance; profile: Profile; constraint: Constraint }
  /** an attribute the profile moved to another profile (profile.json.movedAttributes[].as) */
  | { kind: 'moved'; instance: Instance; profile: Profile; attribute: string; to: string; since: string }
  /** "kpi_<name>": a KPI result for the machine */
  | { kind: 'kpi'; instance: Instance; profile: Profile; name: string }
  /** a record of an IT source; id decoded (decodeURIComponent) */
  | { kind: 'record'; source: Source; profile?: Profile; entity: string; eventType: string; id: string }
  /** not in the model, and why */
  | { kind: 'unknown'; reason: string; instance?: Instance; profile?: Profile };
