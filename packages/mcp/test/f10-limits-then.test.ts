// MCP oracle 0.2.21 F10 "the limits that were in force then" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19.11.2026 ~13:50Z (relayed verbatim by opt-81): „Aktive Grenzwerte im Skill: active_limits soll für jede 8D-Frage automatisch
// mitlaufen, samt der Rezept- und Settings-Version, die zur Laufzeit galt.“ Today active_limits with `at` gives the CURRENT versions and an
// unknown. The model is a git repository: the version of a recipe or settings file at a time is the file at the newest commit up to then.
// Hand values (fixture core630 @66e00d7, git log): recipe-v4-14-0204-004.json 1.0.0 @6b49d7c (29.10.), 1.1.0 @86ebd49 (30.10.), 1.2.0 @a358d46
// (11.11. 14:14:27Z), 1.1.0 again @e37ef77 (11.11. 14:26:24Z, revert); sgm-08.settings.json 1.0.0 @6b49d7c, 2.0.0 @d9ba7a5 (10.11.).
//   T1 limitsAt(machine, { article, at }) gives the recipe and settings versions of the newest commit up to `at`, their bands from that text,
//      result.asOf { at, recipe: { commit, date }, settings: { commit, date } }; a claim per file names the version, the commit and its time
//   T2 a version that lived only minutes (1.2.0 between a358d46 and e37ef77) is found
//   T3 a file that did not exist in git at `at` → an unknown that says so; no version for it
//   T4 an unknown that the moment the edge loaded a version is not recorded — the version given is the one in git at that time
//   T5 no history (a model without git): today's versions and the unknown that they are the current ones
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
import { createUnsContext } from '../src/index.ts';
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core630-66e00d7';
const REF: ModelRef = { branch: BR, commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f10-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };
type Opts = Parameters<typeof createUnsContext>[2];
const ctxWithHistory = () => createUnsContext(session(), REF, { modelHistory: (path: string, max: number) => openRepo(dir).history!(BR, path, max) } as Opts);
const A = '_V4_14-0204-004';
const show = (commit: string, path: string) => JSON.parse(execFileSync('git', ['-C', dir, 'show', `${commit}:${path}`], { encoding: 'utf8' })) as { values?: Record<string, unknown> };

test('T1 T4 the versions in git at that time, their bands, the commit', async () => {
  const at = Date.parse('2026-11-05T12:00:00Z');
  const a = await ctxWithHistory().limitsAt!('sgm-08', { article: A, at });
  assert.equal(a.result?.recipe?.version, '1.1.0');
  assert.equal(a.result?.settings?.version, '1.0.0', 'settings 1.0.0 then, 2.0.0 today');
  assert.match(String(a.result?.asOf?.recipe?.commit), /^86ebd49/);
  assert.match(String(a.result?.asOf?.settings?.commit), /^6b49d7c/);
  assert.equal(a.result?.asOf?.at, new Date(at).toISOString());
  const thenRecipe = show('86ebd49', a.result!.recipe!.file).values ?? {};
  assert.deepEqual(a.result!.bands.filter((b) => b.owner === 'recipe').map((b) => b.ref).sort(), Object.keys(thenRecipe).sort());
  const thenSettings = show('6b49d7c', a.result!.settings!.file).values ?? {};
  assert.deepEqual(a.result!.bands.filter((b) => b.owner === 'settings').map((b) => b.ref).sort(), Object.keys(thenSettings).sort());
  assert.ok(a.claims.some((c) => c.file === a.result!.settings!.file && /1\.0\.0/.test(c.statement) && /6b49d7c/.test(c.statement)), JSON.stringify(a.claims));
  assert.ok(a.unknown.some((u) => /not recorded/i.test(u.reason) && /git/i.test(u.reason)), JSON.stringify(a.unknown));
  assert.ok(!a.unknown.some((u) => /are the current ones/.test(u.reason)), 'not the old "current versions" unknown');
});

test('T2 a version that lived minutes', async () => {
  // oracle fix before green (opt-b3): the commit times were misread by an hour (15:14:27+01:00 = 14:14:27Z) — the time asked is inside the
  // window as git records it
  const a = await ctxWithHistory().limitsAt!('sgm-08', { article: A, at: Date.parse('2026-11-11T14:20:00Z') });
  assert.equal(a.result?.recipe?.version, '1.2.0');
  assert.match(String(a.result?.asOf?.recipe?.commit), /^a358d46/);
});

test('T3 a file not in git yet', async () => {
  const a = await ctxWithHistory().limitsAt!('sgm-08', { article: A, at: Date.parse('2026-10-01T00:00:00Z') });
  assert.equal(a.result?.recipe, undefined);
  assert.ok(a.unknown.some((u) => /did not exist in git/i.test(u.reason)), JSON.stringify(a.unknown));
});

test('T5 no history: today\'s versions, said so', async () => {
  const a = await createUnsContext(session(), REF).limitsAt!('sgm-08', { article: A, at: Date.parse('2026-11-05T12:00:00Z') });
  assert.equal(a.result?.settings?.version, '2.0.0');
  assert.ok(a.unknown.some((u) => /current ones/.test(u.reason)));
});
