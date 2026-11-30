// 0.3.0 (QA journey on v0.3.0-rc4, live demo broker: the main process froze 23,975 ms right when question 6 — "Machine rockwell-01 has
// stopped (status IDLE). Diagnose it" — ended; its work record had 7,577 entries). Reproduced on the live broker (smoke/answer-check-probe.ts,
// rockwell-01, 9,081 entries): the answer check that runs in the main process once both answers are done — factCheck against the work record
// — held the loop 26.1 s for the first answer, 10.0 s for the second. Profile of that stretch: resolve0 7.5 s self, identityOf 7.0 s, the
// candidate scan of resolveName (one RegExp per instance) 6.9 s. factCheck asks the model's name table (resolve_name, as machineOf) for every
// text value of every entry — confirmation numbers, order numbers, times: ~100 k distinct names that are no machine — and each of them walked
// every instance's identity (its files and sources) and built a RegExp per instance.
// Here the same in synthetic form: the model's instances, a breakdown record of ~9,000 confirmations that name the machine through a link
// field (machine_ref) with a dozen distinct values each, both answers checked as startRun does. The check stays far under the QA limit of 1 s
// (T1), and the names resolve as before — a machine under every name, a name that is none with its candidate (T2); elementOf, the lookup
// the check uses, gives resolve_name's element_id for each.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { identityOf } from '@uns-explorer/views';
import { loadModel, openRepo } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createUnsContext } from '@uns-explorer/mcp';
import type { UnsContext } from '@uns-explorer/mcp';
import { createSession } from '@uns-explorer/session';
import { claimCheck, factCheck } from '../src/main/export-lane.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
let dir = '';
let model: Model;
let ctx: UnsContext;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-r030-check-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch(BR))!);
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  ctx = createUnsContext(s, { branch: BR, commit: '9bc9622', standard: '' });
});
after(() => rmSync(dir, { recursive: true, force: true }));

const t0 = Date.parse('2026-11-12T00:00:00Z');
const iso = (i: number) => new Date(t0 + i * 37_000).toISOString();
// the breakdown record of sgm-001 (sgm-01 in the ERP) as UNSaC gives it: ~9,000 confirmations, each with its own numbers and times
function record(): Record<string, unknown> {
  const entries: unknown[] = [{ informationObjectType: 'Equipment', object: { class: 'InjectionMoldingMachine', sourceId: 'model', id: 'sgm-001' }, path: [], data: { id: 'sgm-001' } }];
  const p = (to: string, relationship: string) => [{ from: 'Machine', to, relationship, direction: 'in', proven: true }];
  for (let i = 0; i < 9000; i++) {
    const order = `CO-2026-11-${String(1 + (i % 28)).padStart(2, '0')}-${120000 + i}-${4000 + (i % 977)}`;
    entries.push({ informationObjectType: 'BdeConfirmation', isa95InformationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: `BDE-2026-11-09-${7100000 + i}` }, path: p('BdeConfirmation', 'ACTUAL_EQUIPMENT'),
      data: { confirmation_no: `BDE-2026-11-09-${7100000 + i}`, production_order_no: order, job_order_no: `${order}.${10 * (1 + (i % 9))}`, article_ref: `_V4_14-${String(i % 500).padStart(4, '0')}-001`, machine_ref: 'sgm-01',
        actual_start_time: iso(i), actual_end_time: iso(i + 1), updated_at: iso(i + 2), shift: ['FS', 'SS', 'NS'][i % 3], good_qty: i % 40, scrap_qty: i % 3, rework_qty: 0, cycle_time_actual_sec: 38, operation_no: 10 * (1 + (i % 9)), status: 'CONFIRMED' } });
  }
  for (let i = 0; i < 90; i++) entries.push({ informationObjectType: 'JobOrder', object: { class: 'JobOrder', sourceId: 'erp-job-orders', id: `JO-${i}` }, path: p('JobOrder', 'REQUIRES_EQUIPMENT'), data: { job_order_no: `JO-${i}`, machine_ref: 'sgm-01', start_planned: iso(i), end_planned: iso(i + 9), status: 'RELEASED' } });
  return { workRecordSpecificationID: 'breakdown', anchor: { type: 'Machine', id: 'sgm-001' }, entries, counts: { BdeConfirmation: 9000, JobOrder: 90 }, complete: true };
}

test('T1 the answer check of a breakdown with ~9,000 confirmations (both answers, factCheck and claimCheck with the MCP context\'s elementOf) holds the app far under 1 s', async (t) => {
  const rec = record();
  // as startRun: the machine of a value is the context's elementOf (resolve_name's element_id, no answer made per value)
  const machineOf = (raw: string) => ctx.elementOf(raw);
  const anchorEl = machineOf('sgm-001');
  assert.ok(anchorEl !== undefined && machineOf('sgm-01') === anchorEl, 'sgm-01 is sgm-001 in the model');
  const exists = async (id: string): Promise<boolean | 'anchor'> => { const el = machineOf(id); return el !== undefined ? (el === anchorEl ? 'anchor' : true) : false; };
  const text = 'sgm-01 stopped (IDLE) after BDE-2026-11-09-7108999; its last order CO-2026-11-12-128999-4206, 1,971 good parts. sgm-04 and cnc-03 ran normally.';
  const rows: string[] = [];
  let worst = 0;
  for (const lane of ['plain', 'plant']) {
    // as startRun: claimCheck (async, its exists asked one by one) and factCheck (one synchronous pass) per answer
    let s = performance.now();
    await claimCheck(text, rec, exists);
    const claim = performance.now() - s;
    s = performance.now();
    const fc = factCheck(text, rec, machineOf);
    const fact = performance.now() - s;
    rows.push(`${lane}: claimCheck ${Math.round(claim)} ms, factCheck ${Math.round(fact)} ms (${fc.facts.map((f) => `${f.label} ${f.expect} ${f.hit}`).join('; ')})`);
    worst = Math.max(worst, fact);
    // the newest confirmation that names the machine is the last order — the same answer as before
    assert.deepEqual(fc.facts, [{ label: 'its last order', expect: 'CO-2026-11-12-128999-4206', hit: true }], rows.join('\n'));
  }
  t.diagnostic(rows.join('\n'));
  assert.ok(worst < 300, rows.join('\n'));
});

test('T2 resolve_name answers as before: every name the model gives a machine resolves to it, a name that is none is said with its candidate', () => {
  const site = model.sites.find((x) => x.name === 'werk1')!;
  let names = 0;
  for (const inst of site.instances) {
    for (const n of identityOf(model, 'werk1', inst).identity) {
      const a = ctx.resolveName(n.name);
      // a name several machines share is refused naming them; a mirror stands for its machine — otherwise the instance itself
      if (a.result === undefined) { assert.ok(a.unknown.some((u) => /names \d+ machines/.test(u.reason)), `${n.name}: ${JSON.stringify(a.unknown)}`); continue; }
      names++;
      assert.equal(typeof a.result.elementId, 'string');
      assert.equal(ctx.elementOf(n.name), a.result.elementId, `${n.name}: elementOf is resolve_name's element_id`);
    }
  }
  assert.ok(names > site.instances.length, `${names} names resolved`);
  assert.equal(ctx.resolveName('sgm-04').result?.id, 'sgm-004');
  assert.equal(ctx.resolveName('BDE-2026-11-09-7100001').result, undefined);
  assert.equal(ctx.elementOf('BDE-2026-11-09-7100001'), undefined);
  assert.match(ctx.resolveName('BDE-2026-11-09-7100001').unknown[0]!.reason, /no instance id, code, ERP name, alias or OPC UA name of site werk1 is "BDE-2026-11-09-7100001"/);
});
