// MCP oracle 0.2.21 F16 "with the model never less than without" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19./20.11.2026 (test rounds of the six Claude-for-Manufacturing questions): „Wo keine Kante existiert, trotzdem über den Wert
// abgleichen, das als solches kennzeichnen und die Liste ausgeben, nicht nur die Anzahl. Die Seite mit Modell darf nie weniger zeigen als die
// ohne.“ · „Der Erstellzeitpunkt des Loses kommt nicht zurück, obwohl er in der Quelle steht.“ · „Was die Seite mit Modell übersieht:
// ftlinx-01 … Ein Gerät schickt Signale, und das Modell kennt es nicht. Genau das müsste das Modell als Erstes melden.“
//   L1 order_context: byReference and byValue carry the keys (ids) of the records, not only the count (at most 500, more counted)
//   L2 joined_records: byReference carries the keys too
//   D1 follow: every step carries the record's fields (data) — e.g. a lot's created_at
//   G1 modelGaps(): the app's gaps (the Gaps tab) for Claude; topics the model does not know grouped by their reason (one line per device,
//      with the count); each gap's items at most 100, more counted; without the app's gaps an unknown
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
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f16-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
});
after(() => rmSync(dir, { recursive: true, force: true }));
type Opts = Parameters<typeof createUnsContext>[2];
function ctx(o: Opts = {}) {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  return createUnsContext(s, REF, o);
}
const ids = (cls: string) => new Set(lines.filter((r) => r.subject.includes(`.${cls}.`)).map((r) => JSON.parse(r.data) as { id: string; data: Record<string, unknown> }).filter((r) => Object.values(r.data).includes(O)).map((r) => r.id));

test('L1 order_context: the keys, not only the count', () => {
  const il = ctx().orderContext!(O).result!.inspectionLots as { byReference?: { count: number; ids: string[]; more?: number }; byValue?: { count: number; ids: string[]; more?: number } };
  const g = il.byReference ?? il.byValue;
  assert.ok(g, JSON.stringify(il).slice(0, 200));
  assert.ok(Array.isArray(g!.ids) && g!.ids.length === Math.min(g!.count, 500), `${g!.ids?.length} of ${g!.count}`);
  assert.equal((g!.more ?? 0) + g!.ids.length, g!.count);
  const want = ids('InspectionLot');
  assert.ok(g!.ids.every((x) => want.has(x)), 'every key a lot that names the order');
});

test('L2 joined_records byReference: the keys', () => {
  const j = ctx().joinedRecords('sgm-06', { limit: 5 }).result as { byReference?: { profileId: string; count: number; ids: string[]; more?: number }[] };
  const g = (j.byReference ?? [])[0];
  assert.ok(g, JSON.stringify(j).slice(0, 300));
  assert.equal(g!.ids.length + (g!.more ?? 0), g!.count);
});

test('D1 follow: the record\'s fields', () => {
  const lot = lines.find((r) => r.subject.includes('.MaterialLot.'))!;
  const id = (JSON.parse(lot.data) as { id: string }).id;
  const f = ctx().follow('', id, 1);
  const start = (f.result ?? []).find((x) => x.id === id) as { data?: Record<string, unknown> } | undefined;
  assert.ok(start?.data !== undefined, JSON.stringify(f.result).slice(0, 300));
  assert.equal(start!.data!['created_at'], (JSON.parse(lot.data) as { data: Record<string, unknown> }).data['created_at']);
});

test('G1 the gaps for Claude, the unknown devices grouped', async () => {
  const items = [...Array.from({ length: 3 }, (_, i) => `factory.werk1.x.ftlinx-01.Gateway.event.a${i} — no instance ftlinx-01 in site werk1`), 'factory.werk1.y.zz-9.M.event.b — no instance zz-9 in site werk1',
    ...Array.from({ length: 150 }, (_, i) => `factory.werk1.q.m${i}.M.event.c — no instance m${i} in site werk1`)];
  const port = async () => [{ kind: 'unknown-topics', severity: 'mismatch', title: `${items.length} topics the model does not know`, evidence: ['broker topics', 'git next'], items },
    { kind: 'silent-machines', severity: 'break', title: '1 machine sends nothing', evidence: ['git next'], items: ['sgm-09'] }];
  const a = await ctx({ gaps: port } as Opts).modelGaps!();
  const r = a.result as { gaps: { kind: string; items: string[]; more?: number }[] };
  const u = r.gaps.find((g) => g.kind === 'unknown-topics')!;
  assert.ok(u.items.some((x) => /ftlinx-01/.test(x) && /\b3\b/.test(x)), u.items.slice(0, 3).join(' | '));
  assert.ok(u.items.length <= 100 && (u.more ?? 0) + u.items.length === 152, `${u.items.length} + ${u.more}`);
  assert.ok(r.gaps.some((g) => g.kind === 'silent-machines'));
  const none = await ctx().modelGaps!();
  assert.ok(none.unknown.length > 0);
});
