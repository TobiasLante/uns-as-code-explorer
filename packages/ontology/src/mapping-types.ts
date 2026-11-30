// The contract of the mapping explorer (UX-P17A). Written by the orchestrator; mapping.ts implements it.

/** one mapping: a column (IT), an OPC UA node or an MTConnect data item → an attribute of the profile */
export interface MappingRow {
  /** column, opcuaNodeId or dataItemId — the first of these that is a string */
  from: string;
  /** smAttribute */
  to: string;
  /** 0.2.8 UX-C6: a fixed value instead of a column (json const, core 6.0.0) — from is then "= <value>" */
  const?: string;
  /** 0.2.8 UX-C6: the source's words → the profile's (json valueMap, e.g. a B2MML code list: offen → Waiting) */
  values?: Record<string, string>;
  /** the target profile exists and has a property named `to` */
  known: boolean;
}

/** a profile one source fills: the main one (json.profileRef) first, then one per json.objects[] entry with a profileRef */
export interface MappingTarget {
  profileId: string;
  /** the profile's displayName when a string, else the profileId */
  profileName: string;
  /** the contract node labels whose profile is profileId, in node order */
  nodes: string[];
  rows: MappingRow[];
}

export interface SourceMapping {
  sourceId: string;
  path: string;
  /** json.sourceType when a string, else "" */
  sourceType: string;
  /** 'it' when json.columnMappings is an array (a table of records), else 'ot' */
  world: 'it' | 'ot';
  /** json.instanceRef when a string */
  instance?: string;
  targets: MappingTarget[];
  /** json.edges (IT): the foreign keys; mapped = the main target has a row from that column. 0.2.15 R0215-FIRSTOF (core 6.2.0): a
   *  firstOf edge gives one row per alternative, in priority order, alternative = its place (1..n); a plain edge has no alternative */
  edges: { type: string; column: string; target: string; mapped: boolean; alternative?: number }[];
}

/** per profile some source of the site fills: which of its properties any source maps, and which none does */
export interface ProfileCoverage {
  profileId: string;
  profileName: string;
  /** the number of the profile's properties (0 when the profile is not in the model) */
  properties: number;
  /** property names some row of some source maps to, in the profile's property order */
  mapped: string[];
  /** the profile's other properties, in its property order */
  unmapped: string[];
  /** the sources with a target of this profile, by sourceId */
  sources: string[];
}
