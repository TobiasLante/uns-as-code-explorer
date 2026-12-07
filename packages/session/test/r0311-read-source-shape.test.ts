// 0.3.1 (QA review on fix/030-031-review 2a2a457, morning report on the live demo broker): the export side said "the output confirmations
// are stored as packed records that cannot be totalled per shift". The report's period is read with readSource; it gave each record's whole
// message (the envelope { data, delivery, entity, eventType, … }) where the session's records hold the envelope's data, so the confirmations'
// file got a column "data" with JSON in it. Written BEFORE the code; never edit it to make it pass.
//   S1 readSource gives a record's data as the session's records hold it: the envelope's data object
//   S2 a message without a data object is no record (as the session's record index has it): not given
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector, ConnectorInfo } from '@uns-explorer/connector-api';
import type { Message } from '@uns-explorer/core';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-read-source-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
const SUBJ = 'business.factory.werk1.BdeConfirmation.erp-bde-confirmations.created.';

test('S1 S2 the period\'s records have the session\'s shape', async () => {
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll() { /* nothing live */ },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 0 } }),
    async close() { /* stand-in */ },
    async readNewest(_filter: string, o?: { from?: number; deliver?: (m: Message) => void }) {
      o?.deliver?.({ topic: `${SUBJ}BDE-1`, payload: enc({ data: { confirmation_no: 'BDE-1', good_qty: 12, scrap_qty: 1 }, delivery: 'transactional', entity: 'BdeConfirmation', eventType: 'created', id: 'BDE-1' }), receivedAt: 5 });
      o?.deliver?.({ topic: `${SUBJ}BDE-2`, payload: enc({ delivery: 'transactional', entity: 'BdeConfirmation', eventType: 'created', id: 'BDE-2' }), receivedAt: 6 });
      return { subjects: 2, read: 2, complete: true };
    },
  };
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  const got: { id: string; data: unknown }[] = [];
  const r = await s.readSource!('erp-bde-confirmations', { from: 0 }, (x) => got.push({ id: x.id, data: x.data }));
  assert.ok(r !== undefined, 'the source is read');
  assert.deepEqual(got, [{ id: 'BDE-1', data: { confirmation_no: 'BDE-1', good_qty: 12, scrap_qty: 1 } }]);
  await s.stop();
});
