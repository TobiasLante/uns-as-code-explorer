// UX-P7C oracle: bandOf + rulesFor (packages/model-match/src/rules.ts) on the real model at unsac/10.3.0 (sgm-004: profile bands,
// recipes matched by article, settings fallback) and a hand-made model for each rule. Expectations are read from the model files.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, Profile, Instance, JsonObject, ModelFile, Constraint } from '@uns-explorer/model-git';
import { bandOf, rulesFor } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-rules-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const sgm = () => {
  const w = model.sites.find((s) => s.name === 'werk1')!;
  const instance = w.instances.find((i) => i.id === 'sgm-004')!;
  const profile = model.profiles.find((p) => p.profileId === instance['class'])!;
  return { w, instance, profile };
};

test('real: the rules on mouldTempC are every constraint whose require.attr is mouldTempC, in profile order', () => {
  const { instance, profile } = sgm();
  const want = profile.constraints.filter((c) => (c['require'] as JsonObject)['attr'] === 'mouldTempC');
  assert.ok(want.length >= 3);
  const got = rulesFor(model, 'werk1', instance, profile, 'mouldTempC');
  assert.deepEqual(got.map((r) => r.constraint.name), want.map((c) => c.name));
  assert.deepEqual(got.map((r) => r.op), want.map((c) => (c['require'] as JsonObject)['op']));
  assert.deepEqual(rulesFor(model, 'werk1', instance, profile, 'noSuchAttr'), []);
});

test('real: profile bands (value, limits), the recipe of the article, the settings when no recipe matches', () => {
  const { w, instance, profile } = sgm();
  const byName = (n: string) => profile.constraints.find((c) => c.name === n)!;
  const env = byName('equipment_mould_temp_envelope');
  assert.deepEqual(bandOf(model, 'werk1', instance, profile, env), { origin: 'profile', band: (env['require'] as JsonObject)['value'] });
  const lim = byName('mould_temp_control_limits');
  assert.deepEqual(bandOf(model, 'werk1', instance, profile, lim), { origin: 'profile', band: (lim['require'] as JsonObject)['limits'] });
  const rec = byName('recipe_mould_temp_band');
  const key = (rec['require'] as JsonObject)['valueFrom'] as string;
  const settings = w.files.find((f) => f.path.startsWith('sites/werk1/settings/') && f.json['instanceRef'] === 'sgm-004')!;
  const fromSettings = { origin: 'settings', band: (settings.json['values'] as JsonObject)[key], file: settings.path, key };
  assert.deepEqual(bandOf(model, 'werk1', instance, profile, rec), fromSettings, 'no article');
  assert.deepEqual(bandOf(model, 'werk1', instance, profile, rec, '_V4_14-0204-004'), fromSettings, 'an article without a recipe (the canvas case)');
  // the recipes that may apply: not parked, of this profile (in werk1 the mould_temp_band recipes are both PARKED)
  const active = w.files.filter((f) => f.path.startsWith('sites/werk1/recipes/') && f.json['parked'] !== true && f.json['profileRef'] === profile.profileId);
  const parked = w.files.filter((f) => f.path.startsWith('sites/werk1/recipes/') && f.json['parked'] === true && key in (f.json['values'] as JsonObject));
  assert.ok(parked.length >= 1, 'a parked recipe carries recipe:mould_temp_band');
  for (const pr of parked) {
    const a = (pr.json['match'] as JsonObject)['article'] as string;
    assert.deepEqual(bandOf(model, 'werk1', instance, profile, rec, a), fromSettings, `parked recipe ${pr.path} → the settings`);
  }
  // a rule whose key the ACTIVE recipes carry: each article gets its own recipe (not the first one in the list)
  const cush = profile.constraints.find((c) => { const k = (c['require'] as JsonObject | undefined)?.['valueFrom']; return typeof k === 'string' && active.filter((f) => k in (f.json['values'] as JsonObject)).length >= 2; })!;
  assert.ok(cush, 'a rule whose key at least two active recipes carry');
  const ck = (cush['require'] as JsonObject)['valueFrom'] as string;
  const carriers = active.filter((f) => ck in (f.json['values'] as JsonObject));
  for (const r of carriers) {
    const article = (r.json['match'] as JsonObject)['article'] as string;
    assert.deepEqual(bandOf(model, 'werk1', instance, profile, cush, article), { origin: 'recipe', band: (r.json['values'] as JsonObject)[ck], file: r.path, key: ck }, article);
  }
  assert.notDeepEqual((carriers[0]!.json['values'] as JsonObject)[ck], (carriers[1]!.json['values'] as JsonObject)[ck], 'two recipes with different bands');
});

// hand-made
const C = (name: string, require: JsonObject): Constraint => ({ name, require });
const prof: Profile = { path: 'p.json', profileId: 'P', json: {}, properties: [], constraints: [
  C('v', { attr: 'a', op: 'between', value: [1, 2] }), C('l', { attr: 'a', op: 'within_limits', limits: { warn: [3, 4] } }),
  C('r', { attr: 'a', op: 'between', valueFrom: 'recipe:k' }), C('other', { attr: 'b', op: 'gt', value: 0 }),
  { name: 'norequire' }, C('noattr', { op: 'gt', value: 1 }),
] };
const inst: Instance = { id: 'm1', partOf: null, file: 'i.json' };
const f = (path: string, json: JsonObject): ModelFile => ({ path, json });
const M = (files: ModelFile[]): Model => ({ tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' }, profiles: [prof], payloads: [], problems: [], sites: [{ name: 's', instances: [inst], sources: [], files }] });
const R = (p: string, article: string, values: JsonObject, extra: JsonObject = {}) => f(`sites/s/recipes/${p}.json`, { profileRef: 'P', match: { article }, values, ...extra });
const SET = (p: string, ref: string, values: JsonObject) => f(`sites/s/settings/${p}.json`, { instanceRef: ref, values });

test('rulesFor: only rules with require.attr equal, in order; op from require', () => {
  assert.deepEqual(rulesFor(M([]), 's', inst, prof, 'a').map((r) => [r.constraint.name, r.op]), [['v', 'between'], ['l', 'within_limits'], ['r', 'between']]);
  assert.deepEqual(rulesFor(M([]), 's', inst, prof, 'b').map((r) => r.constraint.name), ['other']);
});

test('bandOf: recipe first (first matching recipe in file order, not parked, same profile, has the key), then settings of this instance, then none', () => {
  const r = prof.constraints[2]!;
  const files = [
    R('a-parked', 'X', { 'recipe:k': [0, 1] }, { parked: true }),
    R('b-otherprofile', 'X', { 'recipe:k': [0, 2] }, { profileRef: 'Q' }),
    R('c-nokey', 'X', { 'recipe:z': [0, 3] }),
    R('d-good', 'X', { 'recipe:k': [5, 6] }),
    R('e-later', 'X', { 'recipe:k': [7, 8] }),
    SET('m0', 'm0', { 'recipe:k': [9, 9] }),
    SET('m1', 'm1', { 'recipe:k': [10, 11] }),
  ];
  assert.deepEqual(bandOf(M(files), 's', inst, prof, r, 'X'), { origin: 'recipe', band: [5, 6], file: 'sites/s/recipes/d-good.json', key: 'recipe:k' });
  assert.deepEqual(bandOf(M(files), 's', inst, prof, r, 'Y'), { origin: 'settings', band: [10, 11], file: 'sites/s/settings/m1.json', key: 'recipe:k' });
  assert.deepEqual(bandOf(M(files), 's', inst, prof, r), { origin: 'settings', band: [10, 11], file: 'sites/s/settings/m1.json', key: 'recipe:k' });
  assert.deepEqual(bandOf(M(files.slice(0, 6)), 's', inst, prof, r, 'Y'), { origin: 'none', key: 'recipe:k' }, 'only another instance has settings');
  assert.deepEqual(bandOf(M([SET('m1', 'm1', { 'recipe:z': 1 })]), 's', inst, prof, r), { origin: 'none', key: 'recipe:k' }, 'settings without the key');
  assert.deepEqual(bandOf(M(files), 'nowhere', inst, prof, r, 'X'), { origin: 'none', key: 'recipe:k' }, 'unknown site');
  assert.deepEqual(bandOf(M([f('sites/s/other/x.json', { profileRef: 'P', match: { article: 'X' }, values: { 'recipe:k': 1 } })]), 's', inst, prof, r, 'X'), { origin: 'none', key: 'recipe:k' }, 'only files below recipes/ are recipes');
});

test('bandOf: value, limits, neither', () => {
  assert.deepEqual(bandOf(M([]), 's', inst, prof, prof.constraints[0]!), { origin: 'profile', band: [1, 2] });
  assert.deepEqual(bandOf(M([]), 's', inst, prof, prof.constraints[1]!), { origin: 'profile', band: { warn: [3, 4] } });
  assert.deepEqual(bandOf(M([]), 's', inst, prof, prof.constraints[4]!), { origin: 'none' }, 'no require');
  assert.deepEqual(bandOf(M([]), 's', inst, prof, C('both', { attr: 'a', value: 1, valueFrom: 'recipe:k' })), { origin: 'profile', band: 1 }, 'value wins over valueFrom');
});
