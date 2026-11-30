// The contract of the machine joins (UX-P21A): the business records that name one plant instance, by the fields the model declares
// as references, with the names the model gives the instance. Written by the orchestrator; joins.ts implements it.
// UX-P22A (core 6.0.0, owner 24.09.: the machine key is element_id = the codes of the partOf chain): a record joins on the element_id
// its machine reference RESOLVES to, never on the raw string — by an edge to element_id first, a Link value (refOnly) only without one.
import type { JsonObject } from '@uns-explorer/model-git';

/** a name of the instance in the data: its id, its code, or a name from the site's machine-identity map */
export interface JoinName {
  name: string;
  /** id: the instance id; code: inst.code; erp: erpMachineRef of the identity entry; alias: one of its erpMachineRefAliases */
  via: 'id' | 'code' | 'erp' | 'alias' | 'element';
}

/** a field of a source that may reference a machine */
export interface JoinField {
  /** the data field (the smAttribute) */
  field: string;
  /** edge: an edge of the source whose targetIdProp is (or, as an array, includes) "element_id", its fkColumn's smAttribute;
   *  link: a property of the source's profile with category "Link" whose name is the field of some edge field of the site */
  /** element (0.7.2-j J5): the record's envelope element_id, no data field */
  kind: 'edge' | 'link' | 'element';
  /** the edge type (kind edge) */
  edge?: string;
  /** refStatus.kind of the profile property when a string (kind link), e.g. "refOnly" */
  refStatus?: string;
  /** F13: the target node of a reference whose key is element_id (e.g. Machine) */
  target?: string;
  /** refStatus.reason of the profile property when a string (kind link) */
  reason?: string;
}

export interface JoinedRecord {
  /** `${sourceId}/${id}` */
  key: string;
  sourceId: string;
  id: string;
  /** the record's subject */
  topic: string;
  /** UX-P22A: the record's eventType (from its subject) */
  eventType: string;
  at: number;
  /** the join field that matched, and its value */
  field: JoinField;
  value: string;
  /** the JoinName the value equals */
  name: JoinName;
  data: JsonObject;
  /** UX-P22A: the element_id the value resolved to (the joined instance's elementIdOf) */
  elementId: string;
  /** UX-P22A: edge — the field is an edge of the source to element_id; resolved — a Link value (e.g. refOnly) of a record without one */
  /** element (0.7.2-j J5): the record's envelope element_id decided — element id → instance from the model, the data's names do not count */
  how: 'edge' | 'resolved' | 'element' | 'reference';
}

/** UX-P22A: one name of the machine for the header — where it comes from */
export interface IdentityName {
  name: string;
  /** bus: busMachineId (the instance id); code: inst.code; erp / alias: the identity entry; opcua: machineName of an OPC UA source of the instance */
  via: 'bus' | 'code' | 'erp' | 'alias' | 'opcua';
}

export interface JoinGroup {
  /** profileRef of the sources of these records */
  profileId: string;
  /** the profile's displayName when a string, else its profileId */
  profileName: string;
  /** UX-P22A: the entity token of the subject column — the profile's kgNodeLabel when a string, else its profileId */
  entity: string;
  /** every joined record of this profile */
  count: number;
  /** the newest 5: at descending, then key */
  records: JoinedRecord[];
  /** F3 (0.7.2-j): per property of the profile with an enum (a code list in git), the counts of its values over ALL joined records of
   *  this profile (not cut); a property without any value is left out */
  values: Record<string, Record<string, number>>;
  /** F13 (opt-81 19.11.2026): the records name the machine only through a declared refOnly reference (field, target node) — matched by
   *  value, no graph path; a group of its own beside the joined records of the same profile */
  reference?: { field: string; target: string };
  /** F16: the keys of every record of a reference group (records is cut to the newest) */
  ids?: string[];
}

export interface MachineJoins {
  id: string;
  names: JoinName[];
  /** UX-P22A: the instance's element_id; undefined when its partOf chain breaks */
  elementId?: string;
  /** UX-P22A: every known name, for the header: bus id, code, ERP name, aliases, OPC UA machineName — each (name, via) once */
  identity: IdentityName[];
  /** UX-P22A: evidence.on of the first machine-identity entry of the instance whose evidence.on is a string */
  evidenceOn?: string;
  /** count descending, then profileId */
  groups: JoinGroup[];
}

/** a value of a machine reference that names no instance of the site — UX-P22A: the record's deciding field, "unresolved" */
export interface BrokenJoin {
  sourceId: string;
  field: string;
  kind: 'edge' | 'link' | 'element';
  value: string;
  /** records with this value */
  count: number;
}
