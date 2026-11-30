import type { Value } from '@uns-explorer/decoder-api';
import type { Instance, Model, Source } from '@uns-explorer/model-git';
import type { Session } from '@uns-explorer/session';
import type { SemanticRow } from './semantic-types.ts';
import { valueText } from './topics.ts';

const itCategories = (model: Model): string[] => {
  const worlds = model.convention?.json['worlds'];
  if (worlds === null || typeof worlds !== 'object' || Array.isArray(worlds)) return [];
  const it = (worlds as Record<string, unknown>)['it'];
  if (it === null || typeof it !== 'object' || Array.isArray(it)) return [];
  const cats = (it as Record<string, unknown>)['categories'];
  if (cats === null || typeof cats !== 'object' || Array.isArray(cats) === false) return [];
  return (cats as unknown[]).filter((c): c is string => typeof c === 'string');
};

const isItSource = (model: Model, src: Source): boolean => {
  const cats = itCategories(model);
  if (cats.length === 0) return false;
  const ref = src.json['profileRef'];
  if (typeof ref !== 'string') return false;
  const prof = model.profiles.find((p) => p.profileId === ref);
  const cat = prof?.json['category'];
  return typeof cat === 'string' && cats.includes(cat);
};

function inner(v: Value): Value {
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v) {
    return (v as { value: Value }).value;
  }
  return v;
}

export function semanticRows(session: Session, expanded: ReadonlySet<string>): SemanticRow[] {
  const cur = session.model();
  if (!cur) return [];
  const site = cur.model.sites.find((x) => x.name === cur.site);
  if (!site) return [];
  const topics = session.topics();
  const rows: SemanticRow[] = [];
  const byId = new Map(site.instances.map((i) => [i.id, i]));
  const children = (id: string | null): Instance[] =>
    site.instances.filter((i) => (id === null ? i.partOf === null || !byId.has(i.partOf) : i.partOf === id));

  const pushInstance = (inst: Instance, depth: number): void => {
    const key = `i:${inst.id}`;
    const cls = typeof inst['class'] === 'string' ? (inst['class'] as string) : undefined;
    const isMachine = cls !== undefined;
    const prof = isMachine ? cur.model.profiles.find((p) => p.profileId === cls) : undefined;
    const kids = children(inst.id);
    const hasChildren = kids.length > 0 || (isMachine && (prof?.properties.length ?? 0) > 0);
    const row: SemanticRow = {
      key,
      kind: isMachine ? 'machine' : 'level',
      label: inst.id,
      depth,
      hasChildren,
      expanded: expanded.has(key),
    };
    if (typeof inst['name'] === 'string') row.sub = inst['name'];
    if (typeof inst['equipmentLevel'] === 'string') row.level = inst['equipmentLevel'];
    if (isMachine) {
      row.profile = cls;
      if (!topics.some((t) => t.resolution?.kind !== undefined && 'instance' in t.resolution && t.resolution.instance?.id === inst.id)) {
        row.noData = true;
      }
    }
    rows.push(row);
    if (!row.expanded) return;
    for (const k of kids) pushInstance(k, depth + 1);
    if (isMachine && prof) {
      for (const p of prof.properties) {
        const pkey = `p:${inst.id}:${p.name}`;
        const prow: SemanticRow = {
          key: pkey,
          kind: 'property',
          label: p.name,
          depth: depth + 1,
          hasChildren: false,
          expanded: false,
          profile: prof.profileId,
          delivery: p['delivery'] === 'telemetry' ? 'T' : 'E',
        };
        if (typeof p['unit'] === 'string') prow.unit = p['unit'];
        const ts = topics.filter(
          (t) => t.resolution?.kind === 'property' && t.resolution.instance.id === inst.id && t.resolution.property.name === p.name,
        );
        if (ts.length === 0) {
          prow.noData = true;
        } else {
          prow.at = Math.max(...ts.map((t) => t.samples.at(-1)!.receivedAt));
          if (ts.length === 1) {
            if (ts[0]!.last?.ok) prow.value = valueText(ts[0]!.last.value);
          } else {
            const nums = ts.flatMap((t) => {
              const v = t.last?.ok ? inner(t.last.value) : undefined;
              return typeof v === 'number' ? [v] : [];
            });
            if (nums.length > 0) {
              const lo = Math.min(...nums);
              const hi = Math.max(...nums);
              prow.value = lo === hi ? String(lo) : `${lo} … ${hi}`;
            } else if (ts[0]!.last?.ok) {
              prow.value = valueText(ts[0]!.last.value);
            }
          }
        }
        rows.push(prow);
      }
    }
  };

  for (const r of children(null)) pushInstance(r, 0);

  const itSources = site.sources.filter((src) => isItSource(cur.model, src));
  if (itSources.length > 0) {
    const itKey = 'it';
    rows.push({ key: itKey, kind: 'it-header', label: 'IT sources', depth: 0, hasChildren: true, expanded: expanded.has(itKey) });
    if (expanded.has(itKey)) {
      const recs = session.records()?.all() ?? [];
      for (const src of itSources) {
        const srow: SemanticRow = {
          key: `s:${src.sourceId}`,
          kind: 'source',
          label: src.sourceId,
          depth: 1,
          hasChildren: false,
          expanded: false,
        };
        if (typeof src.json['profileRef'] === 'string') srow.sub = src.json['profileRef'];
        const mine = recs.filter((x) => x.sourceId === src.sourceId);
        if (mine.length === 0) {
          srow.noData = true;
        } else {
          srow.value = `${mine.length} records`;
          srow.at = Math.max(...mine.map((x) => x.receivedAt));
        }
        rows.push(srow);
      }
    }
  }
  return rows;
}
