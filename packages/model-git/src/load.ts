import type { ModelRepo, ReleaseTag } from './types.ts';
import { compatOf, versionsOf } from './compat.ts';
import type { CompactModel, Constraint, Instance, JsonObject, Model, ModelFile, ModelProblem, Profile, Property, Site, Source } from './model-types.ts';

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

export async function loadModel(repo: ModelRepo, tag: ReleaseTag): Promise<Model> {
  const problems: ModelProblem[] = [];
  const file = async (path: string): Promise<ModelFile | undefined> => {
    const text = await repo.read(tag.name, path);
    if (text === undefined) { problems.push({ path, message: 'missing' }); return undefined; }
    let json: unknown;
    try { json = JSON.parse(text); } catch (e) { problems.push({ path, message: `not JSON: ${(e as Error).message}` }); return undefined; }
    if (!isObj(json)) { problems.push({ path, message: 'not a JSON object' }); return undefined; }
    return { path, json };
  };
  const files = async (dir: string): Promise<ModelFile[]> => {
    const paths = (await repo.list(tag.name, dir)).filter((p) => p.endsWith('.json'));
    const results = await Promise.all(paths.map((p) => file(p)));
    return results.filter((f): f is ModelFile => f !== undefined);
  };

  const convention = await file('standard/sync/uns-convention.json');
  // UX-G1 (0.2.13): the subject form before the last change of the convention's patterns — read from the git history by the patterns
  // themselves (next changed them in fe6b072 keeping version 2.0.0); the broker may still hold history in that form
  const previousConvention = convention !== undefined ? await previousForm(repo, tag, convention) : undefined;
  const contract = await file('standard/contract.json');
  // optional: a model without it is read as before; compat then says that it names no version
  const standard = (await repo.read(tag.name, 'standard/standard.json')) === undefined ? undefined : await file('standard/standard.json');

  const profiles: Profile[] = [];
  const models: CompactModel[] = [];
  for (const f of await files('standard/profiles')) {
    const pid = f.json['profileId'];
    const mid = f.json['modelId'];
    if (typeof pid !== 'string') {
      if (typeof mid === 'string') { models.push({ path: f.path, modelId: mid, json: f.json }); continue; }
      problems.push({ path: f.path, message: 'no profileId' }); continue;
    }
    const props = (Array.isArray(f.json['properties']) ? f.json['properties'] : []).filter((p): p is Property => isObj(p) && typeof p['name'] === 'string');
    const cons = (Array.isArray(f.json['constraints']) ? f.json['constraints'] : []).filter((c): c is Constraint => isObj(c) && typeof c['name'] === 'string');
    profiles.push({ path: f.path, profileId: pid, json: f.json, properties: props, constraints: cons });
  }

  const payloads = await files('standard/payloads');

  const siteNames = [...new Set((await repo.list(tag.name, 'sites')).map((p) => p.split('/')[1]!))].sort();
  const sites: Site[] = [];
  for (const name of siteNames) {
    const fs = await files('sites/' + name);
    const instances: Instance[] = [];
    const sources: Source[] = [];
    for (const f of fs) {
      if (f.path.startsWith(`sites/${name}/instances/`) && Array.isArray(f.json['instances'])) {
        for (const e of f.json['instances']) {
          if (isObj(e) && typeof e['id'] === 'string') {
            const partOf = e['partOf'];
            instances.push({ ...e, id: e['id'], partOf: typeof partOf === 'string' ? partOf : null, file: f.path });
          }
        }
      }
      if (f.path.startsWith(`sites/${name}/sources/`)) {
        const sid = f.json['sourceId'];
        if (typeof sid === 'string') sources.push({ path: f.path, sourceId: sid, json: f.json });
        else problems.push({ path: f.path, message: 'no sourceId' });
      }
    }
    sites.push({ name, instances, sources, files: fs });
  }

  problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const compat = compatOf(versionsOf(standard?.json, convention?.json));
  return { tag, convention, ...(previousConvention ? { previousConvention } : {}), contract, ...(standard ? { standard } : {}), compat, profiles, models, sites, payloads, problems };
}

// the subject and topic patterns of a convention file, as one comparable text
function patternsOf(json: unknown): string {
  const worlds = (json as { worlds?: Record<string, { sink?: { subjectPatterns?: unknown; topicPatterns?: unknown } }> }).worlds ?? {};
  return JSON.stringify(Object.keys(worlds).sort().map((w) => [w, worlds[w]?.sink?.subjectPatterns ?? null, worlds[w]?.sink?.topicPatterns ?? null]));
}

async function previousForm(repo: ModelRepo, tag: ReleaseTag, convention: ModelFile): Promise<Model['previousConvention']> {
  if (repo.history === undefined) return undefined;
  let h: { commit: string; date: string; text: string }[];
  try { h = await repo.history(tag.name, convention.path, 60); } catch { return undefined; }
  const now = patternsOf(convention.json);
  for (let i = 0; i < h.length; i++) {
    let json: JsonObject;
    try { json = JSON.parse(h[i]!.text) as JsonObject; } catch { continue; }
    if (patternsOf(json) === now) continue;
    // h[i] is the newest state with other patterns; the change came with the commit just newer than it
    const change = h[i - 1];
    if (change === undefined) return undefined;
    return { path: convention.path, json, version: typeof json['version'] === 'string' ? json['version'] : '', changedIn: change.commit, until: change.date };
  }
  return undefined;
}
