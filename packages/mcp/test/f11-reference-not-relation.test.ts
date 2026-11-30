// MCP oracle 0.2.21 F11 "a declared reference is a value, never a relation" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to
// make it pass. Found checking core 6.4.0 (osf-schemas PR #80 @9bc9622, fixture osf-schemas-core640-9bc9622.bundle): with the inspection lot's
// order_ref target switched to ProductionOrder (refTargets kind "refOnly"), order_context counted 1919 inspection lots of one order as
// "related" — one of them has the graph path (SegmentResponse HAS_TEST_RESULT InspectionLot, then RESPONDS_TO ProductionOrder).
// opt-81 19.11.2026 (decided): „A declared refOnly target is a value reference, never a relation: related = the edge path only;
// byReference = { field, target, count, values } for refStatus kind refOnly with targets; byValue unchanged. Same split in follow's basis
// text. Generically for every refOnly field with targets, no field names in the code. Include a case where both paths exist for the same
// lot (it counts in related, not twice).“
//   R1 order_context: inspectionLots.related = the lots on the edge path only; byReference { field, target, count, values } for the rest
//   R2 a lot with both paths counts once, in related (related + byReference.count = the lots naming the order)
//   R3 follow: a step reached through a refOnly target has basis "reference" (not "target") and a claim "matched by value … declared
//      reference … no graph path"; an edge step keeps basis "edge"
//   R4 generic: every refOnly target of the contract gives basis "reference", every kind "edge" target basis "target"
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
const REF: ModelRef = { branch: BR, commit: '9bc9622', standard: '7.4.0' };
const LOT = 'QMLOT-A-sgm-14-2026-11-11T2020', RK = 'RK-0000388815', CO = 'CO-2026-11-07-022600-3200';
let dir = '';
let model: Model;
let s: Session;
let lines: { subject: string; time: string; data: string }[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f11-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  // the one lot that carries its confirmation (as sim Q1 will deliver it): segment_response_ref = the confirmation of the same order
  for (const r of lines) {
    let data = r.data;
    if (r.subject.endsWith('.' + LOT)) { const j = JSON.parse(data); j.data.segment_response_ref = RK; data = JSON.stringify(j); }
    s.ingest({ topic: r.subject, payload: new TextEncoder().encode(data), receivedAt: Date.parse(r.time) });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('R1 R2 related = the edge path; the rest by reference; a lot with both paths once', () => {
  const lotsOfOrder = new Set(lines.filter((r) => r.subject.includes('.InspectionLot.')).map((r) => JSON.parse(r.data) as { id: string; data: Record<string, unknown> })
    .filter((r) => Object.values(r.data).includes(CO)).map((r) => r.id));
  assert.ok(lotsOfOrder.has(LOT));
  const il = createUnsContext(s, REF).orderContext!(CO).result!.inspectionLots as { related: number; byReference?: { field: string; target: string; count: number; values: unknown }; byValue?: unknown };
  assert.equal(il.related, 1, JSON.stringify(il).slice(0, 300));
  assert.ok(il.byReference !== undefined, 'byReference');
  assert.equal(il.byReference!.target, 'ProductionOrder');
  assert.equal(typeof il.byReference!.field, 'string');
  assert.equal(il.related + il.byReference!.count, lotsOfOrder.size, 'each lot once');
});

test('R3 follow: reference vs edge', () => {
  const ctx = createUnsContext(s, REF);
  const other = [...new Set(lines.filter((r) => r.subject.includes('.InspectionLot.')).map((r) => JSON.parse(r.data) as { id: string; data: Record<string, unknown> })
    .filter((r) => Object.values(r.data).includes(CO) && r.id !== LOT).map((r) => r.id))][0]!;
  const f = ctx.follow('', other, 1);
  const toOrder = (f.result ?? []).find((x) => x.id === CO);
  assert.ok(toOrder, JSON.stringify(f.result).slice(0, 400));
  assert.equal(toOrder!.via?.basis, 'reference');
  assert.ok(f.claims.some((c) => c.basis === 'reference' && /matched by value/i.test(c.statement) && /no graph path/i.test(c.statement)), JSON.stringify(f.claims).slice(0, 600));
  const g = ctx.follow('', LOT, 1);
  assert.equal((g.result ?? []).find((x) => x.id === RK)?.via?.basis, 'edge');
});

test('R4 every refOnly target is a reference, every edge target a target', async () => {
  const { linksOf } = await import('@uns-explorer/relations');
  const idx = s.records()!;
  const rt = model.contract!.json['refTargets'] as Record<string, { kind?: string }>;
  let seen = { reference: 0, target: 0 };
  for (const rec of idx.all()) {
    for (const l of linksOf(rec, idx, model, 'werk1')) {
      const spec = rt[`${rec.label}.${l.field}`];
      if (spec === undefined || (l.basis !== 'target' && l.basis !== 'reference')) continue;
      assert.equal(l.basis, spec.kind === 'refOnly' ? 'reference' : 'target', `${rec.label}.${l.field} (${spec.kind})`);
      seen = { ...seen, [l.basis]: seen[l.basis as 'reference' | 'target'] + 1 };
    }
    if (seen.reference > 50 && seen.target > 0) break;
  }
  assert.ok(seen.reference > 0, 'some refOnly target in the recording');
});
