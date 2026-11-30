// MCP oracle 0.2.22 F24 "a proven tie is said, not only counted" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it
// pass. Own 8D run eightd-2 (20.11. ~21:30Z): order_context gave inspectionLots.related 26 (tied through their confirmation: InspectionLot
// ←HAS_TEST_RESULT– SegmentResponse –RESPONDS_TO→ ProductionOrder), but no claim for them — only the value-matched lots had one. Claude then
// wrote „matched by value only; there is no modelled path“ for all 26. The owner's review: „Prüflos → Fertigungsauftrag: weiterhin nur ein
// Wertabgleich“.
//   P1 order_context with related lots carries a claim: how many, through which record(s) of the order (the confirmation keys), the relation
//      in plain words ("tied to the order through their confirmation"), and that it is proven (not a value match)
//   P2 the claim names the related lots per code value of the class (e.g. their decision), as relatedLots.values has them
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

test('P1 P2 the proven tie is said', () => {
  const a = createUnsContext(s, REF).orderContext!(CO);
  const il = a.result!.inspectionLots as { related: number };
  assert.equal(il.related, 1);
  const c = a.claims.find((x) => /tied to the order through their confirmation/i.test(x.statement));
  assert.ok(c !== undefined, JSON.stringify(a.claims.map((x) => x.statement)));
  assert.ok(c!.statement.includes(RK), c!.statement);
  assert.match(c!.statement, /proven/i);
  assert.doesNotMatch(c!.statement, /matched by value/i);
  assert.ok(/1 InspectionLot/.test(c!.statement), c!.statement);
});
