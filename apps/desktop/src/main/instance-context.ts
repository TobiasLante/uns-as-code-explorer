// 0.3.0 the instance view, from the model files: what the model says about one instance beyond its live values —
// its machine limits (the settings file of the instance over the class defaults of its profile), the recipes that can bind to it,
// and the work record specifications that touch it. Pure: it reads the loaded model only, never the broker or the git.
import type { Model, Profile, JsonObject, Json } from '@uns-explorer/model-git';

/** One machine limit for the instance view: the setting, its band, and whether it comes from the instance's own settings or the class default. */
/** One machine limit for the instance view: the setting, its band, and whether it comes from the instance's own settings or the class default. */
export interface LimitRow {
  /** the setting, e.g. capability:peak_pressure */
  ref: string;
  /** the property the limit guards */
  attr?: string;
  unit?: string;
  /** a plain band [lo, hi] … */
  band?: number[];
  /** … or a warn and an action band */
  warn?: number[];
  action?: number[];
  /** own: the instance's settings file sets it; class: the default of its class (the profile's constraint) */
  from: 'own' | 'class';
  /** what a breach raises (the constraint's severity) */
  severity?: string;
  /** where an own band comes from (the settings file's toleranceSource); a class default has none here */
  toleranceSource?: string;
}
/** One recipe that can bind to this instance, with its scope (machine or class) and parked state. */
/** One recipe that can bind to this instance, with its scope (machine or class) and parked state. */
export interface RecipeRow {
  recipeId: string; name?: string; article?: string; setup?: string; version?: string; file: string;
  /** machine: the recipe names this machine; class: it binds to every machine of the class */
  scope: 'machine' | 'class';
  parked: boolean; parkedReason?: string;
}
/** One work record specification that touches this instance, with how it reaches it (anchor, chain, or names). */
/** One work record specification that touches this instance, with how it reaches it (anchor, chain, or names). */
export interface WorkRecordRow {
  id: string; version?: string; description?: string; file: string;
  /** anchor: the record starts at a machine like this; chain: it collects a type with an equipment edge to it; names: the site's names */
  how: 'anchor' | 'chain' | 'names';
  /** for chain: the contract triples that reach the machine, e.g. "SegmentResponse ACTUAL_EQUIPMENT" */
  via?: string[];
}
/** Everything the model says about one instance beyond its live values: its class, settings, limits, recipes, and work records. */
/** Everything the model says about one instance beyond its live values: its class, settings, limits, recipes, and work records. */
export interface InstanceContext {
  id: string;
  classId?: string; className?: string;
  settings?: { file: string; version?: string; owner?: string; name?: string };
  limits: LimitRow[];
  recipes: RecipeRow[];
  /** recipes of the site that cannot bind here (another machine or another class) */
  otherRecipes: number;
  workRecords: WorkRecordRow[];
}

const isObj = (v: Json | undefined): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: Json | undefined): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const nums = (v: Json | undefined): number[] | undefined => (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number') ? v as number[] : undefined);

/** the profile and its parents (parentType names a contract node label; the contract says which profile is behind it) */
function chainOf(model: Model, start: Profile | undefined): Profile[] {
  const nodes = isObj(model.contract?.json['nodes']) ? model.contract!.json['nodes'] as JsonObject : {};
  const out: Profile[] = [];
  for (let p = start; p && !out.includes(p);) {
    out.push(p);
    const parent = str(p.json['parentType']);
    const node = parent !== undefined && Object.hasOwn(nodes, parent) ? nodes[parent] : undefined;
    const pid = isObj(node) ? str(node['profile']) : undefined;
    p = model.profiles.find((x) => x.profileId === pid);
  }
  return out;
}

/**
 * Collects the limits, recipes and work records for one instance from the loaded model. The site name is needed because
 * instances, recipes and work records live under one site's folder. Returns undefined when the site or the instance is not
 * in the model, so the view can leave the cards out.
 */
export function instanceContext(model: Model, siteName: string, id: string): InstanceContext | undefined {
  const site = model.sites.find((s) => s.name === siteName);
  const inst = site?.instances.find((i) => i.id === id);
  if (!site || !inst) return undefined;
  const classId = str(inst['class']);
  const profile = model.profiles.find((p) => p.profileId === classId);
  const chain = chainOf(model, profile);
  const names = new Set([id, ...(str(inst['code']) ? [str(inst['code'])!] : [])]);
  const under = (dir: string) => site.files.filter((f) => f.path.startsWith(`sites/${siteName}/${dir}/`));

  // the instance's settings file (owner Maintenance) holds the machine's own limit values; they override the class defaults,
  // and every class setting is still listed (marked 'own' or 'class')
  const sf = under('settings').find((f) => names.has(str(f.json['instanceRef']) ?? ''));
  const own = sf && isObj(sf.json['values']) ? sf.json['values'] as JsonObject : {};
  const tol = sf && isObj(sf.json['toleranceSource']) ? sf.json['toleranceSource'] as JsonObject : {};
  const constraints = chain.flatMap((p) => p.constraints);
  const props = chain.flatMap((p) => p.properties);
  const refs: string[] = [];
  for (const p of chain) for (const s of Array.isArray(p.json['settings']) ? p.json['settings'] : []) { const r = isObj(s) ? str(s['ref']) : undefined; if (r && !refs.includes(r)) refs.push(r); }
  for (const r of Object.keys(own)) if (!refs.includes(r)) refs.push(r);
  const limits = refs.map((ref): LimitRow => {
    const c = constraints.find((x) => isObj(x['require']) && (x['require'] as JsonObject)['valueFrom'] === ref);
    const req = c && isObj(c['require']) ? c['require'] as JsonObject : undefined;
    const attr = str(req?.['attr']);
    const unit = str(props.find((p) => p.name === attr)?.['unit']);
    const mine = Object.hasOwn(own, ref) ? own[ref] : undefined;
    const value = mine !== undefined ? mine : req?.['default'];
    const band = nums(value);
    const wa = isObj(value) ? { ...(nums(value['warn']) ? { warn: nums(value['warn'])! } : {}), ...(nums(value['action']) ? { action: nums(value['action'])! } : {}) } : {};
    return { ref, ...(attr ? { attr } : {}), ...(unit ? { unit } : {}), ...(band ? { band } : {}), ...wa, from: mine !== undefined ? 'own' : 'class',
      ...(str(c?.['severity']) ? { severity: str(c!['severity'])! } : {}), ...(mine !== undefined && str(tol[ref]) ? { toleranceSource: str(tol[ref])! } : {}) };
  });

  // recipes: match.equipmentClass is either the profile (every machine of the class) or the instance's equipment class (SGM-1300);
  // match.machine (or match.equipment, the older key) narrows it to one machine
  const classes = new Set([classId, str(inst['equipmentClass']), str(sf?.json['equipment_class_ref'])].filter((x): x is string => x !== undefined));
  const recipes: RecipeRow[] = [];
  let otherRecipes = 0;
  for (const f of under('recipes')) {
    const rid = str(f.json['recipeId']);
    if (!rid) continue;
    const m = isObj(f.json['match']) ? f.json['match'] as JsonObject : {};
    const cls = str(m['equipmentClass']), machine = str(m['machine']) ?? str(m['equipment']);
    if ((cls !== undefined && !classes.has(cls)) || (machine !== undefined && !names.has(machine)) || (cls === undefined && machine === undefined)) { otherRecipes++; continue; }
    recipes.push({ recipeId: rid, file: f.path, scope: machine !== undefined ? 'machine' : 'class', parked: f.json['parked'] === true,
      ...(str(f.json['displayName']) ? { name: str(f.json['displayName'])! } : {}), ...(str(m['article']) ? { article: str(m['article'])! } : {}),
      ...(str(m['setup']) ? { setup: str(m['setup'])! } : {}), ...(str(f.json['version']) ? { version: str(f.json['version'])! } : {}),
      ...(str(f.json['parkedReason']) ? { parkedReason: str(f.json['parkedReason'])! } : {}) });
  }
  // this machine's own recipes first, then the parked ones (few, and the reason a band never resolves — they must not hide among
  // the many class recipes), then by article
  recipes.sort((a, b) => Number(a.scope === 'class') - Number(b.scope === 'class') || Number(b.parked) - Number(a.parked) || (a.article ?? '').localeCompare(b.article ?? '') || a.recipeId.localeCompare(b.recipeId));

  // work records: the labels this instance is known by in the contract (its class label and the parents, e.g. Machine)
  const labels = new Set(chain.flatMap((p) => [str(p.json['kgNodeLabel']), str(p.json['parentType'])]).filter((x): x is string => x !== undefined));
  const edges = Array.isArray(model.contract?.json['edges']) ? (model.contract!.json['edges'] as Json[]).filter(isObj) : [];
  const workRecords: WorkRecordRow[] = [];
  for (const f of under('work-records')) {
    const wid = str(f.json['workRecordSpecificationID']);
    if (!wid) continue;
    const base = { id: wid, file: f.path, ...(str(f.json['version']) ? { version: str(f.json['version'])! } : {}), ...(str(f.json['description']) ? { description: str(f.json['description'])! } : {}) };
    const anchor = str(f.json['anchor']);
    if (anchor !== undefined && labels.has(anchor)) { workRecords.push({ ...base, how: 'anchor' }); continue; }
    const types = new Set<string>(anchor ? [anchor] : []);
    for (const t of Array.isArray(f.json['informationObjectTypes']) ? f.json['informationObjectTypes'] : []) {
      if (!isObj(t)) continue;
      if (str(t['type'])) types.add(str(t['type'])!);
      for (const v of Array.isArray(t['via']) ? t['via'] : []) if (str(v)) types.add(str(v)!);
    }
    // the hierarchy scope (IN_SCOPE_OF) names nearly everything, so it is no way to this machine
    const via = [...new Set(edges.filter((e) => e['type'] !== 'IN_SCOPE_OF' && types.has(str(e['from']) ?? '') && Array.isArray(e['to']) && e['to'].some((x) => labels.has(String(x))))
      .map((e) => `${String(e['from'])} ${String(e['type'])}`))];
    if (via.length) { workRecords.push({ ...base, how: 'chain', via }); continue; }
    const views = isObj(f.json['views']) ? f.json['views'] as JsonObject : {};
    if (Object.hasOwn(views, 'names')) workRecords.push({ ...base, how: 'names' });
  }
  const order = { anchor: 0, chain: 1, names: 2 };
  workRecords.sort((a, b) => order[a.how] - order[b.how] || a.id.localeCompare(b.id));

  return { id, ...(classId ? { classId } : {}), ...(profile && str(profile.json['displayName']) ? { className: str(profile.json['displayName'])! } : {}),
    ...(sf ? { settings: { file: sf.path, ...(str(sf.json['version']) ? { version: str(sf.json['version'])! } : {}), ...(str(sf.json['owner']) ? { owner: str(sf.json['owner'])! } : {}), ...(str(sf.json['displayName']) ? { name: str(sf.json['displayName'])! } : {}) } } : {}),
    limits, recipes, otherRecipes, workRecords };
}
