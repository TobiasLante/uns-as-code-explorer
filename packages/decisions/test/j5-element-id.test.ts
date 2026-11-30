// 0.7.2-j J5 oracle (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass (a red line is a finding: ask opt-b3).
// Owner 17.11.2026: "im NATS ist die elemt_id falsch (explorer). wenn ich aber entities im explorer anschaue passt sie" · "ich will b - wir machen
// das jetzt sauber" · "hardcode ist verboten. es muss aus dem json erzeugt werden".
// From 0.7.2-j on every OT envelope (deviation, KPI, signal) carries element_id = the element id (the instance codes along partOf, the model's
// machine key — what Entities shows). Recordings and hubs of earlier releases carry the instance id. explainDecision reads BOTH:
//   X1 element_id = an element id of the site at that release (elementIdOf over the model's instances) → that instance: the same rule, band,
//      reads and receipt as the instance id gives; e.machine = the instance id (what the Explorer shows and joins on)
//   X2 element_id = an instance id (recordings before -j) → exactly as before (TWIN; explain.test.ts stays green unchanged)
//   X3 an element id that is no element of the site → the problem "machine <element_id> is not an instance at <release>", no band
//   X4 the receipt is the one of the RESOLVED instance (edge-<instance id>), never "edge-" + the path
//   X5 nothing hardcoded: a model whose tree differs (another code along partOf) resolves its own element id, not the werk1 form
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, ReleaseTag, JsonObject, ModelRepo, Constraint } from '@uns-explorer/model-git';
import { elementIdOf } from '@uns-explorer/views';
import { releaseTagOf, explainDecision } from '../src/index.ts';
import type { BrokerMessage, Explanation } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let repo: ModelRepo;
let tags: ReleaseTag[];
const models = new Map<string, Model>();
let msgs: BrokerMessage[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-j5-'));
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
const pick = (e: Explanation) => ({ machine: e.machine, rule: e.rule?.name, reads: e.reads, band: e.band, ruleInCurrent: e.ruleInCurrent, receipt: e.receipt, problems: e.problems });

test('X1/X2/X4 every recorded decision explained the same with the instance id and with its element id', async () => {
  const receipts = msgs.filter((m) => m.topic.startsWith('unsac.receipt.'));
  const decisions = msgs.filter((m) => /^factory\.werk1\.[^.]+\.event\.deviation_/.test(m.topic));
  const current = await modelAt('unsac/10.3.0');
  let compared = 0;
  for (const d of decisions) {
    const tag = releaseTagOf(d.payload['releaseVersion'] as string, tags);
    if (!tag) continue;
    const m = await modelAt(tag.name);
    const id = d.payload['element_id'] as string;
    const el = elementIdOf(m, 'werk1', id);
    assert.ok(el !== undefined && el !== id && el.includes('.'), `the model at ${tag.name} gives ${id} an element id with dots (got ${el})`);
    const ctx = { site: 'werk1', tags, modelAtRelease: m, currentModel: current, receipts };
    const byId = explainDecision(d, ctx);
    const byEl = explainDecision({ ...d, payload: { ...d.payload, element_id: el! } }, ctx);
    assert.deepEqual(pick(byEl), pick(byId), `${d.topic}: element id ${el} explains as instance ${id}`);
    assert.equal(byEl.machine, id, 'e.machine is the instance id');
    assert.equal(byEl.receipt?.consumerId, `edge-${id}`, 'X4 the receipt of the resolved instance');
    compared++;
  }
  assert.ok(compared >= 10, `${compared} decisions compared`);
});

// hand-made: a small tree, codes along partOf
const tag = (v: string, commit: string): ReleaseTag => ({ name: `unsac/${v}`, version: v, commit, date: 'd', author: 'a', subject: 's' });
const T = [tag('1.0.0', 'c1')];
const rule: Constraint = { name: 'r', require: { attr: 'temp', op: 'between', valueFrom: 'recipe:k' } };
const treeModel = (codes: [string, string, string]): Model => ({
  tag: T[0]!, profiles: [{ path: 'p', profileId: 'P', json: {}, properties: [], constraints: [rule] }], payloads: [], problems: [],
  sites: [{ name: 's', sources: [],
    instances: [
      { id: 'ent', partOf: null, file: 'i', class: 'E', code: codes[0] },
      { id: 'site', partOf: 'ent', file: 'i', class: 'S', code: codes[1] },
      { id: 'm1', partOf: 'site', file: 'i', class: 'P', code: codes[2] },
    ] as unknown as Model['sites'][number]['instances'],
    files: [{ path: 'sites/s/settings/m1.json', json: { instanceRef: 'm1', values: { 'recipe:k': [1, 2] } } }] }],
});
const dec = (element_id: string): BrokerMessage => ({ topic: 'x.event.deviation_r', payload: { ruleId: 'r', value: 'raised', element_id, definedIn: 'P', releaseVersion: '1.0.0' }, receivedAt: 1 });
const rc = (consumerId: string): BrokerMessage => ({ topic: `unsac.receipt.${consumerId}`, payload: { consumerId, commit: 'c1', accepted: true }, receivedAt: 5 });

test('X1 hand-made: the element id resolves to the instance, its band and its receipt', () => {
  const at = treeModel(['factory', 'w1', 'm-1']);
  const e = explainDecision(dec('factory.w1.m-1'), { site: 's', tags: T, modelAtRelease: at, receipts: [rc('edge-m1'), rc('edge-factory.w1.m-1')] });
  assert.deepEqual([e.machine, e.band?.band, e.receipt?.consumerId, e.problems], ['m1', [1, 2], 'edge-m1', []]);
});

test('X3 an element id that is not in the tree is a problem, no band', () => {
  const at = treeModel(['factory', 'w1', 'm-1']);
  const e = explainDecision(dec('factory.w1.m-9'), { site: 's', tags: T, modelAtRelease: at, receipts: [] });
  assert.deepEqual([e.band, e.problems], [undefined, ['machine factory.w1.m-9 is not an instance at unsac/1.0.0']]);
});

test('X5 another tree: its own element id resolves, the werk1-shaped one does not', () => {
  const at = treeModel(['acme', 'plant-7', 'cell-9']);
  assert.deepEqual(explainDecision(dec('acme.plant-7.cell-9'), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).problems, []);
  assert.equal(explainDecision(dec('acme.plant-7.cell-9'), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).machine, 'm1');
  assert.equal(explainDecision(dec('factory.w1.m-1'), { site: 's', tags: T, modelAtRelease: at, receipts: [] }).problems.length, 1);
});

test('X2 TWIN the instance id still resolves (recordings before 0.7.2-j)', () => {
  const at = treeModel(['factory', 'w1', 'm-1']);
  const e = explainDecision(dec('m1'), { site: 's', tags: T, modelAtRelease: at, receipts: [rc('edge-m1')] });
  assert.deepEqual([e.machine, e.band?.band, e.receipt?.consumerId, e.problems], ['m1', [1, 2], 'edge-m1', []]);
});
