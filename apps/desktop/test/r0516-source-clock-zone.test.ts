// Issue #516: the Source clocks table named a source's timezone "UTC" whenever all its time values carried any zone designator, also a
// non-UTC offset such as +01:00. UTC may only be named where every zoned value ends in Z or a zero offset.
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
import { cfmBridgeFiles } from '../src/main/cfm-bridge.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-source-clock-'));
  const m = join(dir, 'model');
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(m), (await openRepo(m).branch('fixture-core650-ac14f6a'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

async function zoneCell(time: string): Promise<string> {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  const id = 'BDE-ZONE-1';
  s.ingest({ topic: `business.factory.werk1.BdeConfirmation.erp-bde-confirmations.created.${id}`, payload: new TextEncoder().encode(JSON.stringify({ id, element_id: 'factory.werk1', data: { confirmation_no: id, actual_end_time: time } })), receivedAt: Date.now() });
  const b = await cfmBridgeFiles(s, model, 'werk1', () => undefined);
  const text = b.files.find((f) => f.name === 'plant-context.md')!.text;
  const row = text.split('\n').find((l) => l.startsWith('| erp-bde-confirmations |'));
  assert.ok(row !== undefined, text);
  return row.split('|')[2]!.trim();
}

test('a +01:00 source is not named UTC', async () => {
  assert.notEqual(await zoneCell('2026-11-20T10:00:00+01:00'), 'UTC');
});
test('Z and a zero offset are UTC', async () => {
  assert.equal(await zoneCell('2026-11-20T10:00:00Z'), 'UTC');
  assert.equal(await zoneCell('2026-11-20T10:00:00+00:00'), 'UTC');
});
