// @uns-explorer/quality — Data quality per topic: stale, gaps, latency, type change, schema drift, naming lint. No I/O.
export type { Sample, QualityReport } from './types.ts';
export type { NamingKind, NamingFinding } from './naming-types.ts';
export { assess } from './assess.ts';
export { lintNames } from './naming.ts';
