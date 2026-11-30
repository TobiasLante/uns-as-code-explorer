// The contract of the model map (UX-P19A): the whole model on one canvas. Written by the orchestrator; model-map.ts implements it.

/** the domain of a profile: its folder below standard/profiles/ (standard/profiles/<domain>/…) when it is one of these, else other */
export type Domain = 'equipment' | 'operations' | 'batch' | 'material' | 'quality' | 'personnel' | 'intelligence' | 'other';

export interface MapCard {
  profileId: string;
  /** json.displayName when a string, else the profileId */
  name: string;
  /** json.isa95.objectModel when a string */
  objectModel?: string;
  /** json.isa95.equipmentLevel when a string */
  level?: string;
  /** the number of properties */
  attributes: number;
  /** json.abstract === true */
  abstract: boolean;
  /** 0.3.0: the norm the class comes from — json.isa88 (ISA-88 BatchML) before json.isa95.part (ISA-95 Part n); unset when the model
   *  names neither (an extension, e.g. isa95.objectModel "Extension") */
  norm?: { standard: 'ISA-95' | 'ISA-88'; part?: number };
  /** 0.3.0 P1: json.layer when it is one of the three layers the model names (use-case | process | resource) */
  layer?: 'use-case' | 'process' | 'resource';
}

export interface MapColumn { name: string; cards: MapCard[] }

export interface MapDomain { domain: Domain; columns: MapColumn[] }

/** a line between two cards: a contract edge (from the node's profile to each target node's profile) or a parentType */
export interface MapLink { from: string; to: string; type: string; kind: 'contract' | 'parent' }

export interface ModelMap {
  domains: MapDomain[];
  links: MapLink[];
  counts: { profiles: number; properties: number; withoutProperties: number; relationships: number; entities: number };
}
