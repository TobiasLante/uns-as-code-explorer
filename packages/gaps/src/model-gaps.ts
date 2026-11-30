import type { Gap, GapInput, ObservedTopic } from './types.ts';
import type { Resolution } from '@uns-explorer/model-match';
import type { Model, Source } from '@uns-explorer/model-git';

const itCategories = (model: Model): string[] => {
  const worlds = model.convention?.json['worlds'];
  if (worlds === null || typeof worlds !== 'object' || Array.isArray(worlds)) return [];
  const it = (worlds as Record<string, unknown>)['it'];
  if (it === null || typeof it !== 'object' || Array.isArray(it)) return [];
  const cats = (it as Record<string, unknown>)['categories'];
  if (cats === null || typeof cats !== 'object' || Array.isArray(cats) === false) return [];
  return (cats as unknown[]).filter((c): c is string => typeof c === 'string');
};

// 0.2.19 (18.11.2026): exported — the desktop app's system exports (compare card) take the IT sources the same way
export const isItSource = (model: Model, src: Source): boolean => {
  const cats = itCategories(model);
  if (cats.length === 0) return false;
  const ref = src.json['profileRef'];
  if (typeof ref !== 'string') return false;
  const prof = model.profiles.find((p) => p.profileId === ref);
  const cat = prof?.json['category'];
  return typeof cat === 'string' && cats.includes(cat);
};

const hostPort = (url: string): string => {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url);
  return m ? m[1]! : url;
};

const instanceOf = (r: Resolution): string | undefined =>
  'instance' in r && r.instance !== undefined ? r.instance.id : undefined;

export function modelGaps(input: GapInput): Gap[] {
  const g = modelGapSteps(input);
  for (let r = g.next(); ; r = g.next()) if (r.done === true) return r.value;
}
/** 0.3.0 (QA journey on rc2: a 1.3 s stall right after the work record — the gaps are made for the tools then): the same gaps, with the
 *  event loop let through between the passes over the topics (each a filter or a map over every topic) */
export async function modelGapsAsync(input: GapInput): Promise<Gap[]> {
  const g = modelGapSteps(input);
  for (let r = g.next(); ; r = g.next()) { if (r.done === true) return r.value; await new Promise<void>((ok) => setImmediate(ok)); }
}
function* modelGapSteps(input: GapInput): Generator<void, Gap[]> {
  const { model, site, topics, connectedUrl } = input;
  const s = model.sites.find((x) => x.name === site);
  if (!s) return [];
  const gaps: Gap[] = [];

  // UX-G1 (0.2.13): a topic of the previous subject form (model git history) is read with that form — it is history, not the source now
  const now = topics.filter((t) => t.resolution.previous === undefined);
  yield;
  const before = topics.filter((t) => t.resolution.previous !== undefined);
  yield;
  const prev = before[0]?.resolution.previous;
  const sourceOf = (t: ObservedTopic) => (t.resolution.kind === 'record' ? t.resolution.source.sourceId : undefined);
  // the newest message seen in the previous form, per source or machine — when it really stopped (the model changed the form earlier)
  const lastBefore = new Map<string, number>();
  for (const t of before) { const k = sourceOf(t) ?? instanceOf(t.resolution); if (k !== undefined && t.at !== undefined && t.at > (lastBefore.get(k) ?? 0)) lastBefore.set(k, t.at); }
  const stamp = (ms: number | undefined) => (ms === undefined ? '' : `, last ${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  const onlyBefore = (id: string, nowSet: Set<string>, beforeSet: Set<string>) => (!nowSet.has(id) && beforeSet.has(id) ? `${id} — only in the previous subject form${stamp(lastBefore.get(id))}` : id);

  const sending = new Set(now.map(sourceOf).filter((x): x is string => x !== undefined));
  yield;
  const sentBefore = new Set(before.map(sourceOf).filter((x): x is string => x !== undefined));
  const itSources = s.sources.filter((x) => isItSource(model, x));
  // UX-G2: silent = the broker holds nothing of it — asked after the scan (checked), or the whole broker was read; a source neither seen
  // nor asked in a partly read broker is only "not seen"
  const checked = input.checked ?? {};
  const notSeen = itSources.map((x) => x.sourceId).filter((id) => !sending.has(id) && !((checked[id] ?? 0) > 0));
  const silentSources = notSeen.filter((id) => !input.partial || checked[id] === 0);
  const unseen = notSeen.filter((id) => input.partial && checked[id] === undefined);
  if (silentSources.length > 0)
    gaps.push({ kind: 'silent-sources', severity: 'break', title: `${silentSources.length} of ${itSources.length} IT sources send nothing`,
      evidence: [`git sites/${site}/sources (${itSources.length} IT)`, `broker: ${itSources.length - notSeen.length} sending`, ...(Object.keys(checked).length > 0 ? ['broker: asked per source after the scan'] : [])],
      items: silentSources.map((id) => onlyBefore(id, sending, sentBefore)) });
  if (unseen.length > 0)
    gaps.push({ kind: 'unseen-sources', severity: 'note', title: `${unseen.length} IT sources not seen in the part of the broker read`, evidence: [`git sites/${site}/sources`, 'broker: a stream read in part (its kinds from a sample), the source not asked for'], items: unseen });

  const machines = s.instances.filter((i) => typeof i['class'] === 'string' && model.profiles.find((p) => p.profileId === i['class'])?.json['category'] === 'machine');
  yield;
  const heard = new Set(now.map((t) => instanceOf(t.resolution)).filter((x): x is string => x !== undefined));
  yield;
  const heardBefore = new Set(before.map((t) => instanceOf(t.resolution)).filter((x): x is string => x !== undefined));
  // UX 0.2.19: only a machine the model gives an OT source (a source of the site whose instanceRef is the machine) can be silent; a
  // machine without one cannot send — it is a note of its own (and not listed when a topic resolves to it anyway)
  const otSources = s.sources.filter((x) => !isItSource(model, x));
  const hasSource = (id: string) => otSources.some((x) => x.json['instanceRef'] === id);
  const withSource = machines.map((i) => i.id).filter(hasSource);
  const silentMachines = withSource.filter((id) => !heard.has(id));
  if (silentMachines.length > 0)
    gaps.push({ kind: 'silent-machines', severity: 'break', title: `${silentMachines.length} of ${withSource.length} machines with a source send nothing`, evidence: [`git sites/${site}/instances + sources (${withSource.length} machines with a source)`, `broker: ${withSource.length - silentMachines.length} sending`], items: silentMachines.map((id) => onlyBefore(id, heard, heardBefore)) });
  const withoutSource = machines.map((i) => i.id).filter((id) => !hasSource(id) && !heard.has(id)).sort();
  if (withoutSource.length > 0)
    gaps.push({ kind: 'machines-without-source', severity: 'note', title: `${withoutSource.length} machines have no source in the model — nothing can send them`, evidence: [`git sites/${site}/sources`], items: withoutSource });

  yield;
  const unknown = now.filter((t) => t.resolution.kind === 'unknown' && !/^unsac[./]/.test(t.topic)).map((t) => `${t.topic} — ${(t.resolution as { reason: string }).reason}`).sort();
  if (unknown.length > 0)
    gaps.push({ kind: 'unknown-topics', severity: 'mismatch', title: `${unknown.length} topics the model does not know`, evidence: ['broker topics', `git ${model.tag.name}`], items: unknown });

  if (prev !== undefined) {
    const per = new Map<string, number>();
    for (const t of before) { const k = sourceOf(t) ?? instanceOf(t.resolution) ?? t.topic.split(/[./]/).slice(0, 3).join('.'); per.set(k, (per.get(k) ?? 0) + 1); }
    const newest = Math.max(0, ...lastBefore.values());
    gaps.push({ kind: 'previous-form', severity: 'note', title: `${before.length.toLocaleString('en')} topics in the previous subject form (the model changed it on ${prev.until.slice(0, 10)} in ${prev.changedIn.slice(0, 7)}${newest > 0 ? `; the broker${stamp(newest).replace(',', '')}` : ''})`,
      evidence: [`git ${model.previousConvention?.path ?? 'convention'} before ${prev.changedIn.slice(0, 7)} (version ${prev.version})`, 'broker topics'],
      items: [...per].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k}: ${n.toLocaleString('en')} topics${stamp(lastBefore.get(k))}`) });
  }

  yield;
  const notJson = topics.filter((t) => t.lastValue === undefined).map((t) => t.topic).sort();
  if (notJson.length > 0)
    gaps.push({ kind: 'not-json', severity: 'note', title: `${notJson.length} topics whose last payload is not JSON`, evidence: ['broker topics'], items: notJson });

  if (connectedUrl !== undefined) {
    const prefix = `sites/${site}/connections/`;
    const conns = s.files.filter((f) => f.path.startsWith(prefix) && (typeof f.json['server'] === 'string' || typeof f.json['broker'] === 'string'));
    const addrs = conns.map((f) => (typeof f.json['server'] === 'string' ? f.json['server'] : f.json['broker'])) as string[];
    if (conns.length > 0 && !addrs.some((a) => hostPort(a) === hostPort(connectedUrl)))
      gaps.push({ kind: 'connection', severity: 'mismatch', title: `the model's connections are not the broker connected to (${hostPort(connectedUrl)})`, evidence: [`git sites/${site}/connections`, 'this connection'], items: conns.map((f) => `${typeof f.json['connectionId'] === 'string' ? f.json['connectionId'] : f.path}: ${typeof f.json['server'] === 'string' ? f.json['server'] : f.json['broker']}`) });
  }

  if (model.tag.subject.includes('undefined'))
    gaps.push({ kind: 'release-title', severity: 'note', title: `release ${model.tag.name} has no title`, evidence: [`git tag ${model.tag.name} (${model.tag.commit.slice(0, 7)})`], items: [model.tag.subject] });

  yield;
  const versions = new Set(topics.flatMap((t) => (t.resolution.kind === 'decision' && t.lastValue && typeof t.lastValue === 'object' && !Array.isArray(t.lastValue) && typeof t.lastValue['releaseVersion'] === 'string' ? [t.lastValue['releaseVersion']] : [])));
  const vs = [...versions].sort();
  if (vs.length > 0 && vs.some((v) => v.startsWith('unsac/')) && vs.some((v) => !v.startsWith('unsac/')))
    gaps.push({ kind: 'release-format', severity: 'note', title: 'rule results name their release in two formats', evidence: ['broker DeviationResult.releaseVersion'], items: vs });

  if (model.problems.length > 0)
    gaps.push({ kind: 'model-problems', severity: 'note', title: `${model.problems.length} model files the Explorer could not use`, evidence: [`git ${model.tag.name}`], items: model.problems.map((p) => `${p.path}: ${p.message}`) });

  return gaps;
}
