// MCP oracle 0.7.2-j J5c (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 17.11.2026: "was passiert eigentlich wenn wir einen auftrag auf der sgm-004 starten, dort stoppen und drei tage später auf der sgm-005
// weiter produzieren" · the plan history must stay ("nein, jetzt in j", "als ersteres"). BUSINESS keeps the versions (100 per subject);
// connector-nats historyOf(subject) reads them (walk re-sends folded). The MCP answers "how was this record planned over time":
//   H1 recordHistory(sourceId, id): the record's subjects from the model's IT subject form 4.0.0 — business.{enterprise}.{site}.{entity}.
//      {sourceId}.{eventType}.{id} (id with "." encoded %2E) for eventType created, updated, deleted — read through the HistoryPort, merged in
//      stream order; per version { seq, at, eventType, repeats, changed: field → [before, after] vs the previous version, data }
//   H2 a claim per change of an equipment field of a source edge: "planned machine sgm-004 → sgm-005" with the edge's relation
//      (JobOrder REQUIRES_EQUIPMENT Machine), stage plan, file = the source file
//   H3 no HistoryPort (a replay without history, or no broker) → unknown with the reason; a record with no version → unknown "no version on the broker"
//   H4 read only: the context's tools are the six of before + recordHistory, nothing that writes
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef, HistoryPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-j5c-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };

const ID = 'CO-2026-11-14-1.1200';
const SUBJ = (ev: string) => `business.factory.werk1.JobOrder.erp-job-orders.${ev}.CO-2026-11-14-1%2E1200`;
const T = (d: number) => Date.parse('2026-11-14T06:00:00Z') + d * 86400000;
const v = (seq: number, at: number, machine: string, status: string, repeats = 0) => ({ seq, receivedAt: at, msgId: `m${seq}`, repeats,
  payload: new TextEncoder().encode(JSON.stringify({ data: { job_order_no: ID, machine_ref: machine, status }, eventType: 'x', id: ID })) });
const asked: string[] = [];
const port: HistoryPort = async (subject) => {
  asked.push(subject);
  if (subject === SUBJ('created')) return [v(10, T(0), 'sgm-004', 'RELEASED')];
  if (subject === SUBJ('updated')) return [v(20, T(0) + 3600000, 'sgm-004', 'RUNNING', 2), v(35, T(3), 'sgm-005', 'RUNNING'), v(40, T(4), 'sgm-005', 'FINAL_CONFIRMED')];
  return [];
};

test('H1/H2 the job order: created on sgm-004, running, moved to sgm-005 three days later, confirmed — merged in stream order', async () => {
  const ctx = createUnsContext(session(), REF, { history: port });
  const a = await ctx.recordHistory('erp-job-orders', ID);
  assert.deepEqual(asked.sort(), [SUBJ('created'), SUBJ('deleted'), SUBJ('updated')].sort(), 'H1 the three eventType subjects of the record, id encoded');
  assert.deepEqual(a.result?.versions.map((x) => [x.seq, x.eventType, x.repeats, x.changed]), [
    [10, 'created', 0, {}],
    [20, 'updated', 2, { status: ['RELEASED', 'RUNNING'] }],
    [35, 'updated', 0, { machine_ref: ['sgm-004', 'sgm-005'] }],
    [40, 'updated', 0, { status: ['RUNNING', 'FINAL_CONFIRMED'] }],
  ]);
  const c = a.claims.find((x) => x.relation === 'JobOrder REQUIRES_EQUIPMENT Machine');
  assert.ok(c && /sgm-004/.test(c.statement) && /sgm-005/.test(c.statement), `H2 a claim names the planned machine change — ${JSON.stringify(a.claims)}`);
  assert.deepEqual([c?.stage, c?.file], ['plan', 'sites/werk1/sources/rest/erp-job-orders.json']);
  assert.deepEqual(a.unknown, []);
});

test('H3 no history port → unknown with a reason; no version → unknown', async () => {
  const none = await createUnsContext(session(), REF).recordHistory('erp-job-orders', ID);
  assert.equal(none.result, undefined);
  assert.ok(none.unknown.length === 1 && /history/i.test(none.unknown[0]!.reason), JSON.stringify(none.unknown));
  const empty = await createUnsContext(session(), REF, { history: async () => [] }).recordHistory('erp-job-orders', 'CO-NOPE');
  assert.ok(empty.unknown.length === 1 && /no version/i.test(empty.unknown[0]!.reason), JSON.stringify(empty.unknown));
});

test('H4 read only: the six tools of before + recordHistory + orderContext (PIN MOVED order_context, opt-b3)', () => {
  // PIN MOVED 0.2.19 F5/F7 (opt-b3, oracle author, 18.11.2026): + fill, + modelSources (reads only)
  // PIN MOVED limitsAt (opt-b3, 19.11.2026; owner via opt-81 „active_limits … samt der Rezept- und Settings-Version, die zur Laufzeit galt“): reads
  // the model's git history only. PIN MOVED warm (opt-b3, 19.11.2026, F12): asks the broker's sources ahead — reads only.
  // PIN MOVED planCheck, machineSignals (opt-b3, 19.11.2026, F15, owner's list): read the model and the broker only
  // PIN MOVED modelGaps (opt-b3, 20.11.2026, F16, owner: „ftlinx-01 … müsste das Modell als Erstes melden“): reads the app's gaps only
  // PIN MOVED countCheck (opt-b3, 20.11.2026, F27, opt-81: „Your cross-check via window_query is exactly right. Keep it.“): reads only
  // PIN MOVED windowQuery (opt-b3, 20.11.2026, F22, owner decision „window questions summed in UNSaC central“): asks UNSaC for sums — reads only
  // PIN MOVED elementOf (cap-freeze, 29.11.2026, rc4 freeze: the answer check asked resolveName for every value of a 7,577-entry work record):
  // resolveName's element_id from the model's name table, no answer made — reads the model only
  // PIN MOVED followAsync, orderContextAsync (LEAD, 02.12.2026, K1 night 2: order_context held the app's main process over a second while it
  // followed an order of 6,000 records): the same follow and order context with the event loop let through — read only, as follow and orderContext
  assert.deepEqual(Object.keys(createUnsContext(session(), REF)).sort(), ['activeLimits', 'checkEdge', 'countCheck', 'elementOf', 'fill', 'follow', 'followAsync', 'getElement', 'joinedRecords', 'limitsAt', 'machineSignals', 'modelGaps', 'modelSources', 'orderContext', 'orderContextAsync', 'planCheck', 'recordHistory', 'resolveName', 'warm', 'windowQuery', 'workRecord']);
});
