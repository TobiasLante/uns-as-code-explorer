// MCP oracle 0.2.21 F17 "the order's responses summed and counted, from the model" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it
// to make it pass. Baseline run 20.11. (8D, same data): the side without context counted „50× cavity-defect" scrap and summed the good
// quantity from the BDE export by grep; the side with the model had the graph path but no sums, no reasons. Owner: „Die Seite mit Modell darf
// nie weniger zeigen als die ohne.“ No field name in the code: what is a count is the profile's unit (UN/ECE C62), what is a reason is the
// profile's code list (enum) — core 6.5.0 declares both (opt-81, tonight); here the loaded core 6.4.0 is given them as 6.5.0 will.
//   O1 order_context.responses: per class of the records that respond to the order (RESPONDS_TO), the count, the count per machine (the
//      machine the record names, resolved by the model), the sums of every attribute with a count unit, the code-list counts, the keys
//   O2 relatedLots / materialLots: the keys too (not only counts)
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
const O = 'CO-2026-11-07-022600-3200';
let dir = '';
let model: Model;
let lines: { subject: string; time: string; data: string }[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f17-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  // core 6.5.0 as opt-81 declares it tonight: piece quantities with unit C62, the scrap reason as a code list (its values from the data)
  const bde = model.profiles.find((p) => p.profileId === 'SMProfile-BdeConfirmation')!;
  for (const p of bde.properties) if (['good_qty', 'scrap_qty', 'rework_qty'].includes(p.name)) p['unit'] = 'C62';
  lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const reasons = [...new Set(lines.filter((l) => l.subject.includes('.BdeConfirmation.')).map((l) => (JSON.parse(l.data) as { data: Record<string, unknown> }).data['scrap_reason']).filter((v): v is string => typeof v === 'string' && v !== ''))];
  const sr = bde.properties.find((p) => p.name === 'scrap_reason')!;
  if (reasons.length > 0) sr['enum'] = reasons;
});
after(() => rmSync(dir, { recursive: true, force: true }));
function ctx() {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  return createUnsContext(s, REF);
}
type Resp = { label: string; count: number; byMachine: Record<string, number>; sums: Record<string, number>; values: Record<string, Record<string, number>>; ids: string[]; more?: number };

test('O1 the responses: per machine, summed by count unit, code lists, keys', () => {
  const r = ctx().orderContext!(O).result as unknown as { responses?: Resp[] };
  const bde = (r.responses ?? []).find((x) => x.label === 'BdeConfirmation');
  assert.ok(bde, JSON.stringify(r.responses ?? []).slice(0, 300));
  const recs = new Map(lines.filter((l) => l.subject.includes('.BdeConfirmation.')).map((l) => { const j = JSON.parse(l.data) as { id: string; data: Record<string, unknown> }; return [j.id, j.data] as const; }));
  const mine = [...recs.values()].filter((d) => d['production_order_no'] === O);
  assert.equal(bde!.count, mine.length);
  assert.equal(bde!.sums['good_qty'], mine.reduce((a, d) => a + Number(d['good_qty'] ?? 0), 0));
  assert.equal(bde!.sums['scrap_qty'], mine.reduce((a, d) => a + Number(d['scrap_qty'] ?? 0), 0));
  assert.ok(!('cycle_time_actual_sec' in bde!.sums) && !('labor_min' in bde!.sums), 'only count units are summed');
  const machines = Object.keys(bde!.byMachine);
  assert.ok(machines.length > 1 && machines.every((m) => /^sgm-\d+$/.test(m)), machines.join(','));
  assert.equal(Object.values(bde!.byMachine).reduce((a, b) => a + b, 0), mine.length);
  assert.equal(bde!.ids.length + (bde!.more ?? 0), mine.length);
});

test('O2 lots by key', () => {
  const r = ctx().orderContext!(O).result as unknown as { materialLots: { count: number; ids?: string[]; more?: number } };
  assert.equal((r.materialLots.ids?.length ?? 0) + (r.materialLots.more ?? 0), r.materialLots.count);
});
