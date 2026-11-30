// @uns-explorer/gaps — E4: compare model and broker and list each gap with its evidence. No I/O.
export type { Gap, GapKind, GapInput, ObservedTopic, RecordGapInput } from './types.ts';
export { modelGaps, modelGapsAsync, isItSource } from './model-gaps.ts';
export { recordGaps, recordGapsAsync } from './record-gaps.ts';
