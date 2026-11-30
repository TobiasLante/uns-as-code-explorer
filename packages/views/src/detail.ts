import type { Value } from '@uns-explorer/decoder-api';
import type { Profile } from '@uns-explorer/model-git';
import type { Session } from '@uns-explorer/session';
import { valueText } from './topics.ts';
import type { TopicDetail } from './detail-types.ts';

const round1 = (x: number): number => Math.round(x * 10) / 10;
const iso = (t: number): string => new Date(t).toISOString();
const inner = (v: Value): Value => (v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v ? (v as { value: Value }).value : v);
const profileText = (p: Profile): string => (typeof p.json.version === 'string' && p.json.version !== '' ? `${p.profileId} ${p.json.version}` : p.profileId);

export function topicDetail(session: Session, topic: string, now: number): TopicDetail | undefined {
  const st = session.topic(topic);
  if (!st) return undefined;
  const bytes = st.payload;
  const hex = [...bytes.slice(0, 256)].map((b) => b.toString(16).padStart(2, '0')).join(' ') + (bytes.length > 256 ? ' …' : '');
  let json: string | undefined;
  let text: string | undefined;
  if (st.last?.ok) {
    json = JSON.stringify(st.last.value, null, 2);
  } else {
    const t = new TextDecoder().decode(bytes);
    if (!t.includes('\uFFFD') && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(t)) text = t;
  }
  const facts: [string, string][] = [];
  const c = st.classification;
  facts.push(['class', `${c.kind}${c.certain ? '' : ' (probably)'} — ${c.reason}`]);
  facts.push(['messages', String(st.node.count)]);
  facts.push(['rate', `${round1(session.tree.rate(st.node, now))}/s`]);
  facts.push(['last message', iso(st.samples.at(-1)!.receivedAt)]);
  const q = session.quality(topic, now);
  if (q) {
    if (q.medianIntervalMs !== undefined) facts.push(['interval', `${Math.round(q.medianIntervalMs)} ms`]);
    if (q.stale) facts.push(['stale', 'yes']);
    if (q.latencyMs !== undefined) facts.push(['latency', `${Math.round(q.latencyMs)} ms`]);
    if (q.typeChanges > 0) facts.push(['type changes', String(q.typeChanges)]);
    if (q.fieldSetChanges > 0) facts.push(['field set changes', String(q.fieldSetChanges)]);
  }
  if (st.changedAt !== undefined && st.previous !== undefined) facts.push(['changed', `${iso(st.changedAt)} · before ${valueText(st.previous)}`]);
  for (const [k, v] of Object.entries(st.meta ?? {})) facts.push([k, v]);
  const r = st.resolution;
  if (r) {
    facts.push(['model', r.kind]);
    if (r.kind === 'property' || r.kind === 'decision' || r.kind === 'moved' || r.kind === 'kpi') {
      facts.push(['machine', r.instance.id]);
      facts.push(['profile', profileText(r.profile)]);
      if (r.kind === 'property') {
        facts.push(['attribute', r.property.name + (r.index !== undefined ? `#${r.index}` : '')]);
        if (typeof r.property.unit === 'string') facts.push(['unit', r.property.unit]);
        if (typeof r.property.delivery === 'string') facts.push(['delivery', r.property.delivery]);
        const i95 = r.profile.json.isa95 as { objectModel?: unknown; part?: unknown } | undefined;
        if (i95 && typeof i95.objectModel === 'string') facts.push(['ISA-95', typeof i95.part === 'number' ? `${i95.objectModel} · Part ${i95.part}` : i95.objectModel]);
      } else if (r.kind === 'decision') {
        facts.push(['rule', r.constraint.name]);
      } else if (r.kind === 'moved') {
        facts.push(['attribute', r.attribute]);
        facts.push(['moved to', `${r.to} (since ${r.since})`]);
      } else {
        facts.push(['kpi', r.name]);
      }
    } else if (r.kind === 'record') {
      facts.push(['source', r.source.sourceId]);
      if (r.profile) facts.push(['profile', profileText(r.profile)]);
      facts.push(['entity', r.entity]);
      facts.push(['event', r.eventType]);
      facts.push(['id', r.id]);
    } else {
      facts.push(['not in the model', r.reason]);
    }
  }
  const withValue = st.history.filter((h) => h.value !== undefined);
  let series: TopicDetail['series'];
  if (withValue.length > 0 && withValue.every((h) => typeof inner(h.value!) === 'number')) {
    series = { kind: 'numbers', points: withValue.map((h) => ({ t: h.receivedAt, v: inner(h.value!) as number })) };
  } else {
    const items: { t: number; text: string }[] = [];
    for (const h of withValue) {
      const text = valueText(h.value!);
      if (items.length === 0 || items.at(-1)!.text !== text) items.push({ t: h.receivedAt, text });
    }
    series = { kind: 'changes', items };
  }
  return { topic, bytes: bytes.length, json, text, hex, facts, series };
}
