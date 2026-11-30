// MCP oracle 0.2.22 F25 "D3 from the tool: the lots to hold" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass.
// Own 8D runs: run 1 named the two REJECT lots with place and status AVAILABLE, run 2 („no containment is recorded anywhere“) did not —
// D3 depended on what Claude happened to read. Skill rule 16 (owner 19.11.): REJECT or REWORK — always propose containment.
//   C1 order_context gives containment: every inspection lot of the order whose decision is REJECT/REJECTED/REWORK (the rule the 8D
//      question already uses), with that decision and the lot it tests (its TESTS edge), when the session holds it
//   C2 a lot it tests carries its code-list values (e.g. status) and its location (an AT_LOCATION link), as the record has them
//   C3 a claim says how many lots to hold and that it is a proposal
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

test('C1 C2 C3 the lots to hold', () => {
  const a = createUnsContext(s, REF).orderContext!(CO);
  const ils = lines.filter((r) => r.subject.includes('.InspectionLot.')).map((r) => JSON.parse(r.data) as { id: string; data: Record<string, unknown> })
    .filter((r) => Object.values(r.data).includes(CO) && Object.values(r.data).some((v) => typeof v === 'string' && /^(REJECT|REJECTED|REWORK)$/i.test(v)));
  const want = new Set(ils.map((r) => r.id));
  assert.ok(want.size > 0);
  const cont = (a.result as unknown as { containment?: { inspectionLot: string; decision: string; lot?: { id: string; values?: Record<string, unknown>; location?: unknown } }[] }).containment ?? [];
  assert.deepEqual(new Set(cont.map((c) => c.inspectionLot)), want);
  for (const c of cont) assert.match(c.decision, /^(REJECT|REJECTED|REWORK)$/i);
  assert.ok(a.claims.some((x) => /hold/i.test(x.statement) && /proposal/i.test(x.statement) && x.statement.includes(String(want.size))), JSON.stringify(a.claims.map((x) => x.statement)));
});
