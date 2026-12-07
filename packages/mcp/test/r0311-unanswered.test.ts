// 0.3.1 (QA review on fix/030-031-review 2a2a457): a query UNS-as-Code did not answer in time is a busy hub, not a missing UNSaC — the work
// record, the signals and the window query say so in a person's words. Written BEFORE the code; never edit it to make it pass.
//   U1 work record: timedOut → "UNS-as-Code did not answer the work record query in time", never "not available on this broker"
//   U2 work record: no responder → "not available on this broker" as before
//   U3 window query: timedOut → "did not answer in time" with the advice to ask a smaller window
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUnsContext } from '../src/tools.ts';

const REF = { branch: 'next', commit: 'abc1234', standard: '7.0.0' };
const busy = { unavailable: 'no answer within 125 s', timedOut: true };
const req = { spec: 'ncr-lot', anchor: { type: 'InspectionLot', id: 'QMLOT-1' } };

test('U1 a work record UNS-as-Code did not answer in time', async () => {
  const ctx = createUnsContext({} as never, REF, { record: async () => busy });
  const a = await ctx.workRecord!(req);
  assert.equal(a.result, undefined);
  const why = a.unknown.map((u) => u.reason).join('; ');
  assert.match(why, /UNS-as-Code did not answer the work record query in time \(no answer within 125 s\)/, why);
  assert.doesNotMatch(why, /not available on this broker/, why);
});

test('U2 a broker without UNSaC', async () => {
  const ctx = createUnsContext({} as never, REF, { record: async () => ({ unavailable: 'no responder on unsac.query.record' }) });
  const why = (await ctx.workRecord!(req)).unknown.map((u) => u.reason).join('; ');
  assert.match(why, /the work record query is not available on this broker \(no responder on unsac\.query\.record\)/, why);
});

test('U3 a window query UNS-as-Code did not answer in time', async () => {
  const ctx = createUnsContext({} as never, REF, { window: async () => busy });
  const a = await ctx.windowQuery!({ class: 'BdeConfirmation', from: '2026-11-30T00:00:00Z', to: '2026-12-01T00:00:00Z', sum: ['good_qty'] });
  const why = a.unknown.map((u) => u.reason).join('; ');
  assert.match(why, /did not answer in time/, why);
  assert.match(why, /smaller window/, why);
  assert.doesNotMatch(why, /not available on this broker/, why);
});
