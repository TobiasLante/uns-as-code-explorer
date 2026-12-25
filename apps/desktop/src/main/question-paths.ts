// Reads the site's ISA-95 work record specifications and turns each into a "question": the classes it collects, in the order the
// specification lists them (anchor first, then each information object type and how it is reached). Nothing is derived beyond what
// the specification states, so the view shows the model's own definition and cannot drift from it.
import type { Model } from '@uns-explorer/model-git';
import { workRecordTitle } from './process-views.ts';

/** one step of a question: the information object type to collect, how it is reached from the previous step, and whether by value or by reference */
export interface QuestionStep { type: string; io?: string; via: string[]; byValue: boolean }
/** a work record specification as a question: its identity, the anchor it starts from, the steps that walk through the information object types, and the views and gaps it declares */
export interface Question { id: string; title: string; description: string; anchor: string; steps: QuestionStep[]; views: string[]; gaps: number }
type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** the work record specifications of a site as questions, sorted by id; a file that is no specification is left out */
export function questionPaths(model: Model, site: string): Question[] {
  const s = model.sites.find((x) => x.name === site);
  const out: Question[] = [];
  for (const f of s?.files ?? []) {
    if (!f.path.startsWith(`sites/${site}/work-records/`) || !f.path.endsWith(".json")) continue;
    const j = f.json as unknown;
    if (!isObj(j) || typeof j['workRecordSpecificationID'] !== 'string' || typeof j['anchor'] !== 'string') continue;
    const description = typeof j['description'] === 'string' ? j['description'] : '';
    // the specification has no title field; by convention its description starts with a short title followed by a colon
    const steps = (Array.isArray(j['informationObjectTypes']) ? j['informationObjectTypes'] : []).filter(isObj).filter((e) => typeof e['type'] === 'string')
      // a step is marked byValue when the specification says valueRefs is true
      .map((e): QuestionStep => ({ type: e['type'] as string, ...(typeof e['isa95InformationObjectType'] === 'string' ? { io: e['isa95InformationObjectType'] } : {}), via: strs(e['via']), byValue: e['valueRefs'] === true }));
    out.push({ id: j['workRecordSpecificationID'], title: workRecordTitle(description, j['workRecordSpecificationID']), description, anchor: j['anchor'],
      steps, views: isObj(j['views']) ? Object.keys(j['views']) : [], gaps: Array.isArray(j['gaps']) ? j['gaps'].length : 0 });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, 'en'));
}
