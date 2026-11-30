// Desktop oracle 0.2.22 D "the bridge reports whole days only" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass.
// Found in run 5 (six-run5/morning-plant-pulse.md): "124,337 good … it is 4.6 times all of 19 Nov (26,818) in about 6.5 hours". Checked at
// the source (sim ERP /api/confirmations, 20.11. 04–06Z): the plant confirms 19–27 k good per hour — today's figure is real, 19 Nov was
// cut: the scan holds the newest confirmations only (some hours), and the bridge handed that part of a day to the engine as a whole day.
// Root cause fix: the bridge loads the summed sources (a spec with a grain) from midnight UTC of the day before the newest day they carry,
// and a day the session does not hold from its start is left out and named in the notes — never a part of a day as a day.
//   D1 no load port (offline): the day of the earliest loaded record is partial → no row of that day; a note names the day and "not complete"
//   D2 a load port that reads the source completely from a time: called with each source of the records and from = midnight UTC of the day
//      before the newest day; the days from then on are kept
//   D3 a load that stops early (complete false): the earliest loaded day is left out again and the note says the load stopped early
// SPEC CHANGE (opt-b3, 20.11.2026 ~14:00Z, owner: „ich will kein workaroud sondern etwas robustes finktioerendes für alle frage die da
// kommen kömnen“ + decision „Yes, build it that way“ — window questions are summed in UNSaC central where the data is, the Explorer
// fetches results only): the bridge's bulk load (D2/D3, a day+ of raw records into the desktop process — measured live 81 s, +1.2 GB,
// still incomplete; the owner's laptop went into slow motion with timeouts) is removed. Until the window query exists the bridge reports
// what the session holds and NAMES a partial day with its window, so no part of a day is ever read as a whole day:
//   P1 the bridge never loads (session.loadSource is not called)
//   P2 a day the records do not hold from its start keeps its rows; a note names the day, "partial", the first and the last time held,
//      and that it is no whole day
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
const BR = 'fixture-core630-66e00d7';
let dir = '';
let model: Model;
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-bridge-days-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; time: string; data: string };
    s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));
const days = (text: string) => {
  const rows = text.trim().split(/\r?\n/);
  const i = rows[0]!.split(',').indexOf('production_day');
  return new Set(rows.slice(1).map((r) => r.split(',')[i]!));
};
const output = (b: { files: { name: string; text: string }[] }) => b.files.find((f) => f.name === 'uns-output.csv')!.text;
// the recording's confirmations: 237 on 2026-11-17, the earliest 20:15Z — a part of that day
const DAY = '2026-11-17';

test('P1 the bridge never loads', async () => {
  let calls = 0;
  const orig = s.loadSource.bind(s);
  (s as { loadSource: typeof s.loadSource }).loadSource = async (...a) => { calls++; return orig(...a); };
  try { await cfmBridgeFiles(s, model, 'werk1', () => undefined); } finally { (s as { loadSource: typeof s.loadSource }).loadSource = orig; }
  assert.equal(calls, 0);
});

test('P2 a partial day is kept and named with its window', async () => {
  const b = await cfmBridgeFiles(s, model, 'werk1', () => undefined);
  assert.ok(days(output(b)).has(DAY), [...days(output(b))].join(' '));
  const n = b.notes.find((x) => x.includes('uns-output.csv') && x.includes(DAY) && /partial/i.test(x));
  assert.ok(n !== undefined, b.notes.join('\n'));
  assert.match(n!, /2026-11-17T20:15/);
  assert.match(n!, /no whole day/i);
});
