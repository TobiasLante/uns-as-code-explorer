// 0.3.0 (QA compare stage, release 0.2.24, 27.11.2026: while Compare answered, the main process stalled 1–5 s in nearly every 10 s window,
// worst 44 s): the plant lane's MCP tools run in the app's process over the session's ~300 k records while the broker keeps sending. Every
// record that came in threw the sorted record view away — the next tool call sorted every record anew — and order_context looked each of
// its steps up with a copy and a scan of all records. Here: the recorded plant plus 100 k confirmations, a record from the broker every
// 20 ms, and the plant lane asking order_context and follow as an 8D does (an order of ~2,900 linked records): the longest stall stays
// under the QA stage's limit of 1 s, and the middle order_context call under 500 ms (before: 2.4–5 s each, measured).
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { createUnsContext } from '@uns-explorer/mcp';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
const CO = 'CO-2026-11-07-022600-3200';
const FILL = 100_000;
let dir = '';
let s: Session;
const enc = new TextEncoder();
const t0 = Date.parse('2026-11-17T00:00:00Z');
// a confirmation of another order, as the broker sends one
const bde = (i: number) => {
  const id = `BDE-FILL-${String(i).padStart(7, '0')}`;
  const data = { confirmation_no: id, production_order_no: `CO-FILL-${i % 5000}`, machine_ref: `sgm-0${i % 9}`, good_qty: i % 40, scrap_qty: i % 3, shift: 'FS', actual_start_time: new Date(t0 + i * 1000).toISOString() };
  return { topic: `business.factory.werk1.BdeConfirmation.erp-bde-confirmations.created.${id}`, payload: enc.encode(JSON.stringify({ data, entity: 'BdeConfirmation', eventType: 'created', id })), receivedAt: t0 + i * 1000 };
};

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-r030-stall-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  const model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; time: string; data: string };
    s.ingest({ topic: r.subject, payload: enc.encode(r.data), receivedAt: Date.parse(r.time) });
  }
  for (let i = 0; i < FILL; i++) s.ingest(bde(i));
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('A1 the plant lane asks while the broker sends: order_context and follow over 100 k records, longest stall < 1 s', async () => {
  const ctx = createUnsContext(s, { branch: BR, commit: '9bc9622', standard: '7.4.0' });
  assert.ok((s.records()?.all().length ?? 0) > FILL);
  let n = FILL;
  const broker = setInterval(() => s.ingest(bde(n++)), 20);
  let max = 0, last = Date.now();
  const took: number[] = [];
  const tick = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
  try {
    for (let k = 0; k < 8; k++) {
      await new Promise((r) => setTimeout(r, 60));
      const t0 = performance.now();
      const oc = ctx.orderContext!(CO);
      took.push(performance.now() - t0);
      assert.ok(oc.result !== undefined, JSON.stringify(oc.unknown));
      await new Promise((r) => setTimeout(r, 60));
      ctx.follow('', CO, 0);
    }
  } finally { clearInterval(broker); clearInterval(tick); }
  const mid = [...took].sort((a, b) => a - b)[Math.floor(took.length / 2)]!;
  assert.ok(mid < 500, `order_context took ${took.map(Math.round).join(', ')} ms`);
  assert.ok(max < 1000, `longest stall ${max} ms`);
});
