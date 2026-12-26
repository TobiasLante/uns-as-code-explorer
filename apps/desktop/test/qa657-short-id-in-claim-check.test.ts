// #657 (nightly 26.12.2026): the answer named the order in full and its job order as "…202612251415.10". The evaluation took the short form as
// stated, the claim check beside it counted the job order as not named: one rule for both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimCheck, idStated } from '../src/main/export-lane.ts';

const ORDER = 'INHOUSE-PLN-MTS-V4141300023-202612251415', JOB = `${ORDER}.10`;
const entry = (type: string, id: string) => ({ informationObjectType: type, object: { class: type, id } });
const rec = (...entries: ReturnType<typeof entry>[]) => ({ anchor: { id: 'CH-sgm-006-2026122514-001' }, entries });
const check = (text: string, r: Record<string, unknown>) => claimCheck(text, r, async () => false);

test('#657 an ID written by its end, its stem in full beside it, is named', async () => {
  const text = `It is of in-house order ${ORDER}, operation 10, job order …202612251415.10.`;
  assert.equal(idStated(text, JOB), true);
  const c = await check(text, rec(entry('Operations Request', ORDER), entry('Job Order', JOB)));
  assert.deepEqual(c.missed, { 'Operations Request': { missed: 0, of: 1 }, 'Job Order': { missed: 0, of: 1 } });
  assert.deepEqual(c.proven, [ORDER, JOB]);
  assert.deepEqual(c.unknown, []);
});

test('#657 an order is not named by its job order alone, nor a job order by its order', async () => {
  const both = rec(entry('Operations Request', ORDER), entry('Job Order', JOB));
  assert.deepEqual((await check(`Job order ${JOB}.`, both)).missed, { 'Operations Request': { missed: 1, of: 1 }, 'Job Order': { missed: 0, of: 1 } });
  assert.deepEqual((await check(`Order ${ORDER}.`, both)).missed, { 'Operations Request': { missed: 0, of: 1 }, 'Job Order': { missed: 1, of: 1 } });
});

test('#657 a short form that fits several IDs names none of them', async () => {
  const lots = rec(...[1, 2, 3].map((d) => entry('Test Result', `QMLOT-A-sgm-0${d}-20261225T1947`)));
  assert.deepEqual((await check('Results QMLOT-A-…T1947 are fine.', lots)).missed, { 'Test Result': { missed: 3, of: 3 } });
  assert.deepEqual((await check('Result QMLOT-A-sgm-02-…T1947 is fine.', lots)).missed, { 'Test Result': { missed: 2, of: 3 } });
});

test('#657 a record of 30,000 IDs and an answer full of short forms are checked at once', async () => {
  const big = rec(...Array.from({ length: 30000 }, (_, i) => entry('Test Result', `QMLOT-A-sgm-06-${100000 + i}`)));
  const text = Array.from({ length: 20 }, (_, i) => `QMLOT-A-…-${100000 + i}, …${100300 + i}`).join('; ');
  const t = performance.now();
  await check(text, big);
  assert.ok(performance.now() - t < 1500, `${Math.round(performance.now() - t)} ms`);
});
