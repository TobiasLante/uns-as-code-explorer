// 0.2.0 V1: the model versions this Explorer reads. A model with a newer major of its core, grammar or UNS convention is not read
// silently: the app shows a banner with these lines and the update link.
import type { JsonObject } from './model-types.ts';

/** the majors this Explorer reads — 0.2.8 UX-C6 (owner 29.10.2026: core600 "wird das neue next"): standard 7.0.0 (core 6.0.0),
 *  grammar 4.12.0, UNS convention 2.0.0 (the sink names its streams per delivery class, read since 0.2.0). The public next of
 *  27.10.2026 (standard 4.2.0, convention 1.2.0) is still read, with the note that it is older. */
export const READS = { core: 7, grammar: 4, convention: 4 } as const;
/** V1 (feat/mcp, owner 17.11.2026 "lass den explorer nachziehen"): the oldest majors still read in full — UNS convention 2.x (core
 *  6.0/6.1), 3.x (core 6.2.0 draft) and 4.0.0 (core 6.3.0: subjects along the element path) are all read; older is said */
export const OLDEST = { core: 7, grammar: 4, convention: 2 } as const;
export type Reads = { core: number; grammar: number; convention: number };
export interface ModelVersions { core?: string; grammar?: string; convention?: string }
export interface Compat { ok: boolean; lines: string[] }

const str = (o: JsonObject | undefined, k: string): string | undefined => (typeof o?.[k] === 'string' ? (o[k] as string) : undefined);

export function versionsOf(standard: JsonObject | undefined, convention: JsonObject | undefined): ModelVersions {
  const v: ModelVersions = {};
  const core = str(standard, 'version'), grammar = str(standard, 'grammar'), conv = str(convention, 'version');
  if (core !== undefined) v.core = core;
  if (grammar !== undefined) v.grammar = grammar;
  if (conv !== undefined) v.convention = conv;
  return v;
}

const NAMES: Record<keyof Reads, string> = { core: 'core', grammar: 'grammar', convention: 'UNS convention' };

export function compatOf(v: ModelVersions, reads: Reads = READS, oldest: Reads = reads === READS ? OLDEST : reads): Compat {
  const lines: string[] = [];
  let ok = true;
  for (const k of ['core', 'grammar', 'convention'] as const) {
    const have = v[k], name = NAMES[k];
    if (have === undefined) { lines.push(`the model names no ${name} version`); continue; }
    const m = /^(\d+)\.\d+\.\d+/.exec(have);
    if (m === null) { lines.push(`the model names ${name} "${have}", not a version`); continue; }
    const major = Number(m[1]);
    if (major > reads[k]) { ok = false; lines.push(`the model uses ${name} ${have}; this Explorer reads ${name} ${reads[k]}.x`); }
    else if (major < oldest[k]) lines.push(`the model uses ${name} ${have}, older than this Explorer reads (${oldest[k]}.x): some parts may not show`);
  }
  return { ok, lines };
}
