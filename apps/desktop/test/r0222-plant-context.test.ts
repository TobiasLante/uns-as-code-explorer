// Desktop oracle 0.2.22 C "the plant context comes from the model" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it
// pass. Owner's 8D test 20.11. (pasted, ~18:15Z): „Neu dazugekommen ist, dass der Skill zu viel ablehnt (fehlendes NCR, fehlende
// plant-context.md)“ — root-cause-capa refuses every time correlation without a verified `## Plant context` (per-source clocks, zone,
// shift, day boundary; vendor skills/root-cause-capa/SKILL.md Step 1, reference/time-alignment.md). The Explorer writes it from the model
// and the records, nothing invented:
//   C1 the bridge gives plant-setup/plant-context.md (where plant_setup.py find looks) and plant-context.md (the engine's drop), the same
//      text: "## Plant context", Profile version 2, a Company, the site as (default)
//   C2 plant_setup.py find in that folder finds it (exists true, the company read)
//   C3 Source clocks: one row per source of the records; zone-aware from the records' time values (all ending in Z or an offset: yes);
//      the skew "not measured" (never "none" without a check)
//   C4 the site's Timezone: the Site instance's timeZone, else "not set in the model"; the Shift pattern from the shift records declared
//      in cfm-bridge.json, else "not set" — never a default
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { cfmBridgeFiles } from '../src/main/cfm-bridge.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
let s: Session;
const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-plant-context-'));
  const m = join(dir, 'model');
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(m), (await openRepo(m).branch('fixture-core650-ac14f6a'))!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of lines) { const r = JSON.parse(l) as { subject: string; time: string; data: string }; s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) }); }
});
after(() => rmSync(dir, { recursive: true, force: true }));
const fileOf = (b: { files: { name: string; text: string }[] }, n: string) => b.files.find((f) => f.name === n)?.text;

test('C1 C2 C3 C4 the plant context from the model', async () => {
  const b = await cfmBridgeFiles(s, model, 'werk1', () => undefined);
  const a = fileOf(b, 'plant-setup/plant-context.md'), d = fileOf(b, 'plant-context.md');
  assert.ok(a !== undefined && d !== undefined, b.files.map((f) => f.name).join(' '));
  assert.equal(a, d);
  assert.match(a!, /^## Plant context$/m);
  assert.match(a!, /\*\*Profile version:\*\* 2/);
  assert.match(a!, /\*\*Company:\*\* \S/);
  assert.match(a!, /\*\*Sites:\*\* .*\(default\)/);
  // C2
  const lane = join(dir, 'lane');
  for (const f of b.files) { mkdirSync(dirname(join(lane, f.name)), { recursive: true }); writeFileSync(join(lane, f.name), f.text); }
  const found = JSON.parse(execFileSync('python3', ['-I', join(root, 'vendor', 'claude-for-manufacturing', 'shared', 'scripts', 'plant_setup.py'), 'find'], { cwd: lane, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '' } })) as { exists: boolean; company: string | null; error?: string };
  assert.equal(found.exists, true, JSON.stringify(found));
  assert.ok(found.company, JSON.stringify(found));
  // C3
  const sources = [...new Set(s.records()!.all().map((r) => r.sourceId))];
  const clocks = a!.slice(a!.indexOf('### Source clocks'));
  for (const src of sources) assert.ok(new RegExp(`^\\| ${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\|`, 'm').test(clocks), `a row for ${src}`);
  const row = clocks.split('\n').find((l) => l.startsWith('| erp-bde-confirmations |'))!;
  assert.match(row, /\| yes/);
  assert.match(row, /not measured/);
  // C4: the fixture's Site has no timeZone and the recording no shift records
  assert.match(a!, /\*\*Timezone:\*\* not set in the model/);
  assert.match(a!, /\*\*Shift pattern:\*\* not set/);
  const site = model.sites.find((x) => x.name === 'werk1')!.instances.find((i) => i['equipmentLevel'] === 'Site')! as unknown as Record<string, unknown>;
  site['timeZone'] = 'Europe/Berlin';
  try { assert.match(fileOf(await cfmBridgeFiles(s, model, 'werk1', () => undefined), 'plant-context.md')!, /\*\*Timezone:\*\* Europe\/Berlin/); } finally { delete site['timeZone']; }
});

test('C4 a shift pattern from the shift records', async () => {
  const s2 = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s2.setModel(model, 'werk1');
  const rec = (id: string, data: Record<string, unknown>) => s2.ingest({ topic: `business.factory.werk1.ShiftWindow.sim-v5-erp-calendar.created.${id}`, payload: new TextEncoder().encode(JSON.stringify({ id, element_id: 'factory.werk1', data })), receivedAt: Date.now() });
  for (let d = 1; d <= 5; d++) {
    rec(`MECH-FS-${d}`, { shift_window_id: `MECH-FS-${d}`, department_id: 'MECH', shift_id: 'FS', day_of_week: d, start_time: '06:00:00', end_time: '14:00:00' });
    rec(`MECH-SS-${d}`, { shift_window_id: `MECH-SS-${d}`, department_id: 'MECH', shift_id: 'SS', day_of_week: d, start_time: '14:00:00', end_time: '22:00:00' });
  }
  const t = fileOf(await cfmBridgeFiles(s2, model, 'werk1', () => undefined), 'plant-context.md')!;
  const line = t.split('\n').find((l) => l.startsWith('- **Shift pattern:**'))!;
  assert.ok(line.includes('MECH') && line.includes('FS 06:00–14:00') && line.includes('SS 14:00–22:00'), line);
});
