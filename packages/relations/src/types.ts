// The contract of relations. Written by the orchestrator; links.ts implements it.
import type { Instance } from '@uns-explorer/model-git';
import type { BusinessRecord } from '@uns-explorer/records';

/** UX-F1 (0.2.13): what a link rests on — edge: the source declares it; relationship: a relationship of the profile, carried by the
 *  field that names its targetIdProp; target: a Link property with refStatus.target {node, key}; value: the model names no target —
 *  the value is the key of records of another kind (found by value, not declared); reference (0.2.21 F11, opt-81 19.11.2026): a property
 *  whose target the model declares as refOnly — a value reference, never a relation (target is then only a kind "edge" declaration) */
export type LinkBasis = 'edge' | 'relationship' | 'target' | 'reference' | 'value';

/** one relation of a record, resolved against the records on the broker and the plant instances */
export interface Link {
  basis: LinkBasis;
  /** an edge the source declares with direction "in": the target is the subject (e.g. JobOrder REQUIRES_MATERIAL this lot) */
  reverse?: boolean;
  /** UX-F1b: a target outside the model (refStatus.external): "<system> <object>.<key>", e.g. "PLM Part.number" — not looked up */
  external?: string;
  /** the edge or relationship type (PART_OF, RESPONDS_TO, …), or "field" for a Link the model declares no edge for */
  relation: string;
  /** out: this record refers to the target; in: another record refers to this one */
  direction: 'out' | 'in';
  /** the payload field that carries the reference (on this record for out, on the other records for in) */
  field: string;
  /** the referenced key value ('' when the field is missing) */
  value: string;
  /** the key property looked for ('' when a field reference names no known key) */
  targetIdProp: string;
  records: BusinessRecord[];
  /** out links to element_id: the plant instances whose id or code is the value */
  instances: Instance[];
  /** records.length + instances.length > 0 */
  found: boolean;
  /** the source file that declares the edge ('' for a field reference) */
  declaredIn: string;
  /** why the link cannot be resolved by the model itself (e.g. an fkColumn without a column mapping) */
  problem?: string;
  /** UX-F2 (0.2.14): an out link not found — the sources a record of its target would come from, so Follow can ask the broker for that
   *  record by its id (the value). Declared: the nodes the model names; by value: the nodes whose key the field's name ends with. Never
   *  for a plant instance (element_id), a target outside the model, an empty value or a link in. */
  loadFrom?: string[];
}
