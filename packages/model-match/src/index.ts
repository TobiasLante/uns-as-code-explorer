// @uns-explorer/model-match — Topic to model: reverse the subject patterns, drift lists, payload schema validation, rules per attribute. No I/O.
export type { SubjectPattern, PatternMatch } from './types.ts';
export type { Resolution } from './resolve-types.ts';
export type { RuleBand, RuleView } from './rules-types.ts';
export { collectPatterns, matchTopic, matchesOf } from './patterns.ts';
export { resolveTopic } from './resolve.ts';
export { bandOf, rulesFor } from './rules.ts';
