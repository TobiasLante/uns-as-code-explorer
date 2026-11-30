// Gaps oracle 0.2.19 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "wieso senden laut gap 45 maschinen keine daten. da ist doch komplettes chaos" → "1) ja" (fix it). On next (core 6.3.0)
// werk1 has 45 machine instances; 35 of them (the pool: sgm-workshop / cnc-workshop) have NO OT source in the model — only the ERP names them,
// nothing can send them. Gaps counted them as "40 of 45 machines send nothing". A machine is silent only when the model gives it a source:
//   G1 silent-machines counts the machines that have at least one OT source (a source of the site whose instanceRef is the machine's id and
//      whose profile category is not one of the convention's worlds.it categories): title "<n> of <m> machines with a source send nothing",
//      evidence ["git sites/<site>/instances + sources (<m> machines with a source)", "broker: <m-n> sending"], items = the silent ids
//   G2 the machines without any OT source: one gap kind 'machines-without-source', severity 'note', title "<k> machines have no source in
//      the model — nothing can send them", evidence ["git sites/<site>/sources"], items = their ids, sorted
//   G3 a machine without a source that DOES send (a topic resolves to it) is in neither list
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '@uns-explorer/model-match';
import { modelGaps } from '../src/index.ts';
import type { ObservedTopic } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-gaps-src-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

// the expected sets, from the model — independent of the code under test
function expected() {
  const w = model.sites.find((s) => s.name === 'werk1')!;
  const itCats = ((model.convention!.json['worlds'] as JsonObject)['it'] as JsonObject)['categories'] as string[];
  const machines = w.instances.filter((i) => model.profiles.find((p) => p.profileId === i['class'])?.json['category'] === 'machine').map((i) => i.id);
  const ot = w.sources.filter((s) => !itCats.includes(model.profiles.find((p) => p.profileId === s.json['profileRef'])?.json['category'] as string));
  const withSource = machines.filter((id) => ot.some((s) => s.json['instanceRef'] === id));
  return { machines, withSource, without: machines.filter((id) => !withSource.includes(id)).sort() };
}
const topicsFor = (subjects: string[]): ObservedTopic[] => {
  const ps = collectPatterns(model, 'werk1');
  return subjects.map((topic) => ({ topic, resolution: resolveTopic(topic, model, 'werk1', ps) }));
};

test('G1/G2 werk1 core 6.3.0: only machines with a source can be silent; the pool is a note', () => {
  const e = expected();
  assert.ok(e.withSource.length >= 10 && e.without.length >= 30, `the fixture has both kinds: ${e.withSource.length} with, ${e.without.length} without`);
  const gaps = modelGaps({ model, site: 'werk1', topics: topicsFor(['factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.Act_Temp_Mould']), connectedUrl: 'nats://x:4222' });
  const silent = gaps.find((g) => g.kind === 'silent-machines')!;
  const n = e.withSource.length - 1;
  assert.equal(silent.title, `${n} of ${e.withSource.length} machines with a source send nothing`);
  assert.deepEqual(silent.evidence, [`git sites/werk1/instances + sources (${e.withSource.length} machines with a source)`, 'broker: 1 sending']);
  assert.deepEqual([...silent.items].map((x) => x.split(' ')[0]).sort(), e.withSource.filter((x) => x !== 'sgm-004').sort());
  for (const p of e.without) assert.ok(!silent.items.some((x) => x.split(' ')[0] === p), `${p} has no source — not silent`);
  const none = gaps.find((g) => (g.kind as string) === 'machines-without-source')!;
  assert.ok(none, JSON.stringify(gaps.map((g) => g.kind)));
  assert.equal(none.severity, 'note');
  assert.equal(none.title, `${e.without.length} machines have no source in the model — nothing can send them`);
  assert.deepEqual(none.evidence, ['git sites/werk1/sources']);
  assert.deepEqual(none.items, e.without);
});

test('G3 a machine without a source that does send is in neither list', () => {
  const e = expected();
  const pool = e.without.find((id) => id.startsWith('sgm-'))!;
  const el = model.sites.find((s) => s.name === 'werk1')!.instances.find((i) => i.id === pool)!;
  const path = ['factory', 'werk1', 'sgm', 'sgm-workshop', pool].join('.');
  const t = topicsFor([`${path}.InjectionMoldingMachine.telemetry.Act_Temp_Mould`]);
  assert.ok('instance' in t[0]!.resolution, `the topic resolves to ${el.id}`);
  const gaps = modelGaps({ model, site: 'werk1', topics: t, connectedUrl: 'nats://x:4222' });
  assert.ok(!gaps.find((g) => g.kind === 'silent-machines')!.items.some((x) => x.split(' ')[0] === pool));
  assert.ok(!(gaps.find((g) => (g.kind as string) === 'machines-without-source')?.items ?? []).includes(pool));
});
