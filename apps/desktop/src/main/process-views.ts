// 0.3.0 Process context and Use Cases: the recipes and the work record specifications of a site, shaped for the page.
// Pure: reads only the model object (every JSON file below sites/<site>/ is in site.files), so the tests feed it hand-made files.
// Nothing is made up here: every text comes from a file of the model; where a file says nothing, the field stays absent.
import { DOMAIN_ORDER } from '@uns-explorer/ontology';
import type { Domain } from '@uns-explorer/ontology';
import type { Json, JsonObject, Model, ModelFile } from '@uns-explorer/model-git';

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const pair = (v: unknown): [number, number] | undefined =>
  (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : undefined);

/** binding: drawing, customer spec or norm say so; estimate: the process estimated it and may correct it; gap: no evidence named */
export type ToleranceWeight = 'binding' | 'estimate' | 'gap';
const BINDING = new Set(['drawing', 'customer_spec', 'norm']);
export const weightOf = (source: string): ToleranceWeight => (BINDING.has(source) ? 'binding' : source === 'process_estimate' ? 'estimate' : 'gap');

// UN/ECE Recommendation 20 codes the recipes use; a code not listed here is shown as it is
const UNITS: Readonly<Record<string, string>> = { CEL: '°C', BAR: 'bar', C16: 'mm/s', CMQ: 'cm³', GRM: 'g', KWT: 'kW', L2: 'l/min', MIN: 'min', MMT: 'mm', P1: '%', SEC: 's' };
export const unitText = (code: string | undefined): string | undefined => (code === undefined || code === '' ? undefined : Object.hasOwn(UNITS, code) ? UNITS[code] : code);

export interface RecipeBand {
  /** the key in values, e.g. recipe:mould_temp_band */
  key: string;
  /** the key in words, e.g. "Mould temp" */
  name: string;
  unit?: string;
  /** the set point of the parameter that reads this band */
  setpoint?: string;
  band?: [number, number];
  warn?: [number, number];
  action?: [number, number];
  /** a value that is neither a band nor control limits, as JSON text */
  other?: string;
  /** as the recipe names it; "unknown" when it names none */
  toleranceSource: string;
  weight: ToleranceWeight;
}

export interface RecipeView {
  file: string;
  recipeId: string;
  version?: string;
  owner?: string;
  displayName?: string;
  description?: string;
  article?: string;
  machine?: string;
  setup?: string;
  equipmentClass?: string;
  /** the class's display name when the equipment class is a profile of the model */
  equipmentClassName?: string;
  equipmentClassNote?: string;
  parked: boolean;
  parkedReason?: string;
  parkedAt?: string;
  parkedBy?: string;
  bands: RecipeBand[];
  counts: Record<ToleranceWeight, number>;
}

const words = (stem: string): string => {
  const t = stem.replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function bandsOf(json: JsonObject): RecipeBand[] {
  const values = isObj(json['values']) ? json['values'] : {};
  const sources = isObj(json['toleranceSource']) ? json['toleranceSource'] : {};
  const params = (Array.isArray(json['parameters']) ? json['parameters'] : []).filter(isObj);
  const paramOf = (key: string): JsonObject | undefined => params.find((p) => p['valueFrom'] === key);
  const srcOf = (key: string): string => str(Object.hasOwn(sources, key) ? sources[key] : undefined) ?? 'unknown';
  const out: RecipeBand[] = [];
  const byStem = new Map<string, RecipeBand>();
  const limits: [string, JsonObject][] = [];
  for (const key of Object.keys(values)) {
    const v: Json = values[key]!;
    const stem = key.replace(/^recipe:/, '');
    if (stem.endsWith('_control_limits') && isObj(v)) { limits.push([key, v]); continue; }
    const p = paramOf(key);
    const unit = unitText(str(p?.['unit']));
    const sp = p?.['soll'];
    const b: RecipeBand = { key, name: words(stem.replace(/_band$/, '')), ...(unit ? { unit } : {}),
      ...(typeof sp === 'number' || (typeof sp === 'string' && sp !== '') ? { setpoint: String(sp) } : {}),
      toleranceSource: srcOf(key), weight: weightOf(srcOf(key)) };
    const band = pair(v);
    if (band) b.band = band; else b.other = JSON.stringify(v);
    out.push(b);
    byStem.set(stem.replace(/_band$/, ''), b);
  }
  // control limits belong to the band of the same quantity: hotrunner_control_limits to hotrunner_temp_band, mould_temp_… to mould_temp_band
  for (const [key, v] of limits) {
    const stem = key.replace(/^recipe:/, '').replace(/_control_limits$/, '');
    const host = byStem.get(stem) ?? byStem.get(`${stem}_temp`);
    const warn = pair(v['warn']), action = pair(v['action']);
    if (host) { if (warn) host.warn = warn; if (action) host.action = action; continue; }
    const s = srcOf(key);
    out.push({ key, name: `${words(stem)} (control limits)`, ...(warn ? { warn } : {}), ...(action ? { action } : {}), toleranceSource: s, weight: weightOf(s) });
  }
  return out;
}

/** the recipes of a site (files below sites/<site>/recipes/ with a recipeId), sorted by article, then machine, then file */
export function recipeViews(model: Pick<Model, 'profiles' | 'sites'>, site: string): RecipeView[] {
  const s = model.sites.find((x) => x.name === site);
  if (!s) return [];
  const prefix = `sites/${site}/recipes/`;
  const out: RecipeView[] = [];
  for (const f of s.files) {
    if (!f.path.startsWith(prefix)) continue;
    const j = f.json;
    const recipeId = str(j['recipeId']);
    if (recipeId === undefined) continue;
    const match = isObj(j['match']) ? j['match'] : {};
    const cls = str(match['equipmentClass']);
    const prof = cls !== undefined ? model.profiles.find((p) => p.profileId === cls) : undefined;
    const bands = bandsOf(j);
    const counts: Record<ToleranceWeight, number> = { binding: 0, estimate: 0, gap: 0 };
    for (const b of bands) counts[b.weight]++;
    const opt = (k: string, v: string | undefined) => (v !== undefined ? { [k]: v } : {});
    out.push({
      file: f.path, recipeId,
      ...opt('version', str(j['version'])), ...opt('owner', str(j['owner'])), ...opt('displayName', str(j['displayName'])), ...opt('description', str(j['description'])),
      ...opt('article', str(match['article'])), ...opt('machine', str(match['machine'])), ...opt('setup', str(match['setup'])), ...opt('equipmentClass', cls),
      ...opt('equipmentClassName', str(prof?.json['displayName'])), ...opt('equipmentClassNote', str(j['equipmentClassNote'])),
      parked: j['parked'] === true,
      ...opt('parkedReason', str(j['parkedReason'])), ...opt('parkedAt', str(j['parkedAt'])), ...opt('parkedBy', str(j['parkedBy'])),
      bands, counts,
    });
  }
  const k = (r: RecipeView) => `${r.article ?? ''}\u0000${r.machine ?? ''}\u0000${r.file}`;
  return out.sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));
}

export interface WorkRecordObject {
  type: string;
  /** the ISA-95 information object type, "Other: <value>" for Other */
  isa95?: string;
  /** the anchor itself, straight from the anchor, or the classes it is reached through */
  via: string[];
  isAnchor: boolean;
  /** the object names the anchor (or the object before it) by value, not by an edge */
  valueRefs: boolean;
  /** the class of the model with this name, when there is one */
  profileId?: string;
  profileName?: string;
  domain: Domain;
  /** the sources of the site that fill that class */
  sources: string[];
}

export interface WorkRecordView {
  file: string;
  id: string;
  version?: string;
  /** the description up to its first colon (the name), and the rest */
  title: string;
  summary?: string;
  description?: string;
  anchor?: string;
  anchorProfileName?: string;
  anchorDomain: Domain;
  anchorSources: string[];
  /** how the anchor sits in ISA-95: a field of the norm, or an extension */
  anchorIsa95?: string;
  activity?: string;
  isa95?: string;
  objects: WorkRecordObject[];
  views: string[];
  gaps: { between: string[]; reason?: string; waitsFor?: string }[];
  /** the consumers' questions that build their context from this record (a useCases entry naming it) */
  usedBy: { consumer: string; question: string; file: string }[];
}

function classIndex(model: Pick<Model, 'profiles'>) {
  return (type: string) => model.profiles.find((p) => p.profileId === `SMProfile-${type}` || p.json['kgNodeLabel'] === type);
}
const domainOfPath = (path: string): Domain => {
  const folder = path.split('/')[2] ?? '';
  return (DOMAIN_ORDER as readonly string[]).includes(folder) ? (folder as Domain) : 'other';
};

/** the work record specifications of a site (files below sites/<site>/work-records/ with a workRecordSpecificationID), by id */
/** the title of a work record specification: its description up to the first ": " (a time like 06:00 stays whole), else all of it,
 *  else its id — one rule for the question picker (question-paths.ts) and the Use Cases list (QA audit v0.3.0-rc1) */
export function workRecordTitle(description: string | undefined, id: string): string {
  const colon = description?.indexOf(': ') ?? -1;
  const t = (description !== undefined && colon > 0 ? description.slice(0, colon) : (description ?? '')).trim();
  return t !== '' ? t : id;
}

export function workRecordViews(model: Pick<Model, 'profiles' | 'sites'>, site: string): WorkRecordView[] {
  const s = model.sites.find((x) => x.name === site);
  if (!s) return [];
  const prefix = `sites/${site}/work-records/`;
  const classOf = classIndex(model);
  const sourcesOf = (profileId: string | undefined) => (profileId === undefined ? [] : s.sources.filter((x) => x.json['profileRef'] === profileId).map((x) => x.sourceId).sort());
  const uses = usesOf(s.files);
  const out: WorkRecordView[] = [];
  for (const f of s.files) {
    if (!f.path.startsWith(prefix)) continue;
    const j = f.json;
    const id = str(j['workRecordSpecificationID']);
    if (id === undefined) continue;
    const description = str(j['description']);
    const colon = description?.indexOf(': ') ?? -1;
    const title = workRecordTitle(description, id);
    // the part after the colon starts a sentence of its own on the page
    const tail = description !== undefined && colon > 0 ? description.slice(colon + 2) : undefined;
    const rest = tail !== undefined && tail !== '' ? tail.charAt(0).toUpperCase() + tail.slice(1) : undefined;
    const anchor = str(j['anchor']);
    const ap = anchor !== undefined ? classOf(anchor) : undefined;
    const ia = isObj(j['isa95Anchor']) ? j['isa95Anchor'] : {};
    const anchorIsa95 = str(ia['field']) !== undefined ? `ISA-95 field ${str(ia['field'])}` : ia['extension'] === true ? 'an extension (no ISA-95 object)' : undefined;
    const objects: WorkRecordObject[] = (Array.isArray(j['informationObjectTypes']) ? j['informationObjectTypes'] : []).filter(isObj).flatMap((o) => {
      const type = str(o['type']);
      if (type === undefined) return [];
      const io = str(o['isa95InformationObjectType']);
      const other = str(o['isa95OtherValue']);
      const p = classOf(type);
      const via = (Array.isArray(o['via']) ? o['via'] : []).filter((x): x is string => typeof x === 'string');
      return [{ type, ...(io !== undefined ? { isa95: io === 'Other' && other !== undefined ? `Other: ${other}` : io } : {}), via, isAnchor: type === anchor,
        valueRefs: o['valueRefs'] === true, ...(p ? { profileId: p.profileId } : {}), ...(str(p?.json['displayName']) !== undefined ? { profileName: str(p?.json['displayName'])! } : {}),
        domain: p ? domainOfPath(p.path) : 'other', sources: sourcesOf(p?.profileId) }];
    });
    const gaps = (Array.isArray(j['gaps']) ? j['gaps'] : []).filter(isObj).map((g) => ({
      between: (Array.isArray(g['between']) ? g['between'] : []).filter((x): x is string => typeof x === 'string'),
      ...(str(g['reason']) !== undefined ? { reason: str(g['reason'])! } : {}), ...(str(g['waitsFor']) !== undefined ? { waitsFor: str(g['waitsFor'])! } : {}) }));
    const opt = (k: string, v: string | undefined) => (v !== undefined ? { [k]: v } : {});
    out.push({
      file: f.path, id, ...opt('version', str(j['version'])), title, ...opt('summary', rest), ...opt('description', description),
      ...opt('anchor', anchor), ...opt('anchorProfileName', str(ap?.json['displayName'])), anchorDomain: ap ? domainOfPath(ap.path) : 'other', anchorSources: sourcesOf(ap?.profileId),
      ...opt('anchorIsa95', anchorIsa95), ...opt('activity', str(j['isa95Activity'])), ...opt('isa95', str(j['isa95'])),
      objects, views: isObj(j['views']) ? Object.keys(j['views']) : [], gaps, usedBy: uses.get(id) ?? [],
    });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// every file of the site with a useCases object: question → the work record specification it uses
function usesOf(files: ModelFile[]): Map<string, { consumer: string; question: string; file: string }[]> {
  const m = new Map<string, { consumer: string; question: string; file: string }[]>();
  for (const f of files) {
    const uc = f.json['useCases'];
    if (!isObj(uc)) continue;
    const consumer = str(f.json['consumerMapRef']) ?? str(f.json['mapId']) ?? f.path;
    for (const q of Object.keys(uc)) {
      const e = uc[q];
      const ref = isObj(e) ? str(e['workRecordSpecificationRef']) : undefined;
      if (ref === undefined) continue;
      const list = m.get(ref) ?? [];
      list.push({ consumer, question: q, file: f.path });
      m.set(ref, list);
    }
  }
  return m;
}
