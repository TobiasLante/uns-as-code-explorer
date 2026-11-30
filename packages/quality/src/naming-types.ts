// The contract of the naming lint. Written by the orchestrator; naming.ts implements it.

export type NamingKind = 'special-characters' | 'mixed-styles' | 'case-duplicates';

export interface NamingFinding {
  kind: NamingKind;
  /** special-characters: the node itself; mixed-styles and case-duplicates: the parent whose children are compared */
  path: string[];
  names: string[];
  detail: string;
}
