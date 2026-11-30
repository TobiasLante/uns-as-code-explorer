// UX-P6B oracle (UX-P21B: a file below standard/profiles with a modelId and no profileId is a documented compact model, not a problem): loadModel (packages/model-git/src/load.ts) on the real model bundle at two tags, and on a small repository with
// broken and missing files. Expectations come from the git CLI and JSON.parse, independently of the loader.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { openRepo, loadModel } from '../src/index.ts';
import type { Model, ReleaseTag } from '../src/index.ts';

const bundle = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'model', 'osf-schemas.bundle');
let real = '', small = '';
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
const at = async (dir: string, name: string): Promise<Model> => {
  const repo = openRepo(dir);
  const tag = (await repo.tags()).find((t) => t.name === name) as ReleaseTag;
  assert.ok(tag, name);
  return loadModel(repo, tag);
};
const jsonFiles = (dir: string, tag: string, d: string) =>
  git(dir, 'ls-tree', '-r', '--name-only', tag, '--', d).trim().split('\n').filter((p) => p.endsWith('.json')).sort();
const parse = (dir: string, tag: string, p: string) => JSON.parse(git(dir, 'show', `${tag}:${p}`));

before(() => {
  real = mkdtempSync(join(tmpdir(), 'ux-load-'));
  execFileSync('git', ['init', '-q', real]);
  git(real, 'fetch', '-q', bundle, 'refs/tags/*:refs/tags/*');
  small = mkdtempSync(join(tmpdir(), 'ux-load-small-'));
  execFileSync('git', ['init', '-q', small]);
  const put = (p: string, text: string) => { mkdirSync(join(small, dirname(p)), { recursive: true }); writeFileSync(join(small, p), text); };
  put('standard/sync/uns-convention.json', '{"syncId":"uns-convention"}');
  put('standard/profiles/a/good.json', '{"profileId":"SMProfile-Good","properties":[{"name":"x","unit":"CEL"},{"noname":1},{"name":2}],"constraints":[{"name":"c1"},{"other":true}]}');
  put('standard/profiles/a/bare.json', '{"profileId":"SMProfile-Bare"}');
  put('standard/profiles/a/broken.json', '{"profileId": ');
  put('standard/profiles/a/noid.json', '{"displayName":"no id"}');
  put('standard/profiles/b/compact.json', '{"modelId":"SMProfile-Compact","levels":[1,2]}');
  put('standard/profiles/b/numid.json', '{"modelId":7}');
  put('standard/profiles/b/both.json', '{"profileId":"SMProfile-Both","modelId":"SMProfile-Ignored"}');
  put('standard/profiles/a/acompact.json', '{"modelId":"SMProfile-ACompact"}');
  put('standard/profiles/a/readme.md', '# not json');
  put('standard/payloads/p.json', '[1,2]');
  put('standard/payloads/q.json', '{"type":"object"}');
  put('sites/s2/instances/i.json', '{"instances":[{"id":"e","partOf":null},{"noid":1},{"id":"m","partOf":"e","class":"SMProfile-Good"}]}');
  put('sites/s2/instances/j.json', '{"_note":"no list"}');
  put('sites/s2/sources/rest/r.json', '{"sourceId":"r1"}');
  put('sites/s2/sources/rest/nosid.json', '{"profileRef":"x"}');
  put('sites/s1/connections/hub.json', '{"connectionId":"hub"}');
  put('sites/s1/recipes/bad.json', 'nope');
  git(small, 'add', '-A');
  git(small, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'small');
  git(small, 'tag', 'unsac/1.0.0');
});
after(() => { rmSync(real, { recursive: true, force: true }); rmSync(small, { recursive: true, force: true }); });

test('real model at unsac/10.3.0: convention, contract, every profile, every payload', async () => {
  const T = 'unsac/10.3.0';
  const m = await at(real, T);
  assert.equal(m.tag.name, T);
  assert.deepEqual(m.convention, { path: 'standard/sync/uns-convention.json', json: parse(real, T, 'standard/sync/uns-convention.json') });
  assert.deepEqual(m.contract, { path: 'standard/contract.json', json: parse(real, T, 'standard/contract.json') });
  const profilePaths = jsonFiles(real, T, 'standard/profiles');
  assert.deepEqual(m.profiles.map((p) => p.path), profilePaths.filter((p) => typeof parse(real, T, p).profileId === 'string'));
  const imm = m.profiles.find((p) => p.profileId === 'SMProfile-InjectionMoldingMachine')!;
  const immJson = parse(real, T, imm.path);
  assert.deepEqual(imm.json, immJson);
  assert.deepEqual(imm.properties.map((p) => p.name), immJson.properties.map((p: { name: string }) => p.name));
  assert.deepEqual(imm.constraints.map((c) => c.name), immJson.constraints.map((c: { name: string }) => c.name));
  assert.ok(imm.properties.length > 40 && imm.constraints.length > 20);
  const job = m.profiles.find((p) => p.profileId === 'SMProfile-JobOrder')!;
  assert.deepEqual(job.properties, parse(real, T, job.path).properties);
  assert.deepEqual(m.payloads.map((f) => f.path), jsonFiles(real, T, 'standard/payloads'));
  // the documented compact models: no string profileId, a string modelId (real data: equipment-model.json)
  const compact = profilePaths.filter((p) => { const o = parse(real, T, p); return typeof o.profileId !== 'string' && typeof o.modelId === 'string'; });
  assert.ok(compact.includes('standard/profiles/equipment/equipment-model.json'));
  assert.deepEqual(m.models, compact.map((p) => ({ path: p, modelId: parse(real, T, p).modelId, json: parse(real, T, p) })));
  // every file the loader must refuse, computed from the files themselves
  const want: { path: string; message: string }[] = [];
  const all = git(real, 'ls-tree', '-r', '--name-only', T).trim().split('\n').filter((p) => p.endsWith('.json'));
  for (const p of all.filter((x) => x.startsWith('standard/profiles/') || x.startsWith('standard/payloads/') || x.startsWith('sites/'))) {
    let j: unknown;
    try { j = parse(real, T, p); } catch (e) { want.push({ path: p, message: `not JSON: ${(e as Error).message}` }); continue; }
    if (typeof j !== 'object' || j === null || Array.isArray(j)) { want.push({ path: p, message: 'not a JSON object' }); continue; }
    const o = j as Record<string, unknown>;
    if (p.startsWith('standard/profiles/') && typeof o['profileId'] !== 'string' && typeof o['modelId'] !== 'string') want.push({ path: p, message: 'no profileId' });
    if (/^sites\/[^/]+\/sources\//.test(p) && typeof o['sourceId'] !== 'string') want.push({ path: p, message: 'no sourceId' });
  }
  want.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  assert.ok(!m.problems.some((x) => x.path === 'standard/profiles/equipment/equipment-model.json'), 'the documented exception is no problem');
  assert.deepEqual(m.problems, want);
});

test('real model: sites, instances in file and array order, sources, every file below the site', async () => {
  const T = 'unsac/10.3.0';
  const m = await at(real, T);
  const siteNames = [...new Set(git(real, 'ls-tree', '-r', '--name-only', T, '--', 'sites').trim().split('\n').map((p) => p.split('/')[1]!))].sort();
  assert.deepEqual(m.sites.map((s) => s.name), siteNames);
  const w = m.sites.find((s) => s.name === 'werk1')!;
  const instFiles = jsonFiles(real, T, 'sites/werk1/instances');
  const want = instFiles.flatMap((f) => (parse(real, T, f).instances as { id: string }[]).map((i) => ({ ...i, file: f })));
  assert.deepEqual(w.instances, want);
  assert.ok(w.instances.some((i) => i.id === 'sgm-004' && i.partOf === 'sgm-line-a'));
  const srcFiles = jsonFiles(real, T, 'sites/werk1/sources');
  assert.deepEqual(w.sources.map((s) => s.path), srcFiles);
  assert.deepEqual(w.sources.map((s) => s.sourceId), srcFiles.map((f) => parse(real, T, f).sourceId));
  assert.deepEqual(w.files.map((f) => f.path), jsonFiles(real, T, 'sites/werk1'));
  assert.deepEqual(w.files.find((f) => f.path.endsWith('connections/hub.json'))!.json, parse(real, T, 'sites/werk1/connections/hub.json'));
});

test('two tags give each tag its own content', async () => {
  const p = 'sites/werk1/sources/rest/erp-customer-orders.json';
  const a = (await at(real, 'unsac/10.3.0')).sites.find((s) => s.name === 'werk1')!.sources.find((s) => s.path === p)!;
  const b = (await at(real, 'unsac/10.2.0')).sites.find((s) => s.name === 'werk1')!.sources.find((s) => s.path === p)!;
  assert.deepEqual(a.json, parse(real, 'unsac/10.3.0', p));
  assert.deepEqual(b.json, parse(real, 'unsac/10.2.0', p));
  assert.notDeepEqual(a.json, b.json);
});

test('broken, foreign and missing files become problems with their path; the rest still loads', async () => {
  const m = await at(small, 'unsac/1.0.0');
  assert.equal(m.contract, undefined);
  assert.deepEqual(m.convention, { path: 'standard/sync/uns-convention.json', json: { syncId: 'uns-convention' } });
  assert.deepEqual(m.profiles.map((p) => p.profileId), ['SMProfile-Bare', 'SMProfile-Good', 'SMProfile-Both'], 'a profileId wins over a modelId');
  assert.deepEqual(m.models, [
    { path: 'standard/profiles/a/acompact.json', modelId: 'SMProfile-ACompact', json: { modelId: 'SMProfile-ACompact' } },
    { path: 'standard/profiles/b/compact.json', modelId: 'SMProfile-Compact', json: { modelId: 'SMProfile-Compact', levels: [1, 2] } },
  ], 'by path; a modelId that is no string is no compact model');
  const good = m.profiles.find((p) => p.profileId === 'SMProfile-Good')!;
  assert.deepEqual(good.properties, [{ name: 'x', unit: 'CEL' }]);
  assert.deepEqual(good.constraints, [{ name: 'c1' }]);
  assert.deepEqual(m.profiles.find((p) => p.profileId === 'SMProfile-Bare')!.properties, []);
  assert.deepEqual(m.profiles.find((p) => p.profileId === 'SMProfile-Bare')!.constraints, []);
  assert.deepEqual(m.payloads.map((f) => f.path), ['standard/payloads/q.json']);
  assert.deepEqual(m.sites.map((s) => s.name), ['s1', 's2']);
  const s2 = m.sites.find((s) => s.name === 's2')!;
  assert.deepEqual(s2.instances, [
    { id: 'e', partOf: null, file: 'sites/s2/instances/i.json' },
    { id: 'm', partOf: 'e', class: 'SMProfile-Good', file: 'sites/s2/instances/i.json' },
  ]);
  assert.deepEqual(s2.sources.map((s) => s.sourceId), ['r1']);
  assert.deepEqual(s2.files.map((f) => f.path), ['sites/s2/instances/i.json', 'sites/s2/instances/j.json', 'sites/s2/sources/rest/nosid.json', 'sites/s2/sources/rest/r.json']);
  const s1 = m.sites.find((s) => s.name === 's1')!;
  assert.deepEqual(s1.files.map((f) => f.path), ['sites/s1/connections/hub.json']);
  assert.deepEqual(s1.instances, []);
  const problems = m.problems.map((p) => `${p.path} :: ${p.message.replace(/^(not JSON): .*/, '$1')}`);
  assert.deepEqual(problems, [
    'sites/s1/recipes/bad.json :: not JSON',
    'sites/s2/sources/rest/nosid.json :: no sourceId',
    'standard/contract.json :: missing',
    'standard/payloads/p.json :: not a JSON object',
    'standard/profiles/a/broken.json :: not JSON',
    'standard/profiles/a/noid.json :: no profileId',
    'standard/profiles/b/numid.json :: no profileId',
  ]);
  let expected = ''; try { JSON.parse('nope'); } catch (e) { expected = (e as Error).message; }
  assert.equal(m.problems[0]!.message, `not JSON: ${expected}`);
});

test('one openRepo reads each pack file once, however much it loads (a shared isomorphic-git cache)', async () => {
  const packs = readdirSync(join(real, '.git', 'objects', 'pack')).filter((f) => f.endsWith('.pack')).length;
  assert.ok(packs >= 1);
  let reads = 0;
  const orig = fs.promises.readFile;
  const counting = ((p: Parameters<typeof orig>[0], ...rest: unknown[]) => {
    if (String(p).endsWith('.pack')) reads++;
    return (orig as (...a: unknown[]) => ReturnType<typeof orig>)(p, ...rest);
  }) as typeof orig;
  fs.promises.readFile = counting;
  try {
    const repo = openRepo(real);
    const tags = await repo.tags();
    await loadModel(repo, tags.find((t) => t.name === 'unsac/10.3.0')!);
    await loadModel(repo, tags.find((t) => t.name === 'unsac/10.2.0')!);
  } finally {
    fs.promises.readFile = orig;
  }
  assert.ok(reads >= 1 && reads <= packs, `${reads} reads of ${packs} pack file(s)`);
});
