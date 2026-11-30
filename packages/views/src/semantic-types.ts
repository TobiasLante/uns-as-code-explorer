// The contract of the Semantic view (E2). Written by the orchestrator; semantic.ts implements it.

/** one line of the Semantic view: the plant from sites/<site>/instances, the properties of a machine, the IT sources */
export interface SemanticRow {
  /** "i:<instance id>", "p:<instance id>:<property>", "it", "s:<sourceId>" */
  key: string;
  kind: 'level' | 'machine' | 'property' | 'it-header' | 'source';
  label: string;
  /** instance: its name; source: its profileRef */
  sub?: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** instance: its equipmentLevel */
  level?: string;
  /** machine: its class (profileId); property: the profile it belongs to */
  profile?: string;
  /** property: "T" (delivery telemetry) or "E" (any other delivery) */
  delivery?: 'T' | 'E';
  /** property: its unit code */
  unit?: string;
  /** property: the last value (several indexed topics: "<min> … <max>"); source: "<n> records" */
  value?: string;
  /** the newest receivedAt behind the value */
  at?: number;
  /** a property no topic carries, a source without records, a machine no topic resolves to */
  noData?: boolean;
}
