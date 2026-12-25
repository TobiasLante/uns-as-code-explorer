// MCP oracle 0.2.21 F13 "a site-stamped record counts for its machine by reference" (opt-b3, 19.11.2026) — written BEFORE the code; never edit
// it to make it pass. Live (opt-81, checked on the .99 hub 19.11.): every business record's envelope element_id is the SITE (factory.werk1) —
// intended, strictly ISA-95: confirmations, orders and inspection lots declare no equipment edge; their machine_ref is refOnly → Machine.
// The J5 rule (0.7.2-j: an envelope element_id decides, "the site joins it nowhere") then dropped them for every machine. opt-81 decision:
// „an envelope element that is not a machine (it has parts / is the site) does not decide. The record then counts for the machine through
// its declared value reference (refOnly → Machine), i.e. as byReference (field, target), not as related/joined … no field names in the code.
// joined_records(sgm-15) should show the BDE confirmations as byReference with a count.“
//   J1 site-stamped envelopes: joinedRecords(machine).byReference has the confirmations' profile with field, target "Machine" and the count of
//      the machine's records (the records whose refOnly field names it); they are not in groups
//   J2 a record whose envelope is the machine itself still joins in groups, how "element" (J5 kept for a machine)
//   J3 a claim "matched by value (<field> → Machine, a declared reference), no graph path", basis reference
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
import { createUnsContext } from '../src/index.ts';
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
const REF: ModelRef = { branch: BR, commit: '9bc9622', standard: '7.4.0' };
let dir = '';
let model: Model;
let lines: { subject: string; time: string; data: string }[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f13-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
});
after(() => rmSync(dir, { recursive: true, force: true }));
/** the recording with every business envelope stamped as live: the site; `machine` (one record id) stamped with a machine element instead */
function ctxWith(machine?: { id: string; elementId: string }) {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) {
    let data = r.data;
    if (r.subject.startsWith('business.')) { const j = JSON.parse(data); j.element_id = machine !== undefined && j.id === machine.id ? machine.elementId : 'factory.werk1'; data = JSON.stringify(j); }
    s.ingest({ topic: r.subject, payload: new TextEncoder().encode(data), receivedAt: Date.parse(r.time) });
  }
  return createUnsContext(s, REF);
}
const bde = () => lines.filter((r) => r.subject.includes('.BdeConfirmation.')).map((r) => JSON.parse(r.data) as { id: string; data: Record<string, unknown> });
type JR = { elementId: string; groups: { profileId: string; count: number }[]; byReference?: { profileId: string; field: string; target: string; count: number }[] };

test('J1 J3 site-stamped confirmations count for their machine by reference', () => {
  const ctx = ctxWith();
  const ids = new Set(bde().filter((r) => r.data['machine_ref'] === 'sgm-15').map((r) => r.id));
  assert.ok(ids.size > 0);
  const a = ctx.joinedRecords('sgm-15', { limit: 5 });
  const j = a.result as JR;
  const ref = (j.byReference ?? []).find((g) => /Bde|Confirmation/i.test(g.profileId));
  assert.ok(ref, JSON.stringify(j.byReference));
  assert.equal(ref!.target, 'Machine');
  assert.equal(typeof ref!.field, 'string');
  assert.equal(ref!.count, ids.size);
  assert.ok(!j.groups.some((g) => g.profileId === ref!.profileId), 'not joined');
  assert.ok(a.claims.some((c) => c.basis === 'reference' && /matched by value/i.test(c.statement) && /no graph path/i.test(c.statement)), JSON.stringify(a.claims).slice(0, 500));
});

test('J2 an envelope that is the machine still joins (element)', () => {
  const one = bde().find((r) => r.data['machine_ref'] === 'sgm-15')!;
  const eid = (createUnsContext((() => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; })(), REF).resolveName('sgm-15').result as { elementId: string }).elementId;
  const j = ctxWith({ id: one.id, elementId: eid }).joinedRecords('sgm-15', { limit: 50 }).result as Omit<JR, 'groups'> & { groups: { profileId: string; records: { id: string; how: string }[] }[] };
  const hit = j.groups.flatMap((g) => g.records).find((r) => r.id === one.id);
  assert.equal(hit?.how, 'element');
});
