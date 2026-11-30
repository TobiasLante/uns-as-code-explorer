// UX-P2 oracle: the live topic tree (packages/core/src/tree.ts) against both real hub recordings and the edge cases of
// types.ts. Expected counts are computed here from the recordings, independently of the tree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TopicTree, groupLeaves } from '../src/index.ts';
import type { Message, TopicNode, LeafGroup } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const recordings = readdirSync(hubRoot).sort().map((d) => join(hubRoot, d, 'recording.jsonl'));

function load(file: string): Message[] {
  return readFileSync(file, 'utf8').trim().split('\n').map((l) => {
    const r = JSON.parse(l) as { subject: string; time: string; data: string; encoding: string; stream: string };
    return {
      topic: r.subject,
      payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'),
      receivedAt: Date.parse(r.time),
      meta: { stream: r.stream },
    };
  });
}
const msg = (topic: string, receivedAt: number, text = String(receivedAt)): Message =>
  ({ topic, receivedAt, payload: new TextEncoder().encode(text) });
const text = (m: Message | undefined) => (m ? new TextDecoder().decode(m.payload) : undefined);
const isGroup = (x: TopicNode | LeafGroup): x is LeafGroup => 'members' in x;
/** every node: total = count + the totals of its children (review UX-P2 r1: leaves had total 0) */
function checkTotals(n: TopicNode): void {
  let below = 0;
  for (const c of n.children.values()) { checkTotals(c); below += c.total; }
  assert.equal(n.total, n.count + below, `total of ${n.path.join('/') || '<root>'}`);
}
const label = (x: TopicNode | LeafGroup) => (isGroup(x) ? `${x.base}${x.separator}×${x.members.length}` : x.name);

for (const file of recordings) {
  const name = file.split('/').at(-2);
  test(`${name}: counts, totals and size follow the recording`, () => {
    const msgs = load(file);
    const tree = new TopicTree({ separator: '.' });
    for (const m of msgs) tree.insert(m);
    const perTopic = new Map<string, number>();
    for (const m of msgs) perTopic.set(m.topic, (perTopic.get(m.topic) ?? 0) + 1);
    assert.equal(tree.size(), perTopic.size);
    assert.equal(tree.root.total, msgs.length);
    checkTotals(tree.root);
    assert.equal(tree.root.count, 0);
    assert.deepEqual(tree.root.path, []);
    for (const first of new Set(msgs.map((m) => m.topic.split('.')[0]!))) {
      const n = tree.find(first);
      assert.ok(n, first);
      assert.equal(n.total, msgs.filter((m) => m.topic.split('.')[0] === first).length, first);
    }
    for (const [topic, c] of perTopic) {
      const n = tree.find(topic);
      assert.ok(n, topic);
      assert.equal(n.count, c, topic);
      assert.deepEqual(n.path, topic.split('.'));
      assert.equal(n.name, topic.split('.').at(-1));
      const newest = Math.max(...msgs.filter((m) => m.topic === topic).map((m) => m.receivedAt));
      assert.equal(n.last?.receivedAt, newest, topic);
    }
  });
}

test('the Topics view of sgm-004 telemetry (after the hotfix): indexed leaves collapse to ×8, single ones stay', () => {
  const tree = new TopicTree({ separator: '.' });
  for (const m of load(recordings.at(-1)!)) tree.insert(m);
  const tel = tree.find('factory.werk1.sgm-004.telemetry');
  assert.ok(tel);
  const items = groupLeaves(tel);
  const groups = items.filter(isGroup);
  const expectBases = [...new Set([...tel.children.keys()].filter((k) => /#\d+$/.test(k)).map((k) => k.replace(/#\d+$/, '')))].sort();
  assert.deepEqual(groups.map((g) => g.base).sort(), expectBases);
  for (const g of groups) {
    assert.equal(g.separator, '#');
    assert.equal(g.members.length, [...tel.children.keys()].filter((k) => k.startsWith(`${g.base}#`)).length);
    assert.deepEqual(g.members.map((m) => m.name), g.members.map((_, i) => `${g.base}#${i}`));
  }
  const singles = items.filter((x) => !isGroup(x)).map((x) => (x as TopicNode).name);
  assert.ok(singles.includes('mouldTempC') && singles.includes('powerKw'));
  assert.equal(singles.length + groups.reduce((s, g) => s + g.members.length, 0), tel.children.size);
});

test('levels: MQTT separator, empty levels kept, intermediate nodes have count 0', () => {
  const tree = new TopicTree({ separator: '/' });
  tree.insert(msg('a//b', 1));
  tree.insert(msg('/x', 2));
  tree.insert(msg('a/c', 3));
  assert.deepEqual(tree.find('a//b')?.path, ['a', '', 'b']);
  assert.equal(tree.find('a//b')?.count, 1);
  assert.equal(tree.find('a//b')?.total, 1);
  checkTotals(tree.root);
  assert.deepEqual(tree.find('/x')?.path, ['', 'x']);
  assert.equal(tree.find('a')?.count, 0);
  assert.equal(tree.find('a')?.total, 2);
  assert.equal(tree.find('a/')?.total, 1);
  assert.equal(tree.size(), 3);
  assert.equal(tree.find('a/zzz'), undefined);
  assert.equal(tree.find('nothing'), undefined);
  const dotted = new TopicTree({ separator: '.' });
  dotted.insert(msg('a/b.c', 1));
  assert.deepEqual(dotted.find('a/b.c')?.path, ['a/b', 'c']);
});

test('insert returns the node of the topic', () => {
  const tree = new TopicTree({ separator: '.' });
  const n = tree.insert(msg('p.q', 5));
  assert.equal(n, tree.find('p.q'));
  assert.equal(tree.insert(msg('p.q', 6)), n);
});

test('last: highest receivedAt wins, not the last inserted; on a tie the later insert', () => {
  const tree = new TopicTree({ separator: '.' });
  tree.insert(msg('t', 200, 'new'));
  tree.insert(msg('t', 100, 'old'));
  assert.equal(text(tree.find('t')?.last), 'new');
  tree.insert(msg('t', 200, 'tie-later'));
  assert.equal(text(tree.find('t')?.last), 'tie-later');
  tree.insert(msg('u', 1, 'only'));
  assert.equal(text(tree.find('u')?.last), 'only');
  assert.equal(tree.root.last, undefined);
});

test('history: ascending receivedAt, ties in insert order, capped to historySize keeping the newest', () => {
  const tree = new TopicTree({ separator: '.', historySize: 3 });
  for (const t of [50, 10, 40, 30, 20]) tree.insert(msg('h', t));
  assert.deepEqual(tree.find('h')?.history.map((m) => m.receivedAt), [30, 40, 50]);
  const ties = new TopicTree({ separator: '.', historySize: 3 });
  ties.insert(msg('h', 5, 'a'));
  ties.insert(msg('h', 5, 'b'));
  assert.deepEqual(ties.find('h')?.history.map(text), ['a', 'b']);
  const dflt = new TopicTree({ separator: '.' });
  for (let i = 0; i < 25; i++) dflt.insert(msg('d', 1000 + i));
  const h = dflt.find('d')!.history;
  assert.equal(h.length, 20);
  assert.equal(h[0]!.receivedAt, 1005);
  assert.equal(h.at(-1)!.receivedAt, 1024);
});

test('rate: messages per second in (now − window, now], summed over the subtree; default window 10 s', () => {
  const tree = new TopicTree({ separator: '.', rateWindowMs: 4000 });
  const now = 100_000;
  for (const t of [now - 100, now - 3000, now - 4000, now - 9000]) tree.insert(msg('m.a', t));
  tree.insert(msg('m.b', now - 200));
  tree.insert(msg('m.b', now + 50));
  assert.equal(tree.rate(tree.find('m.a')!, now), 2 / 4);
  assert.equal(tree.rate(tree.find('m.b')!, now), 1 / 4);
  assert.equal(tree.rate(tree.find('m')!, now), 3 / 4);
  assert.equal(tree.rate(tree.find('m')!, now + 10_000), 0);
  assert.deepEqual(tree.find('m.a')!.recent, [now - 4000, now - 3000, now - 100]);
  const dflt = new TopicTree({ separator: '.' });
  for (const t of [now - 1, now - 9_999, now - 10_000, now - 15_000]) dflt.insert(msg('r', t));
  assert.equal(dflt.rate(dflt.find('r')!, now), 2 / 10);
});

test('groupLeaves: only leaves, numeric order, ≥ 2 members per (base, separator), items sorted by label', () => {
  const tree = new TopicTree({ separator: '/' });
  for (const leaf of ['zone10', 'zone2', 'zone1', 'temp_3', 'temp_1', 'x-7', 'solo#4', 'speed', 'a#1', 'a_2']) tree.insert(msg(`m/${leaf}`, 1));
  for (const machine of ['sgm-004', 'sgm-005']) tree.insert(msg(`plant/${machine}/state`, 1));
  const items = groupLeaves(tree.find('m')!);
  assert.deepEqual(items.map(label), ['a#1', 'a_2', 'solo#4', 'speed', 'temp_×2', 'x-7', 'zone×3']);
  const zone = items.find((x) => isGroup(x) && x.base === 'zone') as LeafGroup;
  assert.deepEqual(zone.members.map((m) => m.name), ['zone1', 'zone2', 'zone10']);
  assert.equal(zone.separator, '');
  const plant = groupLeaves(tree.find('plant')!);
  assert.deepEqual(plant.map(label), ['sgm-004', 'sgm-005']);
  assert.deepEqual(groupLeaves(tree.find('m/speed')!), []);
});
