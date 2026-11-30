// The contract of the ontology views (UX-P16A). Written by the orchestrator; profile-graph.ts implements it.

/** one profile as a card: what it is and what it has */
export interface ProfileCard {
  profileId: string;
  /** json.version when a string, else "" */
  version: string;
  /** json.displayName when a string, else the profileId */
  displayName: string;
  /** json.category / json.description when a string, else "" */
  category: string;
  description: string;
  /** when json.isa95 is an object with a string objectModel: part when a number; level = equipmentLevel when a string, else
   *  String(level) when level is a number */
  isa95?: { objectModel: string; part?: number; level?: string };
  /** profile.properties in order; dataType when a string else ""; unit / delivery when strings; required === true */
  properties: { name: string; dataType: string; unit?: string; delivery?: string; required: boolean }[];
  /** the names of profile.constraints (the rules), in order */
  constraints: string[];
}

export type NeighborKind = 'parent' | 'child' | 'contract-out' | 'contract-in' | 'source' | 'instance';

/** something connected to the profile, drawn around its card */
export interface Neighbor {
  kind: NeighborKind;
  label: string;
  /** what joins them: "is a", "specialised by", the contract edge type, "feeds", "instance" */
  relation: string;
  /** the neighbour's own profile, to open it next */
  profileId?: string;
  detail?: string;
}

/** parentType (json.parentType) names either a profileId or — in the real model — a contract node label ("Machine"): the parent is
 *  the profile of that id, else the profile of that contract node, else (label and profileId) the text itself. A child is a profile
 *  whose parentType is this profileId or one of this profile's contract node labels. */
export interface ProfileGraph {
  card: ProfileCard;
  /** the contract node labels whose profile is this one, in node order */
  nodes: string[];
  neighbors: Neighbor[];
}

/** a line of the profile list: every profile, by category then displayName then profileId */
export interface ProfileEntry { profileId: string; displayName: string; category: string }
