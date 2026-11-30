// Desktop oracle 0.2.21 B6 "the bridge names the machine, not the site" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it
// pass. Found in a live run on the demo broker 19.11.2026 (README pictures): every row of uns-output.csv, uns-work-orders.csv and uns-plan.csv
// carried asset_id "factory.werk1" — the IT edge stamps the record's envelope element_id with the SITE where the record names no machine of
// its own in the envelope; the bridge took the envelope first, though the record names its machine (machine_ref sgm-15). The engine then
// said "the exports only carry the site, not a machine".
//   B6 with every business record's envelope element_id set to the site: the bridge's asset_id is the machine the record names (resolved by
//      the model), never the site; uns-assets.csv lists machines, not the site
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';


const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-bridge-site-'));
after(() => rmSync(dir, { recursive: true, force: true }));
// SPEC CHANGE (opt-b3, 20.11.2026, D — run 5 „124,337 good … 4.6 times all of 19 Nov“: a part of a day was reported as a day): the bridge
// reports whole days only. The recording holds 17.11. from 20:15Z; a zero confirmation at 00:00Z makes the session hold the day from its
// start, so the day is reported (summed and computed as before)
const dayStart = (rec: string): string => {
  const first = rec.trim().split('\n').map((l) => JSON.parse(l) as { subject: string; time: string; data: string }).find((r) => r.subject.includes('.BdeConfirmation.'))!;
  const env = JSON.parse(first.data) as { id: string; data: Record<string, unknown> };
  const id = 'BDE-DAYSTART-20261117';
  env.data = { ...env.data, confirmation_no: id, actual_end_time: '2026-11-17T00:00:00.000Z', good_qty: 0, scrap_qty: 0, rework_qty: 0 };
  return JSON.stringify({ ...first, subject: first.subject.split('.').slice(0, -1).concat(id).join('.'), data: JSON.stringify({ ...env, id }) });
};
type H = Record<string, (...a: unknown[]) => Promise<any>>;
async function lanes(edit: (envelope: Record<string, unknown>) => void, extra: { stream?: string; subject: string; time: string; data: string }[] = [], fx = { bundle: 'osf-schemas-core630-66e00d7.bundle', branch: 'fixture-core630-66e00d7' }): Promise<{ plain: string; plant: string; notes: string[] }> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const fake = join(dir, 'claude');
  // oracle fix before green (opt-b3): the stand-in for claude is written as a Node script (the sh printf quoting broke)
  writeFileSync(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:1,result:'ok'})+'\\n'));\n`);
  chmodSync(fake, 0o755);
  const work = join(dir, 'work');
  const h = createHandlers({ claude: { find: () => fake, spawn: (await import('node:child_process')).spawn, workDir: work } } as never) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', fx.bundle), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', fx.branch]);
  assert.equal((await h['useModel']!(d, fx.branch, 'werk1')).ok, true);
  const rec0 = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8');
  const lines = [...rec0.trim().split('\n'), dayStart(rec0), ...extra.map((x) => JSON.stringify(x))];
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; let data = r.data; if (r.subject.startsWith('business.')) { const env = JSON.parse(data) as Record<string, unknown>; edit(env); data = JSON.stringify(env); } return { topic: r.subject, payload: data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  await h['setClaudeContext']!(true);
  assert.equal((await h['compareStart']!('Write the morning report for site werk1')).ok, true);
  for (let i = 0; i < 50; i++) { const st = await h['compareState']!(); if (st && Object.values(st.lanes).every((l: any) => l.status === 'done')) break; await new Promise((r) => setTimeout(r, 100)); }
  const notesFile = join(work, 'lanes', 'plant', '.claude-lane', 'bridge-notes.txt');
  return { plain: join(work, 'lanes', 'plain'), plant: join(work, 'lanes', 'plant'), notes: existsSync(notesFile) ? readFileSync(notesFile, 'utf8').split('\n').filter(Boolean) : [] };
}

test('B6 the machine, not the site', async () => {
  const L = await lanes((env) => { env['element_id'] = 'factory.werk1'; });
  // SPEC CHANGE (opt-b3, 19.11.2026, B7): uns-output.csv is summed to the engine's grain — an order on several machines in one group has no
  // single asset there; the site must appear in neither file, the machines are listed in uns-assets.csv
  for (const f of ['uns-output.csv', 'uns-assets.csv']) {
    const rows = readFileSync(join(L.plant, f), 'utf8').trim().split(/\r?\n/);
    const i = rows[0]!.split(',').indexOf('asset_id');
    const ids = rows.slice(1).map((r) => r.split(',')[i]!).filter((x) => x !== '');
    assert.ok(f === 'uns-output.csv' || ids.length > 0, f);
    assert.ok(!ids.includes('factory.werk1'), `${f}: the site as asset`);
    assert.ok(ids.every((x) => /^factory\.werk1\.[^.]+\./.test(x)), `${f}: ${ids.slice(0, 3).join(' ')}`);
  }
});

// B7 (live run 19.11.2026, README picture: "the output file has many rows per order and shift; the tool treats them as duplicates and does
// not sum them"; render_short.py then failed on a field over the CSV limit — the engine's own list of the held-out rows): the engine reads
// production output at the grain work order × shift × production day (pulse_compute.py, Class 8 duplicate key). The bridge sums the
// confirmations to that grain, as declared in cfm-bridge.json (grain, sum) — no key twice, the totals kept, and the real engine holds no
// row out as a duplicate.
test('B7 output at the engine\'s grain: summed, no duplicate key', async () => {
  const L = await lanes(() => undefined);
  const rows = readFileSync(join(L.plant, 'uns-output.csv'), 'utf8').trim().split(/\r?\n/).map((r) => r.split(','));
  const h = rows[0]!;
  const ix = (c: string) => h.indexOf(c);
  const keys = rows.slice(1).map((r) => [r[ix('work_order')], r[ix('shift')], r[ix('production_day')]].join('|'));
  assert.equal(new Set(keys).size, keys.length, 'each work order × shift × day once');
  const sum = rows.slice(1).reduce((a, r) => a + Number(r[ix('qty_good')] || 0), 0);
  const recs = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { subject: string; data: string })
    .filter((r) => r.subject.includes('.BdeConfirmation.')).map((r) => JSON.parse(r.data) as { id: string; data: Record<string, unknown> });
  const byId = new Map(recs.map((r) => [r.id, Number(r.data['good_qty'] ?? 0)]));
  assert.equal(sum, [...byId.values()].reduce((a, b) => a + b, 0), 'the total of good parts kept');
  const out = join(dir, 'engine-out');
  try { execFileSync('python3', ['-I', join(root, 'vendor', 'claude-for-manufacturing', 'skills', 'morning-plant-pulse', 'scripts', 'pulse_compute.py'), '--exports', L.plant, '--out', out], { stdio: 'pipe' }); } catch { /* its own checks */ }
  const model = JSON.parse(readFileSync(join(out, 'pulse_model.json'), 'utf8')) as { data_problems?: { duplicates?: unknown[] } };
  assert.deepEqual(model.data_problems?.duplicates ?? [], [], 'no row held out as a duplicate');
});

// B8 (owner 19./20.11.2026: „Engine: Sie soll über die Sources des Modells lesen …“ · „Stillstand … aus den Statussignalen ableiten“ ·
// morning report: „Verluste in Geld: kein Satz“): two more files the engine reads, declared in cfm-bridge.json and checked against the model —
// uns-downtime.csv derived from the machine's run status (the property whose code list holds RUNNING: every stretch it is not RUNNING, the
// status as the reason; marked derived), uns-items.csv the articles with their cost (Article.cost_hk as std_cost, as the model names it).
// The real engine recognises both.
test('B8 downtime from the run status, articles with their cost', async () => {
  const t = Date.parse(JSON.parse(readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').at(-1)!).time);
  const iso = (ms: number) => new Date(ms).toISOString();
  const L = await lanes(() => undefined, [
    ...[['RUNNING', -240], ['STOPPED', -200], ['RUNNING', -170], ['IDLE', -100], ['RUNNING', -40]].map(([v, s]) => ({ stream: 'FACTORY_TRANSACTIONAL', time: iso(t + (s as number) * 1000),
      subject: 'factory.werk1.sgm.line-a.sgm-005.InjectionMoldingMachine.event.Act_Status_Machine', data: JSON.stringify({ attr: 'Act_Status_Machine', element_id: 'sgm-005', value: v }) })),
    { stream: 'BUSINESS', time: iso(t), subject: 'business.factory.werk1.Article.sim-v5-erp-articles.created._V4_TEST-1', data: JSON.stringify({ id: '_V4_TEST-1', entity: 'Article', data: { article_no: '_V4_TEST-1', name: 'test', unit: 'PCS', cost_hk: 2.5, currency: 'EUR' } }) },
  ]);
  const rows = (f: string) => readFileSync(join(L.plant, f), 'utf8').trim().split(/\r?\n/).map((r) => r.split(','));
  const dt = rows('uns-downtime.csv');
  const h = dt[0]!;
  for (const c of ['asset_id', 'started_at', 'ended_at', 'duration_minutes', 'reason_code']) assert.ok(h.includes(c), c);
  const mine = dt.slice(1).filter((r) => /sgm-005$/.test(r[h.indexOf('asset_id')]!));
  assert.deepEqual(mine.map((r) => [r[h.indexOf('reason_code')], r[h.indexOf('duration_minutes')]]), [['STOPPED', '0.5'], ['IDLE', '1']]);
  const it = rows('uns-items.csv');
  assert.ok(it[0]!.includes('part_number') && it[0]!.includes('std_cost'));
  assert.ok(it.slice(1).some((r) => r[it[0]!.indexOf('part_number')] === '_V4_TEST-1' && r[it[0]!.indexOf('std_cost')] === '2.5'));
  const out = join(dir, 'engine-out-b8');
  try { execFileSync('python3', ['-I', join(root, 'vendor', 'claude-for-manufacturing', 'skills', 'morning-plant-pulse', 'scripts', 'pulse_compute.py'), '--exports', L.plant, '--out', out], { stdio: 'pipe' }); } catch { /* its own checks */ }
  const used = readFileSync(join(out, 'pulse_model.json'), 'utf8');
  assert.ok(used.includes('uns-downtime.csv') && used.includes('uns-items.csv'), 'the engine read both');
});

// B9 (owner 19.11.2026: „Plan gegen Ist nur für das abgelaufene Zeitfenster rechnen.“): the plan the engine gets is the part due by now — an
// order not started yet is no plan row; a started one counts with the share of its planned quantity due by now (linear between its planned
// start and end); one whose planned end is missing or before its start counts in full, and the notes say so (declared in cfm-bridge.json)
test('B9 the plan due by now', async () => {
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const po = (id: string, start: number, end: number | undefined) => ({ stream: 'BUSINESS', time: iso(now - 60000), subject: `business.factory.werk1.ProductionOrder.erp-production-orders.created.${id}`,
    data: JSON.stringify({ id, entity: 'ProductionOrder', data: { production_order_no: id, article_ref: `A-${id}`, qty_planned: 400, planned_start_time: iso(start), ...(end !== undefined ? { planned_end_time: iso(end) } : {}), status: 'Running' } }) });
  const L = await lanes(() => undefined, [po('PO-RUN', now - 3600e3, now + 3 * 3600e3), po('PO-LATER', now + 3600e3, now + 5 * 3600e3), po('PO-BADEND', now - 3600e3, now - 7200e3)]);
  const rows = readFileSync(join(L.plant, 'uns-plan.csv'), 'utf8').trim().split(/\r?\n/).map((r) => r.split(','));
  const h = rows[0]!;
  const qty = (part: string) => rows.slice(1).filter((r) => r[h.indexOf('part_number')] === part).map((r) => Number(r[h.indexOf('planned_qty')]));
  // oracle fix before green (opt-b3): the share is computed at the run's own time, seconds after the test's „now“ — within one part
  assert.equal(qty('A-PO-RUN').length, 1);
  assert.ok(Math.abs(qty('A-PO-RUN')[0]! - 100) < 1, `a quarter of the plan is due: ${qty('A-PO-RUN')[0]}`);
  assert.deepEqual(qty('A-PO-LATER'), [], 'not started: no plan row');
  assert.deepEqual(qty('A-PO-BADEND'), [400], 'no valid end: in full');
  assert.ok(L.notes.some((n) => /planned end/i.test(n) && /in full/i.test(n)), L.notes.join(' | '));
});

// B10 (core 6.5.0, osf-schemas PR #84: ProductionOrder.due_date is the delivery date; planned_end_time is no longer filled with it): the
// bridge's due date is the first of the declared attributes the model has (due_date, else planned_end_time) — never an empty column because a
// newer model renamed the attribute; nothing reported missing when one of them exists
test('B10 the first declared attribute the model has', async () => {
  const now = Date.now();
  const L = await lanes(() => undefined, [{ stream: 'BUSINESS', time: new Date(now).toISOString(), subject: 'business.factory.werk1.ProductionOrder.erp-production-orders.created.PO-DUE',
    data: JSON.stringify({ id: 'PO-DUE', entity: 'ProductionOrder', data: { production_order_no: 'PO-DUE', article_ref: 'A-DUE', qty_planned: 10, status: 'Running', due_date: '2026-11-25', planned_start_time: new Date(now - 3600e3).toISOString() } }) }],
    { bundle: 'osf-schemas-core650-ac14f6a.bundle', branch: 'fixture-core650-ac14f6a' });
  const rows = readFileSync(join(L.plant, 'uns-work-orders.csv'), 'utf8').trim().split(/\r?\n/).map((r) => r.split(','));
  const h = rows[0]!;
  const row = rows.find((r) => r[h.indexOf('work_order')] === 'PO-DUE');
  assert.equal(row?.[h.indexOf('due_date')], '2026-11-25', JSON.stringify(row));
  assert.ok(!L.notes.some((n) => /missing attribute ProductionOrder\.(due_date|planned_end_time)/.test(n)), L.notes.join(' | '));
});

// B11 (run 4a, 20.11.2026: the morning report read „7,367 good of 57,700 planned“ — orders without a valid planned end counted in full; core
// 6.5.0 keeps the delivery date in due_date and leaves planned_end_time empty) and „Scrap cost $11,408.70“ (the engine labels money USD; the
// articles' currency is EUR): the plan's end is the first of planned_end_time | due_date that lies after the start; the bridge notes name the
// currency the articles carry
test('B11 the plan ends at the delivery date when no planned end; the articles\' currency named', async () => {
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const L = await lanes(() => undefined, [
    { stream: 'BUSINESS', time: iso(now - 60000), subject: 'business.factory.werk1.ProductionOrder.erp-production-orders.created.PO-DD',
      data: JSON.stringify({ id: 'PO-DD', entity: 'ProductionOrder', data: { production_order_no: 'PO-DD', article_ref: 'A-DD', qty_planned: 400, planned_start_time: iso(now - 3600e3), due_date: iso(now + 3 * 3600e3), status: 'Running' } }) },
    { stream: 'BUSINESS', time: iso(now), subject: 'business.factory.werk1.Article.sim-v5-erp-articles.created.A-DD', data: JSON.stringify({ id: 'A-DD', entity: 'Article', data: { article_no: 'A-DD', name: 'x', unit: 'PCS', cost_hk: 1.25, currency: 'EUR' } }) },
  ], { bundle: 'osf-schemas-core650-ac14f6a.bundle', branch: 'fixture-core650-ac14f6a' });
  const rows = readFileSync(join(L.plant, 'uns-plan.csv'), 'utf8').trim().split(/\r?\n/).map((r) => r.split(','));
  const h = rows[0]!;
  const q = rows.slice(1).filter((r) => r[h.indexOf('part_number')] === 'A-DD').map((r) => Number(r[h.indexOf('planned_qty')]));
  assert.equal(q.length, 1);
  assert.ok(Math.abs(q[0]! - 100) < 1, `a quarter due: ${q[0]}`);
  assert.ok(L.notes.some((n) => /currency/i.test(n) && /EUR/.test(n)), L.notes.join(' | '));
});
