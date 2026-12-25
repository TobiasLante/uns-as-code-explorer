import type { JsonObject } from '@uns-explorer/model-git';
import type { BusinessRecord } from '@uns-explorer/records';
import { linksOf, warmLinks } from '@uns-explorer/relations';
import type { Session } from '@uns-explorer/session';
import type { FollowLink, FollowStep } from './follow-types.ts';
import { drain, drainAsync } from './stepped.ts';

function isa95(session: Session, sourceId: string): string | undefined {
  const cur = session.model();
  if (!cur) return undefined;
  const site = cur.model.sites.find((s) => s.name === cur.site);
  const ref = site?.sources.find((s) => s.sourceId === sourceId)?.json['profileRef'];
  const isa = cur.model.profiles.find((p) => p.profileId === ref)?.json['isa95'] as JsonObject | undefined;
  if (!isa || typeof isa['objectModel'] !== 'string') return undefined;
  return isa['part'] !== undefined ? `${isa['objectModel']} · Part ${isa['part']}` : isa['objectModel'];
}

/** a record and what it links to, level by level up to maxDepth, each record once — in one go (a test, a script, a small model) */
export function followRecord(session: Session, sourceId: string, id: string, maxDepth: number): FollowStep[] | undefined {
  return drain(followSteps(session, sourceId, id, maxDepth));
}

/** the same follow with the event loop let through while it walks — the app's main process takes this one: an order with its job orders,
 *  lots and confirmations is a walk over thousands of records */
export function followRecordAsync(session: Session, sourceId: string, id: string, maxDepth: number): Promise<FollowStep[] | undefined> {
  return drainAsync(followSteps(session, sourceId, id, maxDepth));
}

type Pending = { record: BusinessRecord; depth: number; via?: FollowStep['via'] };

const keyOf = (r: BusinessRecord) => `${r.sourceId}/${r.id}`;

type Links = ReturnType<typeof linksOf>;

function stepOf(session: Session, { record, depth, via }: Pending, links: Links): FollowStep {
  const step: FollowStep = {
    key: keyOf(record),
    sourceId: record.sourceId,
    id: record.id,
    keyValue: record.keyValue,
    depth,
    links: links.map((l): FollowLink => ({
      basis: l.basis,
      ...(l.reverse ? { reverse: true } : {}),
      ...(l.external !== undefined ? { external: l.external } : {}),
      relation: l.relation,
      direction: l.direction,
      field: l.field,
      value: l.value,
      targetIdProp: l.targetIdProp,
      found: l.found,
      targets: [...l.records.map(keyOf), ...l.instances.map((i) => `instance:${i.id}`)],
      ...(l.problem !== undefined ? { problem: l.problem } : {}),
      ...(l.loadFrom !== undefined ? { loadFrom: l.loadFrom } : {}),
    })),
    receivedAt: record.receivedAt,
    topic: record.topic,
    eventType: record.eventType,
    data: record.data,
    ...(record.label !== undefined ? { label: record.label } : {}),
    ...(via !== undefined ? { via } : {}),
  };
  const isa = isa95(session, record.sourceId);
  if (isa !== undefined) step.isa95 = isa;
  return step;
}

/** the records one step leads on to that no earlier step has taken, queued for the next level */
function queueNext(step: FollowStep, links: Links, via: Pending['via'], depth: number, seen: Set<string>, next: Pending[]): void {
  for (const l of links) {
    if (via?.direction === 'out' && l.direction === 'in') continue;
    for (const r of l.records) {
      const k = keyOf(r);
      if (seen.has(k)) continue;
      seen.add(k);
      next.push({ record: r, depth: depth + 1, via: { from: step.key, relation: l.relation, basis: l.basis, direction: l.direction, field: l.field } });
    }
  }
}

/** the follow as steps: it yields after each record it has read the links of, so a caller can let the event loop through */
export function* followSteps(session: Session, sourceId: string, id: string, maxDepth: number): Generator<void, FollowStep[] | undefined> {
  const cur = session.model();
  const index = session.records();
  if (!cur || !index) return undefined;
  const start = index.get(sourceId, id);
  if (!start) return undefined;

  const seen = new Set<string>([keyOf(start)]);
  const steps: FollowStep[] = [];
  let level: Pending[] = [{ record: start, depth: 0 }];

  while (level.length > 0) {
    const next: Pending[] = [];
    for (const pending of level) {
      const links = linksOf(pending.record, index, cur.model, cur.site);
      const step = stepOf(session, pending, links);
      steps.push(step);
      yield;
      if (pending.depth < maxDepth) queueNext(step, links, pending.via, pending.depth, seen, next);
    }
    level = next;
  }
  return steps;
}

// SEC-9 (audit 0.2.14 #9): the missing targets Follow asks the broker for in one round, at most
const LOAD_PER_ROUND = 100;

/** the missing targets of the steps that lead on, at most LOAD_PER_ROUND, none handed to the broker before */
function wantedTargets(steps: FollowStep[], maxDepth: number, handed: Set<string>): Map<string, { sourceId: string; id: string }> {
  const wanted = new Map<string, { sourceId: string; id: string }>();
  for (const st of steps) {
    if (wanted.size >= LOAD_PER_ROUND) break;
    if (st.depth >= maxDepth) continue;
    for (const l of st.links) addWanted(wanted, l, handed);
  }
  return wanted;
}

function addWanted(wanted: Map<string, { sourceId: string; id: string }>, l: FollowLink, handed: Set<string>): void {
  for (const from of l.loadFrom ?? []) {
    const k = `${from}\u0000${l.value}`;
    if (wanted.size < LOAD_PER_ROUND && !handed.has(k)) wanted.set(k, { sourceId: from, id: l.value });
  }
}

/** UX-F2 (0.2.14, owner 11.11.2026 "ja": Follow loads a target it misses). Follow as followRecord; then what a step that leads on
 *  (depth < maxDepth) misses and says where it would come from (loadFrom) is asked from the broker by id (session.loadRecords), and
 *  Follow runs again — level by level, at most maxDepth rounds, so a loaded target can lead to the next (an order, then its customer).
 *  On the demo broker Follow found the order of 681 of 2,188 final inspection lots before: the app loads a share of 160,000 orders.
 *  SEC-9 (audit 0.2.14 #9): a round asks for at most LOAD_PER_ROUND targets, the nearest first, none asked in an earlier round of the
 *  same Follow (a miss does not take the place of the next one; a round that loads nothing goes on with the next) — a record with
 *  2,000 *_ref fields asked for all at once. */
export async function followRecordLoading(session: Session, sourceId: string, id: string, maxDepth: number): Promise<FollowStep[] | undefined> {
  let steps = await followRecordAsync(session, sourceId, id, maxDepth);
  const handed = new Set<string>();
  for (let round = 0; round < maxDepth && steps !== undefined; round++) {
    const wanted = wantedTargets(steps, maxDepth, handed);
    if (wanted.size === 0) break;
    for (const k of wanted.keys()) handed.add(k);
    if ((await session.loadRecords([...wanted.values()])) > 0) steps = await followRecordAsync(session, sourceId, id, maxDepth);
  }
  return steps;
}

/** 0.3.0 (QA journey on rc1): the index's lists a follow asks for, made ahead in steps (warmLinks) — before a follow over many records */
export async function warmFollow(session: Session): Promise<void> {
  const cur = session.model();
  const index = session.records();
  if (cur && index) await warmLinks(index, cur.model, cur.site);
}
