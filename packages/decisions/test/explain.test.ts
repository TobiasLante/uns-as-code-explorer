// UX-P9 oracle: releaseTagOf + explainDecision (packages/decisions/src/explain.ts) — every DeviationResult of the hub recording after
// the hotfix against the real model git (releases 1.0.0, 10.1.0, 10.2.0, 10.3.0 are in it; 11.0.0 is not), and hand-made cases.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, ReleaseTag, JsonObject, ModelRepo, Constraint } from '@uns-explorer/model-git';
import { bandOf } from '@uns-explorer/model-match';
import { releaseTagOf, explainDecision } from '../src/index.ts';
import type { BrokerMessage } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let repo: ModelRepo;
let tags: ReleaseTag[];
const models = new Map<string, Model>();
let msgs: BrokerMessage[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-decisions-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  repo = openRepo(dir);
  tags = await repo.tags();
  msgs = readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l) as { subject: string; data: string; time: string })
    .flatMap((r) => { try { return [{ topic: r.subject, payload: JSON.parse(r.data) as JsonObject, receivedAt: Date.parse(r.time) }]; } catch { return []; } });
});
after(() => rmSync(dir, { recursive: true, force: true }));
async function modelAt(name: string): Promise<Model> {
  if (!models.has(name)) models.set(name, await loadModel(repo, tags.find((t) => t.name === name)!));
  return models.get(name)!;
}

test('releaseTagOf: "unsac/x.y.z" by name, "x.y.z" by version, unknown → undefined', () => {
  assert.equal(releaseTagOf('unsac/10.2.0', tags)?.commit.slice(0, 7), 'ca05ef5');
  assert.equal(releaseTagOf('10.2.0', tags)?.name, 'unsac/10.2.0');
  assert.equal(releaseTagOf('1.0.0', tags)?.name, 'unsac/1.0.0');
  assert.equal(releaseTagOf('unsac/11.0.0', tags), undefined, 'not in the bundle');
  assert.equal(releaseTagOf('unsac/site/werk1/7.1.0', tags), undefined, 'not a release tag');
  assert.equal(releaseTagOf('', tags), undefined);
});

test('every recorded decision of a machine: rule at its release, reads, band, current state; a release the git lacks is a problem', async () => {
  const receipts = msgs.filter((m) => m.topic.startsWith('unsac.receipt.'));
  const decisions = msgs.filter((m) => /^factory\.werk1\.[^.]+\.event\.deviation_/.test(m.topic));
  assert.ok(decisions.length > 20);
  const current = await modelAt('unsac/10.3.0');
  let explained = 0, missingRelease = 0;
  for (const d of decisions) {
    const p = d.payload;
    const rv = p['releaseVersion'] as string;
    const tag = releaseTagOf(rv, tags);
    const e = explainDecision(d, { site: 'werk1', tags, modelAtRelease: tag && await modelAt(tag.name), currentModel: current, receipts });
    assert.equal(e.ruleId, p['ruleId']);
    assert.equal(e.value, p['value']);
    assert.equal(e.at, p['timestamp']);
    assert.equal(e.machine, p['element_id']);
    assert.equal(e.profileId, p['definedIn']);
    assert.deepEqual(e.observed, typeof p['observed'] === 'string' ? JSON.parse(p['observed'] as string) : p['observed']);
    if (!tag) {
      missingRelease++;
      assert.equal(e.release, undefined);
      assert.deepEqual(e.problems, [`release ${rv} is not in the model git`]);
      assert.equal(e.ruleInCurrent, 'unknown');
      continue;
    }
    const m = await modelAt(tag.name);
    const prof = m.profiles.find((x) => x.profileId === p['definedIn'])!;
    const rule = prof.constraints.find((c) => c.name === p['ruleId'])!;
    assert.deepEqual(e.rule, rule, d.topic);
    const req = rule['require'] as JsonObject, when = rule['when'] as JsonObject | undefined;
    assert.deepEqual(e.reads, [...new Set([req['attr'], when?.['attr']].filter((x): x is string => typeof x === 'string'))]);
    const inst = m.sites.find((s) => s.name === 'werk1')!.instances.find((i) => i.id === p['element_id'])!;
    assert.deepEqual(e.band, bandOf(m, 'werk1', inst, prof, rule));
    const cur = current.profiles.find((x) => x.profileId === p['definedIn'])?.constraints.find((c) => c.name === p['ruleId']);
    assert.equal(e.ruleInCurrent, cur === undefined ? 'missing' : JSON.stringify(cur) === JSON.stringify(rule) ? 'same' : 'changed', d.topic);
    assert.equal(e.receipt?.consumerId, `edge-${p['element_id']}`);
    assert.equal(e.receipt?.sameRelease, e.receipt?.commit === tag.commit);
    assert.deepEqual(e.problems, []);
    explained++;
  }
  assert.ok(explained >= 10 && missingRelease >= 10, `${explained} explained, ${missingRelease} with a release the git lacks`);
});

// hand-made
const tag = (v: string, commit: string): ReleaseTag => ({ name: `unsac/${v}`, version: v, commit, date: 'd', author: 'a', subject: 's' });
const T = [tag('2.0.0', 'c2'), tag('1.0.0', 'c1')];
const rule = (name: string, extra: JsonObject = {}): Constraint => ({ name, require: { attr: 'temp', op: 'between', valueFrom: 'recipe:k' }, when: { attr: 'run', op: 'eq', value: true }, ...extra });
const model = (rules: Constraint[], settings = true): Model => ({
  tag: T[1]!, profiles: [{ path: 'p', profileId: 'P', json: {}, properties: [], constraints: rules }], payloads: [], problems: [],
  sites: [{ name: 's', instances: [{ id: 'm1', partOf: null, file: 'i', class: 'P' }], sources: [],
    files: settings ? [{ path: 'sites/s/settings/m1.json', json: { instanceRef: 'm1', values: { 'recipe:k': [1, 2] } } }] : [] }],
});
const dec = (payload: JsonObject, receivedAt = Date.parse('2026-10-22T10:00:00.000Z')): BrokerMessage =>
  ({ topic: 'f.s.m1.event.deviation_r', payload: { ruleId: 'r', value: 'raised', element_id: 'm1', definedIn: 'P', releaseVersion: '1.0.0', ...payload }, receivedAt });
const rc = (consumerId: string, commit: string, receivedAt: number, accepted = true): BrokerMessage => ({ topic: `unsac.receipt.${consumerId}`, payload: { consumerId, commit, accepted }, receivedAt });

test('the rule, its band, its reads; changed / same / missing in the current model', () => {
  const at = model([rule('r')]);
  const e = explainDecision(dec({ timestamp: '2026-10-22T09:59:59.000Z', severity: 'warning', ruleVersion: '3.0.0', observed: '{"temp":5}' }),
    { site: 's', tags: T, modelAtRelease: at, currentModel: model([rule('r', { severity: 'alarm' })]), receipts: [] });
  assert.deepEqual([e.release?.name, e.rule?.name, e.reads, e.band, e.ruleInCurrent, e.severity, e.ruleVersion, e.observed, e.at],
    ['unsac/1.0.0', 'r', ['temp', 'run'], { origin: 'settings', band: [1, 2], file: 'sites/s/settings/m1.json', key: 'recipe:k' }, 'changed', 'warning', '3.0.0', { temp: 5 }, '2026-10-22T09:59:59.000Z']);
  assert.equal(explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, currentModel: model([rule('r')]), receipts: [] }).ruleInCurrent, 'same');
  assert.equal(explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, currentModel: model([]), receipts: [] }).ruleInCurrent, 'missing');
  assert.equal(explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).ruleInCurrent, 'unknown', 'no current model');
  const noTs = explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, receipts: [] });
  assert.equal(noTs.at, '2026-10-22T10:00:00.000Z', 'no timestamp → the receive time');
  assert.equal(explainDecision(dec({ observed: 'not json' }), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).observed, 'not json');
  assert.deepEqual(explainDecision(dec({ observed: { a: 1 } }), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).observed, { a: 1 });
  assert.equal(explainDecision(dec({ observed: undefined as unknown as JsonObject }), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).observed, undefined);
  const reads1 = explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: model([rule('r', { when: { attr: 'temp' } })]), receipts: [] }).reads;
  assert.deepEqual(reads1, ['temp'], 'unique');
  assert.deepEqual(explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: model([{ name: 'r' }]), receipts: [] }).reads, [], 'no require, no when');
});

test('problems: the release, the rule, the machine', () => {
  const at = model([rule('r')]);
  assert.deepEqual(explainDecision(dec({ releaseVersion: '9.9.9' }), { site: 's', tags: T, receipts: [] }).problems, ['release 9.9.9 is not in the model git']);
  assert.deepEqual(explainDecision(dec({ releaseVersion: undefined as unknown as JsonObject }), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).problems, ['the decision names no release']);
  assert.deepEqual(explainDecision(dec({ ruleId: 'other' }), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).problems, ['rule other is not in P at unsac/1.0.0']);
  assert.deepEqual(explainDecision(dec({ definedIn: 'Q' }), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).problems, ['rule r is not in Q at unsac/1.0.0']);
  const noInst = explainDecision(dec({ element_id: 'm9' }), { site: 's', tags: T, modelAtRelease: at, receipts: [] });
  assert.deepEqual([noInst.problems, noInst.band, noInst.rule?.name], [['machine m9 is not an instance at unsac/1.0.0'], undefined, 'r']);
  assert.deepEqual(explainDecision(dec({}), { site: 's', tags: T, receipts: [] }).problems, ['the model at unsac/1.0.0 is not loaded'], 'tag known, model not given');
});

test('receipt: the latest of edge-<machine>, its commit against the release commit; other consumers ignored', () => {
  const at = model([rule('r')]);
  const r = [rc('edge-m1', 'c1', 100), rc('edge-m1', 'c2', 300), rc('edge-m1', 'c1', 200, false), rc('it-erp', 'c1', 999), rc('edge-m2', 'c1', 999)];
  const e = explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, receipts: r });
  assert.deepEqual(e.receipt, { consumerId: 'edge-m1', commit: 'c2', accepted: true, sameRelease: false });
  const e2 = explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, receipts: r.slice(0, 1) });
  assert.deepEqual(e2.receipt, { consumerId: 'edge-m1', commit: 'c1', accepted: true, sameRelease: true });
  assert.equal(explainDecision(dec({}), { site: 's', tags: T, modelAtRelease: at, receipts: [rc('it-erp', 'c1', 1)] }).receipt, undefined);
  const noRel = explainDecision(dec({ releaseVersion: '9.9.9' }), { site: 's', tags: T, receipts: r.slice(0, 1) });
  assert.equal(noRel.receipt?.sameRelease, false, 'no release → never the same');
});
