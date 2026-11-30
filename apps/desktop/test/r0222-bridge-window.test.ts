// Desktop oracle 0.2.22 V "the engine's output comes from UNSaC's window query" (opt-b3, 20.11.2026) — written BEFORE the code; never edit
// it to make it pass. Owner 20.11. ~14:00Z: „ich will kein workaroud sondern etwas robustes finktioerendes für alle frage die da kommen
// kömnen“ + decision „Yes, build it that way“: window figures are summed in UNSaC central where the data is (opt-81 0.7.7,
// unsac.query.window); the Explorer fetches the result. The bridge's summed spec (uns-output.csv: grain + sum in cfm-bridge.json) asks it:
//   V1 the request: class = the spec's class; sum = the attributes of the summed columns; groupBy = the attributes of the other columns,
//      the @date column as "@day:<attr>", and the machine join fields of the class's sources (the model's); from = midnight of the day
//      before, in the site's time zone (the Site instance's timeZone, else UTC); to = now
//   V2 one row per group: the key's values in their columns, the sums in the summed columns, asset_id = the machine the key names,
//      resolved by the model
//   V3 the session's raw records are not summed (rows = groups)
//   V4 the notes say it was summed by UNSaC (the time attribute, the zone, scanned, complete) and carry the reply's notes
//   V5 the window query not available: the session's rows as before, a note that says so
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
import type { Session } from '@uns-explorer/session';
import { cfmBridgeFiles } from '../src/main/cfm-bridge.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core650-ac14f6a';
let dir = '';
let model: Model;
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-bridge-window-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; time: string; data: string };
    s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));
const rowsOf = (b: { files: { name: string; text: string }[] }) => { const t = b.files.find((f) => f.name === 'uns-output.csv')!.text.trim().split(/\r?\n/); const h = t[0]!.split(','); return t.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [h[i]!, v]))); };
const resolve = (name: string) => (name === 'sgm-04' ? 'factory.werk1.sgm.line-a.sgm-004' : undefined);
const GROUPS = [
  { key: { production_order_no: 'CO-1', article_ref: 'A-1', shift: 'FS', '@day:actual_end_time': '2026-11-19', machine_ref: 'sgm-04' }, count: 10, sums: { good_qty: { value: 900, unit: 'C62' }, scrap_qty: { value: 5, unit: 'C62' }, rework_qty: { value: 0, unit: 'C62' } } },
  { key: { production_order_no: 'CO-1', article_ref: 'A-1', shift: 'SS', '@day:actual_end_time': '2026-11-20', machine_ref: 'sgm-04' }, count: 4, sums: { good_qty: { value: 300, unit: 'C62' }, scrap_qty: { value: 1, unit: 'C62' }, rework_qty: { value: 2, unit: 'C62' } } },
];

test('V1 V2 V3 V4 the output from the window query', async () => {
  const site = model.sites.find((x) => x.name === 'werk1')!.instances.find((i) => i['equipmentLevel'] === 'Site')! as unknown as Record<string, unknown>;
  site['timeZone'] = 'Europe/Berlin';
  let asked: Record<string, unknown> | undefined;
  const t0 = Date.now();
  try {
    const b = await cfmBridgeFiles(s, model, 'werk1', resolve, undefined, async (req) => { asked = req; return { class: 'BdeConfirmation', from: req['from'], to: req['to'], time: 'actual_end_time', zone: 'Europe/Berlin', groups: GROUPS, complete: true, scanned: 14, ms: 30, notes: ['a note of UNSaC'] }; });
    // V1
    assert.equal(asked?.['class'], 'BdeConfirmation');
    assert.deepEqual([...(asked?.['sum'] as string[])].sort(), ['good_qty', 'rework_qty', 'scrap_qty']);
    const gb = asked?.['groupBy'] as string[];
    for (const g of ['production_order_no', 'shift', '@day:actual_end_time', 'article_ref', 'machine_ref']) assert.ok(gb.includes(g), `${g} in ${gb.join(' ')}`);
    const from = new Date(String(asked?.['from']));
    const berlin = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    assert.match(berlin(from), /, 00:00$/, berlin(from));
    assert.equal(berlin(from).slice(0, 10), berlin(new Date(t0 - 86400000)).slice(0, 10), 'midnight of the day before, in the site zone');
    assert.ok(Math.abs(Date.parse(String(asked?.['to'])) - t0) < 60000, 'to = now');
    // SPEC ADDITION (opt-b3, 20.11.2026, from opt-81's live example: without `time` UNSaC places a record by its envelope time): the window
    // is placed by the same attribute the days are bucketed by
    assert.equal(asked?.['time'], 'actual_end_time');
    // V2 V3
    const rows = rowsOf(b);
    assert.equal(rows.length, 2);
    const r1 = rows.find((r) => r['production_day'] === '2026-11-19')!;
    assert.equal(r1['work_order'], 'CO-1');
    assert.equal(r1['part_number'], 'A-1');
    assert.equal(r1['shift'], 'FS');
    assert.equal(Number(r1['qty_good']), 900);
    assert.equal(Number(r1['qty_scrap']), 5);
    assert.equal(r1['asset_id'], 'factory.werk1.sgm.line-a.sgm-004');
    // V4
    const n = b.notes.find((x) => x.includes('uns-output.csv') && /UNSaC/.test(x));
    assert.ok(n !== undefined, b.notes.join('\n'));
    for (const w of ['actual_end_time', 'Europe/Berlin', '14', 'complete']) assert.ok(n!.includes(w), `${w} in ${n}`);
    assert.ok(b.notes.some((x) => x.includes('a note of UNSaC')));
  } finally { delete site['timeZone']; }
});

test('V5 not available: the session rows, said so', async () => {
  const b = await cfmBridgeFiles(s, model, 'werk1', resolve, undefined, async () => ({ unavailable: 'no responder on unsac.query.window' }));
  assert.ok(rowsOf(b).length > 0);
  assert.ok(b.notes.some((x) => x.includes('uns-output.csv') && /not available/i.test(x) && /no responder/.test(x)), b.notes.join('\n'));
});

// V6/V7 paging (opt-81 20.11., contract: `limit` = page size, reply groupsTotal / page / next = a cursor id; the next page by { cursor }
// alone; an expired cursor → { error: "cursor expired" }) — written BEFORE the code:
//   V6 every page is fetched ({ cursor } and nothing else) until next is null; rows = all groups of all pages
//   V7 a cursor that expires mid-way: the whole request once again; when that fails too, no UNSaC rows (never a part of the groups) —
//      the session's rows and a note that names it
test('V6 all pages', async () => {
  const asked: Record<string, unknown>[] = [];
  const page = (i: number) => ({ class: 'BdeConfirmation', time: 'actual_end_time', zone: 'UTC', groups: [GROUPS[i]], groupsTotal: 2, page: { offset: i, count: 1 }, next: i === 0 ? 'c1' : null, complete: true, scanned: 14, notes: [] });
  const b = await cfmBridgeFiles(s, model, 'werk1', resolve, undefined, async (req) => { asked.push(req); return req['cursor'] === 'c1' ? page(1) : page(0); });
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1], { cursor: 'c1' });
  assert.equal(rowsOf(b).length, 2);
  assert.ok(b.notes.some((x) => /UNSaC/.test(x) && /2 groups/.test(x)), b.notes.join('\n'));
});

test('V7 an expired cursor: once again, then no part of the groups', async () => {
  let firsts = 0;
  const b = await cfmBridgeFiles(s, model, 'werk1', resolve, undefined, async (req) => {
    if (req['cursor'] !== undefined) return { error: 'cursor expired', why: `the cursor ${String(req['cursor'])} is unknown or older than 60 s — ask again` };
    firsts++;
    return { class: 'BdeConfirmation', groups: [GROUPS[0]], groupsTotal: 2, page: { offset: 0, count: 1 }, next: 'c1', complete: true, scanned: 14, notes: [] };
  });
  assert.equal(firsts, 2, 'the whole request once again');
  assert.ok(rowsOf(b).length > 0 && !rowsOf(b).some((r) => r['work_order'] === 'CO-1'), 'the session rows, not a part of the groups');
  assert.ok(b.notes.some((x) => x.includes('uns-output.csv') && /cursor expired/.test(x)), b.notes.join('\n'));
});
