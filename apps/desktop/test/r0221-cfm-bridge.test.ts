// Desktop oracle 0.2.21 "the bridge to Claude for Manufacturing's compute engine" (opt-b3, 19.11.2026) — written BEFORE the code; never edit
// it to make it pass. Owner 19.11.2026 ~08:45Z UTC (direct): "mach C — teste es aber vorher … das muss rechnen, sonst ist das doch sinnfrei".
// Measured: the morning pulse's engine (vendor/claude-for-manufacturing/skills/morning-plant-pulse/scripts/pulse_compute.py) recognises an export
// by its header signature (canonical names: work_order + qty_good = output, …) and recognised none of the raw exports.
//   B1 the plant lane gets the bridge files (uns-output.csv, uns-work-orders.csv, uns-plan.csv, uns-assets.csv) with the engine's canonical
//      headers; the plain lane gets none of them (the one difference: the plant context)
//   B2 THE ENGINE COMPUTES: the real pulse_compute.py run on the plant lane recognises output, work orders, plan and assets and writes
//      figures with good quantities; on the plain lane it recognises no output
//   B3 asset_id in the bridge files is the model's element_id (factory.werk1.…), never a raw system name
//   B4 the mapping is a declared file (cfm-bridge.json: which profile attribute fills which engine column), checked against the model at run
//      time — a mapped attribute the model's profile lacks is reported, not invented
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-bridge-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const ENGINE = join(root, 'vendor', 'claude-for-manufacturing', 'skills', 'morning-plant-pulse', 'scripts', 'pulse_compute.py');
const BRIDGE = ['uns-output.csv', 'uns-work-orders.csv', 'uns-plan.csv', 'uns-assets.csv'];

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
async function lanes(): Promise<{ plain: string; plant: string; notes: string[] }> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const fake = join(dir, 'claude');
  // oracle fix before green (opt-b3): the stand-in for claude is written as a Node script (the sh printf quoting broke)
  writeFileSync(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:1,result:'ok'})+'\\n'));\n`);
  chmodSync(fake, 0o755);
  const work = join(dir, 'work');
  const h = createHandlers({ claude: { find: () => fake, spawn: (await import('node:child_process')).spawn, workDir: work } } as never) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const rec0 = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8');
  const lines = [...rec0.trim().split('\n'), dayStart(rec0)];
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  await h['setClaudeContext']!(true);
  assert.equal((await h['compareStart']!('Write the morning report for site werk1')).ok, true);
  for (let i = 0; i < 50; i++) { const st = await h['compareState']!(); if (st && Object.values(st.lanes).every((l: any) => l.status === 'done')) break; await new Promise((r) => setTimeout(r, 100)); }
  const notesFile = join(work, 'lanes', 'plant', '.claude-lane', 'bridge-notes.txt');
  return { plain: join(work, 'lanes', 'plain'), plant: join(work, 'lanes', 'plant'), notes: existsSync(notesFile) ? readFileSync(notesFile, 'utf8').split('\n').filter(Boolean) : [] };
}
const engine = (folder: string, out: string) => {
  try { execFileSync('python3', ['-I', ENGINE, '--exports', folder, '--out', out], { stdio: 'pipe' }); } catch { /* exit 2 = its own checks; the files are still written */ }
  return { model: existsSync(join(out, 'pulse_model.json')) ? JSON.parse(readFileSync(join(out, 'pulse_model.json'), 'utf8')) : undefined, figures: existsSync(join(out, 'figures.csv')) ? readFileSync(join(out, 'figures.csv'), 'utf8') : '' };
};
let L: Awaited<ReturnType<typeof lanes>>;

test('B1 the bridge files in the plant lane only', async () => {
  L = await lanes();
  for (const f of BRIDGE) {
    assert.ok(existsSync(join(L.plant, f)), `plant: ${f}`);
    assert.ok(!existsSync(join(L.plain, f)), `plain: ${f}`);
  }
  // oracle fix before green (opt-b3): the files end their lines with CRLF (as every export of the app) — split on \r?\n
  const head = (f: string) => readFileSync(join(L.plant, f), 'utf8').split(/\r?\n/)[0]!.split(',');
  for (const c of ['work_order', 'part_number', 'qty_good', 'asset_id', 'production_day']) assert.ok(head('uns-output.csv').includes(c), c);
  for (const c of ['work_order', 'part_number', 'qty_ordered', 'status']) assert.ok(head('uns-work-orders.csv').includes(c), c);
  for (const c of ['part_number', 'planned_qty', 'plan_date']) assert.ok(head('uns-plan.csv').includes(c), c);
  for (const c of ['asset_id', 'location']) assert.ok(head('uns-assets.csv').includes(c), c);
});

test('B2 the engine computes on the plant lane, not on the plain one', () => {
  const plant = engine(L.plant, join(dir, 'out-plant'));
  assert.ok(plant.model !== undefined, 'pulse_model.json written');
  const used = JSON.stringify(plant.model);
  for (const f of ['uns-output.csv', 'uns-work-orders.csv', 'uns-plan.csv', 'uns-assets.csv']) assert.ok(used.includes(f), `the engine read ${f}`);
  const goodRows = plant.figures.split('\n').filter((l) => /\.good,|Good,/.test(l));
  assert.ok(goodRows.length > 0, 'figures with good quantities:\n' + plant.figures.slice(0, 600));
  const plain = engine(L.plain, join(dir, 'out-plain'));
  assert.ok(!JSON.stringify(plain.model ?? {}).includes('uns-output.csv'));
  assert.equal(plain.figures.split('\n').filter((l) => /\.good,|Good,/.test(l)).length, 0, 'no output recognised without the bridge');
});

// SPEC CHANGE (opt-b3, 19.11.2026, B7): uns-output.csv is summed to the engine's grain (work order × shift × day); where an order ran on several
// machines in one group the asset is left empty (and noted) — the machines are checked in uns-assets.csv, and every non-empty asset_id
test('B3 asset_id is the element_id', () => {
  for (const f of ['uns-assets.csv']) {
    const rows = readFileSync(join(L.plant, f), 'utf8').trim().split(/\r?\n/);
    const i = rows[0]!.split(',').indexOf('asset_id');
    const ids = rows.slice(1).map((r) => r.split(',')[i]!).filter((x) => x !== '');
    assert.ok(ids.length > 0, f);
    assert.ok(ids.every((x) => /^factory\.werk1\./.test(x)), `${f}: ${ids.filter((x) => !/^factory\.werk1\./.test(x)).slice(0, 3).join(' ')}`);
  }  const out = readFileSync(join(L.plant, 'uns-output.csv'), 'utf8').trim().split(/\r?\n/);
  const oi = out[0]!.split(',').indexOf('asset_id');
  assert.ok(out.slice(1).map((r) => r.split(',')[oi]!).filter((x) => x !== '').every((x) => /^factory\.werk1\./.test(x)));
});

test('B4 a declared mapping, checked against the model', () => {
  const map = JSON.parse(readFileSync(join(app, 'src', 'main', 'cfm-bridge.json'), 'utf8')) as { engine: string; files: { file: string; from: string; columns: Record<string, string> }[] };
  assert.match(map.engine, /pulse_compute\.py/);
  // SPEC CHANGE (opt-b3, 20.11.2026; owner: „Engine … über die Sources des Modells“, „Stillstand aus den Statussignalen ableiten“ — B8): two
  // more declared files, downtime (derived from the run status) and the articles with their cost
  assert.deepEqual(map.files.map((f) => f.file).sort(), [...BRIDGE, 'uns-downtime.csv', 'uns-items.csv'].sort());
  assert.ok(Array.isArray(L.notes), 'notes of the bridge (attributes the model lacks), none expected here');
  assert.deepEqual(L.notes.filter((n) => /missing/i.test(n)), [], L.notes.join('\n'));
});

// B5 (live run 19.11.: the pulse engine assumed America/New_York, no plant profile; the model holds no time zone for werk1): the one prompt
// names the time zone — the computer's own (the same for both lanes), never a fixed one
test('B5 the prompt names this computer\'s time zone', async () => {
  const run = await import('../src/main/compare-run.ts');
  const p = run.promptFor('q', 'Europe/Berlin') as string;
  assert.match(p, /time zone.*Europe\/Berlin/i);
  assert.match(p, /--tz Europe\/Berlin/);
  assert.ok(!/America\/New_York/.test(readFileSync(join(app, 'src', 'main', 'compare-run.ts'), 'utf8')), 'no fixed zone in the code');
});
