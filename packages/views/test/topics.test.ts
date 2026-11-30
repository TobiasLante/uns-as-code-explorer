// UX-P11B oracle: topicRows + valueText (packages/views/src/topics.ts) — the hub recording after the hotfix replayed into a session.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { groupLeaves } from '@uns-explorer/core';
import type { Message } from '@uns-explorer/core';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { topicRows, valueText } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const none = {} as Connector;
let s: Session;
let now = 0;
before(() => {
  s = createSession({ connector: none, decoders: [jsonDecoder], separator: '.' });
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    const m: Message = { topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } };
    s.ingest(m);
    now = Math.max(now, m.receivedAt);
  }
});
const round1 = (x: number) => Math.round(x * 10) / 10;

test('valueText: value.value when the object has one; numbers plain, strings quoted, objects as JSON cut at 40 characters', () => {
  assert.equal(valueText({ value: 93.3, unit: 'CEL' }), '93.3');
  assert.equal(valueText({ value: 'EJECT' }), '"EJECT"');
  assert.equal(valueText(12), '12');
  assert.equal(valueText(true), 'true');
  assert.equal(valueText(null), 'null');
  assert.equal(valueText({ value: null }), 'null');
  assert.equal(valueText([1, 2]), '[1,2]');
  const long = { data: { order_no: 'CO-2026-10-13-173246-6985', status: 'Released' } };
  assert.equal(valueText(long), JSON.stringify(long).slice(0, 40) + '…');
  assert.equal(valueText({ a: 1 }), '{"a":1}');
  assert.equal(JSON.stringify({ a: '12345678901234567890123456789012' }).length, 40);
  assert.equal(valueText({ a: '12345678901234567890123456789012' }), '{"a":"12345678901234567890123456789012"}', 'exactly 40 is not cut');
});

test('collapsed: one row per child of the root, depth 0, totals and rates of the tree', () => {
  const rows = topicRows(s, '.', new Set(), now);
  const kids = [...s.tree.root.children.values()];
  assert.equal(rows.length, groupLeaves(s.tree.root).length);
  for (const r of rows) {
    const n = s.tree.find(r.key)!;
    assert.ok(n, r.key);
    assert.deepEqual([r.label, r.depth, r.kind, r.hasChildren, r.expanded, r.total, r.rate], [n.name, 0, 'node', n.children.size > 0, false, n.total, round1(s.tree.rate(n, now))]);
  }
  assert.deepEqual(rows.map((r) => r.key).sort(), kids.map((k) => k.name).sort());
});

test('expanded down to sgm-004 telemetry: indexed leaves are groups with a range, plain leaves carry class and last value', () => {
  const tel = 'factory.werk1.sgm-004.telemetry';
  const exp = new Set(['factory', 'factory.werk1', 'factory.werk1.sgm-004', tel]);
  const rows = topicRows(s, '.', exp, now);
  const i = rows.findIndex((r) => r.key === tel);
  assert.ok(i >= 0 && rows[i]!.expanded && rows[i]!.depth === 3);
  const items = groupLeaves(s.tree.find(tel)!);
  const under = rows.slice(i + 1, i + 1 + items.length);
  assert.ok(under.every((r) => r.depth === 4));
  const g = under.find((r) => r.kind === 'group' && r.label === 'hotrunnerTempC#×8')!;
  assert.ok(g, 'the hotrunnerTempC group');
  assert.equal(g.key, `${tel}.hotrunnerTempC#×`);
  assert.equal(g.hasChildren, true);
  assert.equal(g.expanded, false);
  const members = [...s.tree.find(tel)!.children.values()].filter((n) => n.name.startsWith('hotrunnerTempC#'));
  assert.equal(g.total, members.reduce((a, n) => a + n.total, 0));
  assert.equal(g.rate, round1(members.reduce((a, n) => a + s.tree.rate(n, now), 0)));
  const vals = members.map((n) => { const st = s.topic(n.path.join('.'))!; return st.last?.ok ? (st.last.value as { value: number }).value : NaN; });
  const lo = Math.min(...vals), hi = Math.max(...vals);
  assert.equal(g.last, lo === hi ? String(lo) : `${lo} … ${hi}`);
  assert.equal(g.cls, undefined);
  const mould = under.find((r) => r.label === 'mouldTempC')!;
  const st = s.topic(`${tel}.mouldTempC`)!;
  assert.deepEqual([mould.kind, mould.hasChildren, mould.cls, mould.last, mould.notDecodable], ['node', false, st.classification, valueText(st.last!.ok ? st.last!.value : null), undefined]);
  assert.equal(mould.cls?.kind, 'telemetry');
  const machineRow = rows.find((r) => r.key === 'factory.werk1.sgm-004')!;
  assert.equal(machineRow.cls, undefined, 'a node without own messages has no class');
  assert.equal(machineRow.last, undefined);
});

test('an expanded group lists its members in index order one level deeper; a not decodable topic is marked', () => {
  const tel = 'factory.werk1.sgm-004.telemetry';
  const gkey = `${tel}.hotrunnerTempC#×`;
  const rows = topicRows(s, '.', new Set(['factory', 'factory.werk1', 'factory.werk1.sgm-004', tel, gkey]), now);
  const gi = rows.findIndex((r) => r.key === gkey);
  assert.equal(rows[gi]!.expanded, true);
  const mem = rows.slice(gi + 1, gi + 9);
  assert.deepEqual(mem.map((r) => r.label), Array.from({ length: 8 }, (_, k) => `hotrunnerTempC#${k}`));
  assert.ok(mem.every((r) => r.depth === rows[gi]!.depth + 1 && r.kind === 'node' && r.key === `${tel}.${r.label}`));
  const ev = 'factory.werk1.sgm-004.event';
  const rows2 = topicRows(s, '.', new Set(['factory', 'factory.werk1', 'factory.werk1.sgm-004', ev]), now);
  const probe = rows2.find((r) => r.label.startsWith('zz_probe'))!;
  assert.deepEqual([probe.notDecodable, probe.last], [true, undefined]);
  assert.equal(rows2.filter((r) => r.notDecodable).length, 1);
});
