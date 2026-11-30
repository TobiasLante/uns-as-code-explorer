// The contract of the Follow view (E3a). Written by the orchestrator; follow.ts implements it.

/** how a step was reached from the step before it */
export interface FollowVia {
  /** the key of the step it came from: "<sourceId>/<id>" */
  from: string;
  relation: string;
  /** 0.2.13 UX-F1: what the link rests on (relations LinkBasis) */
  basis: 'edge' | 'relationship' | 'target' | 'reference' | 'value';
  direction: 'out' | 'in';
  field: string;
}

/** one link of a step, as the card lists it */
export interface FollowLink {
  /** 0.2.13 UX-F1: edge | relationship | target (declared by the model) or value (found by value, not declared) */
  basis: 'edge' | 'relationship' | 'target' | 'reference' | 'value';
  /** an edge declared with direction "in" (the target is the subject, e.g. JobOrder REQUIRES_MATERIAL this lot) */
  reverse?: boolean;
  /** UX-F1b: a target outside the model, e.g. "PLM Part.number" (not looked up) */
  external?: string;
  relation: string;
  direction: 'out' | 'in';
  field: string;
  value: string;
  targetIdProp: string;
  found: boolean;
  /** "<sourceId>/<id>" of the records, "instance:<id>" of the plant instances it reaches */
  targets: string[];
  problem?: string;
  /** UX-F2 (0.2.14): not found — the sources its target would come from (Follow asks the broker for it by the value) */
  loadFrom?: string[];
}

/** one card of the chain */
export interface FollowStep {
  /** "<sourceId>/<id>" */
  key: string;
  sourceId: string;
  id: string;
  label?: string;
  keyValue: string;
  /** "<isa95.objectModel> · Part <isa95.part>" of the source's profile (only the object model when there is no part) */
  isa95?: string;
  depth: number;
  via?: FollowVia;
  links: FollowLink[];
  receivedAt: number;
  /** what was sent: the subject, event type and decoded payload of the record's message */
  topic: string;
  eventType: string;
  data: Record<string, unknown>;
}
