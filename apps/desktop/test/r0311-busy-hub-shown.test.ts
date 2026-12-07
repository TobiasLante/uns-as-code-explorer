// 0.3.1 (QA review on fix/030-031-review 2a2a457, live demo broker): with a busy hub the NCR evaluation stayed at "asking UNS-as-Code for it
// again" for good although the app had already said that no record came; the preparation line showed the connector's text. Written BEFORE
// the code; never edit it to make it pass.
//   B1 the page keeps asking while the app asks the record again (checking), also after two minutes; once the app has said why, it stops
//   B2 the preparation line says a busy hub in a person's words and that the record is asked again
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForCheck } from '../src/renderer/stage.ts';
import { recordStepDetail } from '../src/main/handlers.ts';

test('B1 the page waits as long as the record is asked again', () => {
  const ended = 1_000_000;
  const later = ended + 5 * 60_000;
  assert.equal(waitForCheck({ checking: true }, ended, later), true, 'still asking after five minutes');
  assert.equal(waitForCheck({ checking: false, claimsNote: 'No work record to check the answers against: …' }, ended, later), false);
  assert.equal(waitForCheck({ inputs: { record: {} } as never }, ended, ended + 10_000), true, 'a record in hand: the check comes');
  assert.equal(waitForCheck({ inputs: { record: {} } as never }, ended, ended + 121_000), false, 'not for ever without checking');
});

test('B2 the preparation line on a busy hub', () => {
  const d = recordStepDetail('UNS-as-Code did not answer the work record query in time (no answer within 125 s) — the hub was busy');
  assert.equal(d, 'not built yet: UNS-as-Code did not answer in time — asked again once both answers are in');
  assert.doesNotMatch(d, /unsac\.query|not available on this broker/);
  assert.equal(recordStepDetail('UNSaC refused the work record query: unknown spec'), 'not built: UNSaC refused the work record query: unknown spec');
});
