// @uns-explorer/ontology — the model as a graph: a profile with what is around it, and which source maps what. No I/O.
export type { ProfileCard, NeighborKind, Neighbor, ProfileGraph, ProfileEntry } from './types.ts';
export { profileGraph, profileIndex } from './profile-graph.ts';
export type { MappingRow, MappingTarget, SourceMapping, ProfileCoverage } from './mapping-types.ts';
export { mappingIndex, coverage } from './mapping.ts';
export type { Domain, MapCard, MapColumn, MapDomain, MapLink, ModelMap } from './map-types.ts';
export { modelMap, EQUIPMENT_LEVELS, DOMAIN_ORDER } from './model-map.ts';
export type { PropertySource } from './property-types.ts';
export { propertySource } from './property-source.ts';
