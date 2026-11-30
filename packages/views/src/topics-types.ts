// The contract of the Topics view (E1). Written by the orchestrator; topics.ts implements it.

/** one line of the topic tree as the Topics view shows it */
export interface TopicRow {
  /** the node's path joined with the session separator; for a group: the parent's key + separator + base + separator + "×" */
  key: string;
  /** the node name, or for a group "<base><separator>×<n>" */
  label: string;
  /** 0 for the children of the root */
  depth: number;
  kind: 'node' | 'group';
  hasChildren: boolean;
  expanded: boolean;
  /** messages on this node and below (a group: the sum of its members) */
  total: number;
  /** messages per second on this node and below at `now`, one decimal (a group: the sum) */
  rate: number;
  /** a topic (count > 0): its classification kind and whether it is certain */
  cls?: { kind: 'telemetry' | 'transactional' | 'unknown'; certain: boolean; reason: string };
  /** a topic: its last value as short text; a group: "<min> … <max>" of its members' numeric values */
  last?: string;
  /** a topic whose last payload no decoder could read */
  notDecodable?: boolean;
  /** UX-P15B: a topic whose value changed: valueText of the value before, and when the change came (TopicState.previous / changedAt) */
  prev?: string;
  changedAt?: number;
}
