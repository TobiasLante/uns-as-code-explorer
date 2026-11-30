// 0.3.0 view C (approved canvas, board C-map): the questions of the site — its ISA-95 work record specifications — and the classes each
// one collects, in order, as the specification states them (anchor, then each information object type with how it is reached). Read
// from the model's own files below sites/<site>/work-records/; nothing is derived beyond what a specification says.
import type { Model } from '@uns-explorer/model-git';
import { workRecordTitle } from './process-views.ts';

export interface QuestionStep { type: string; io?: string; via: string[]; byValue: boolean }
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
    const steps = (Array.isArray(j['informationObjectTypes']) ? j['informationObjectTypes'] : []).filter(isObj).filter((e) => typeof e['type'] === 'string')
      .map((e): QuestionStep => ({ type: e['type'] as string, ...(typeof e['isa95InformationObjectType'] === 'string' ? { io: e['isa95InformationObjectType'] } : {}), via: strs(e['via']), byValue: e['valueRefs'] === true }));
    out.push({ id: j['workRecordSpecificationID'], title: workRecordTitle(description, j['workRecordSpecificationID']), description, anchor: j['anchor'],
      steps, views: isObj(j['views']) ? Object.keys(j['views']) : [], gaps: Array.isArray(j['gaps']) ? j['gaps'].length : 0 });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, 'en'));
}
