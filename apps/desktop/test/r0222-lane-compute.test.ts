// Desktop oracle 0.2.22 K "both sides can compute within a record set" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make
// it pass. Owner's 8D list 20.11.: „Skill: Vergleiche innerhalb eines Datensatzes (Zyklus gegen Ausschuss, Schicht, Kavität) immer rechnen“.
// Own 8D run eightd-1 (20.11. ~20:00Z): the plant lane's Bash was „refused (only the plugin's scripts may run)“ — a lane may run only the
// plugin's scripts (audit 0.2.21 finding 1), so it could not compute. The Explorer ships ONE fixed, read-only script to both lanes, allowed
// by a prefix rule like the plugin's scripts (no arbitrary code):
//   K1 both lanes hold .claude-lane/scripts/compare_columns.py; both lanes' allowed tools have its prefix rule; the prompt names it
//   K2 numeric by numeric: n, Pearson r, Spearman r, the mean of the value per quartile of the by-column
//   K3 category by numeric: per category n, mean, min, max and the share of rows with a value above 0; --where col=value filters
//   K4 the answer frame: the "how it is linked" column in plain words; model terms and file paths only in a closing "Data basis" line
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { laneArgs, prepareLanes, promptFor } from '../src/main/compare-run.ts';

const dir = mkdtempSync(join(tmpdir(), 'ux-lane-compute-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const skill = join(import.meta.dirname, '..', '..', '..', 'skills', 'unsac-context');

test('K1 K2 K3 the script in both lanes, allowed, and what it computes', async () => {
  const lanes = await prepareLanes(join(dir, 'lanes'), [{ name: 'x.csv', rows: 0, text: 'a\n' }], skill, 'http://127.0.0.1:1/mcp');
  for (const l of [lanes.plain, lanes.plant]) assert.ok(existsSync(join(l, '.claude-lane', 'scripts', 'compare_columns.py')), l);
  for (const lane of ['plain', 'plant'] as const) assert.ok(laneArgs(lane, lanes[lane]).some((a) => a.includes('.claude-lane/scripts/compare_columns.py')), lane);
  assert.match(promptFor('q'), /compare_columns\.py/);
  const csv = join(lanes.plain, 'c.csv');
  const rows = ['cycle,scrap,shift,cavity'];
  for (let i = 0; i < 40; i++) rows.push(`${16 + (i % 8)},${i % 8 >= 6 ? 2 : 0},${i % 2 ? 'FS' : 'SS'},${i % 4}`);
  writeFileSync(csv, rows.join('\n') + '\n');
  const run = (...a: string[]) => JSON.parse(execFileSync('python3', ['-I', join(lanes.plain, '.claude-lane', 'scripts', 'compare_columns.py'), ...a], { cwd: lanes.plain, encoding: 'utf8' })) as Record<string, any>;
  const nn = run('--file', 'c.csv', '--by', 'cycle', '--value', 'scrap');
  assert.equal(nn['n'], 40);
  assert.ok(nn['pearson'] > 0.7, JSON.stringify(nn));
  assert.ok(typeof nn['spearman'] === 'number');
  assert.equal(nn['quartiles'].length, 4);
  const cn = run('--file', 'c.csv', '--by', 'shift', '--value', 'scrap');
  const fs = cn['groups'].find((g: { key: string }) => g.key === 'FS');
  assert.ok(fs.n === 20 && typeof fs.mean === 'number' && typeof fs.share_above_0 === 'number', JSON.stringify(cn));
  // own morning run 24.11.: without a sum per group Claude summed a shift as "row count × group mean … ±1" — the exact sum is given
  const exact = rows.slice(1).map((r) => r.split(',')).filter((c) => c[2] === 'FS').reduce((a, c) => a + Number(c[1]), 0);
  assert.equal(fs.sum, exact, JSON.stringify(fs));
  const w = run('--file', 'c.csv', '--by', 'cavity', '--value', 'scrap', '--where', 'shift=FS');
  assert.equal(w['groups'].reduce((a: number, g: { n: number }) => a + g.n, 0), 20);
});

test('K4 the answer frame in plain words', () => {
  const p = promptFor('q');
  assert.match(p, /plain words/i);
  assert.match(p, /Data basis/);
  assert.doesNotMatch(p, /how it is linked \(relation, mapping/);
});
