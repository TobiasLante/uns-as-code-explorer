// The contract of the entity detail (UX-P19B): one plant instance, live. Written by the orchestrator; entity.ts implements it.

export interface EntityAttribute {
  name: string;
  /** property.valueType when a string (ID, MD, PV, SP, LIM) */
  role?: string;
  unit?: string;
  delivery?: string;
  /** the topics that resolve to this instance and this property, by name */
  topics: string[];
  /** valueText of the last value of the newest of those topics (by its last receivedAt), when it decoded */
  value?: string;
  /** the last receivedAt of that newest topic */
  at?: number;
}

export interface EntityDetail {
  id: string;
  name?: string;
  level?: string;
  profileId?: string;
  /** the profile's displayName when a string, else its profileId (only when the profile is in the model) */
  profileName?: string;
  /** instance ids from the root to this one along partOf; stops at an unknown parent or a cycle */
  path: string[];
  /** the instances whose partOf is this one, by id */
  children: string[];
  /** the properties of its profile, in order */
  attributes: EntityAttribute[];
  /** the site's sources with instanceRef === id, by sourceId; mappings = columnMappings, else nodeMappings, else dataItemMappings length */
  sources: { sourceId: string; sourceType: string; mappings: number }[];
  /** the newest topic that resolves to this instance (property, decision, moved, kpi): its JSON when it decoded */
  lastMessage?: { topic: string; at: number; json?: string };
  /** records that name this instance: some data field is a string equal to its id or code; newest first, at most 20 */
  records: { key: string; label?: string; field: string; at: number }[];
}
