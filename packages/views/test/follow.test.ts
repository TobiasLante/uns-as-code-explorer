// UX-P11D oracle: followRecord (packages/views/src/follow.ts) — breadth-first along linksOf from the recorded production orders on
// sgm-004 (hub recording after the hotfix, real model unsac/10.3.0); expectations from linksOf and the model files.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { linksOf } from '@uns-explorer/relations';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { followRecord } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-follow-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    s.ingest({ topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const isa = (sourceId: string) => {
  const ref = model.sites.find((x) => x.name === 'werk1')!.sources.find((x) => x.sourceId === sourceId)?.json['profileRef'];
  const i = model.profiles.find((p) => p.profileId === ref)?.json['isa95'] as JsonObject | undefined;
  if (!i || typeof i['objectModel'] !== 'string') return undefined;
  return i['part'] !== undefined ? `${i['objectModel']} · Part ${i['part']}` : i['objectModel'];
};

test('unknown record or no model → undefined', () => {
  assert.equal(followRecord(s, 'erp-production-orders', 'NO-SUCH', 2), undefined);
  const bare = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  assert.equal(followRecord(bare, 'erp-production-orders', 'X', 2), undefined);
});

test('depth 0: only the start, with its links as linksOf gives them and its ISA-95 object', () => {
  const po = s.records()!.byKey('production_order_no', 'CO-2026-10-13-173246-6985')[0]!;
  const steps = followRecord(s, po.sourceId, po.id, 0)!;
  assert.equal(steps.length, 1);
  const st = steps[0]!;
  assert.deepEqual([st.key, st.sourceId, st.id, st.label, st.keyValue, st.depth, st.via, st.receivedAt, st.isa95],
    [`${po.sourceId}/${po.id}`, po.sourceId, po.id, po.label, po.keyValue, 0, undefined, po.receivedAt, isa(po.sourceId)]);
  assert.equal(st.isa95, 'OperationsRequest · Part 2');
  const want = linksOf(po, s.records()!, model, 'werk1').map((l) => ({
    basis: l.basis, ...(l.reverse ? { reverse: true } : {}), ...(l.external !== undefined ? { external: l.external } : {}),   // 0.2.13 UX-F1
    relation: l.relation, direction: l.direction, field: l.field, value: l.value, targetIdProp: l.targetIdProp, found: l.found,
    targets: [...l.records.map((r) => `${r.sourceId}/${r.id}`), ...l.instances.map((i) => `instance:${i.id}`)], ...(l.problem !== undefined ? { problem: l.problem } : {}),
  }));
  assert.deepEqual(st.links, want);
});

test('depth 2: breadth first over found record targets, each record once, via names the step and the link it came from; a record reached by an OUT link does not follow its IN links (UX-P18B)', () => {
  for (const no of ['CO-2026-10-13-173246-6985', 'CO-2026-10-05-130649-3043']) {
    const po = s.records()!.byKey('production_order_no', no)[0]!;
    const steps = followRecord(s, po.sourceId, po.id, 2)!;
    const keys = steps.map((x) => x.key);
    assert.equal(new Set(keys).size, keys.length, 'each record once');
    // expected BFS computed here with linksOf
    const seen = new Set([`${po.sourceId}/${po.id}`]);
    // UX-P18B: a record reached through an out link (an article, a machine) is shared by many chains: its in links are not followed
    let frontier: { r: typeof po; depth: number; out?: boolean }[] = [{ r: po, depth: 0 }];
    const order = [`${po.sourceId}/${po.id}`];
    const via = new Map<string, string>();
    while (frontier.length > 0) {
      const next: typeof frontier = [];
      for (const { r, depth, out } of frontier) {
        if (depth >= 2) continue;
        for (const l of linksOf(r, s.records()!, model, 'werk1')) {
          if (out === true && l.direction === 'in') continue;
          for (const t of l.records) {
            const k = `${t.sourceId}/${t.id}`;
            if (seen.has(k)) continue;
            seen.add(k); order.push(k); via.set(k, `${r.sourceId}/${r.id}|${l.relation}|${l.direction}|${l.field}`);
            next.push({ r: t, depth: depth + 1, out: l.direction === 'out' });
          }
        }
      }
      frontier = next;
    }
    assert.deepEqual(keys, order, no);
    for (const st of steps.slice(1)) {
      assert.equal(`${st.via!.from}|${st.via!.relation}|${st.via!.direction}|${st.via!.field}`, via.get(st.key), st.key);
      assert.ok(st.depth >= 1 && st.depth <= 2);
      assert.equal(st.isa95, isa(st.sourceId), st.key);
    }
    assert.ok(steps.length > 3, `${no}: ${steps.length} steps`);
    const outReached = new Set(steps.filter((x) => x.via?.direction === 'out').map((x) => x.key));
    assert.ok(outReached.size > 0, 'some record was reached by an out link');
    assert.ok(!steps.some((x) => x.via !== undefined && outReached.has(x.via.from) && x.via.direction === 'in'), 'nothing was reached by an in link of a record reached by an out link');
    assert.ok(steps.some((x) => x.links.some((l) => l.relation === 'REQUIRES_EQUIPMENT' && !l.found)) || no.endsWith('3043'), 'a job order whose machine the model does not know');
  }
});

// owner 26.10.: a card must say WHAT was sent — every step carries the record's message as it arrived (subject, event type, payload)
test('every step carries what was sent: topic, eventType and the payload of its record', () => {
  const po = s.records()!.byKey('production_order_no', 'CO-2026-10-13-173246-6985')[0]!;
  const steps = followRecord(s, po.sourceId, po.id, 2)!;
  assert.ok(steps.length > 1);
  for (const st of steps) {
    const r = s.records()!.get(st.sourceId, st.id)!;
    assert.deepEqual([st.topic, st.eventType, st.data], [r.topic, r.eventType, r.data], st.key);
  }
  // 0.2.13: links now include incoming value links, so count fields instead: the payload has fields no link reads
  assert.ok(Object.keys(steps[0]!.data).some((k) => !steps[0]!.links.some((l) => l.direction === 'out' && l.field === k)), 'the payload has more than the link fields');
});
