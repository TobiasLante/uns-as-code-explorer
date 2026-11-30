// The contract of loadModel. Written by the orchestrator; load.ts implements it.
// Objects stay close to their JSON: the typed keys are the ones the Explorer relies on, every other key is kept as it is.
import type { ReleaseTag } from './types.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** a JSON file of the model that parsed to an object */
export interface ModelFile { path: string; json: JsonObject }
/** a file the Explorer could not use, and why */
export interface ModelProblem { path: string; message: string }

/** one entry of instances[] in sites/<site>/instances/*.json, plus the file it came from */
export type Instance = JsonObject & { id: string; partOf: string | null; file: string };
export type Property = JsonObject & { name: string };
export type Constraint = JsonObject & { name: string };

export interface Profile {
  path: string;
  profileId: string;
  json: JsonObject;
  /** properties[] entries that have a string name, in file order */
  properties: Property[];
  /** constraints[] entries that have a string name, in file order */
  constraints: Constraint[];
}

export interface Source { path: string; sourceId: string; json: JsonObject }

/** a documented compact model below standard/profiles (no profile): its path, its modelId, the parsed file */
export interface CompactModel { path: string; modelId: string; json: JsonObject }

export interface Site {
  name: string;
  instances: Instance[];
  sources: Source[];
  /** every JSON object file below sites/<name>/ (instances, sources, connections, sync, recipes, settings, mappings, …), by path */
  files: ModelFile[];
}

export interface Model {
  tag: ReleaseTag;
  convention?: ModelFile;
  /** UX-G1 (0.2.13): the convention file as it was before its subject patterns last changed (found by the patterns, not by the version:
   *  next changed them in fe6b072 keeping 2.0.0). changedIn = the commit that changed them, until = its committer time (ISO UTC). */
  previousConvention?: ModelFile & { version: string; changedIn: string; until: string };
  contract?: ModelFile;
  /** 0.2.0 V1: standard/standard.json (its version = the core, grammar = the grammar) */
  standard?: ModelFile;
  /** 0.2.0 V1: the model versions against the ones this Explorer reads; loadModel always sets it */
  compat?: import('./compat.ts').Compat;
  profiles: Profile[];
  /** UX-P21B: files below standard/profiles with no string profileId but a string modelId — a documented compact model that is no
   *  profile (osf-schemas: the equipment model, "the ONE documented exception"); by path. loadModel always sets it. */
  models?: CompactModel[];
  sites: Site[];
  payloads: ModelFile[];
  /** ascending by path */
  problems: ModelProblem[];
}
