// UX-P7A oracle: collectPatterns + matchTopic (packages/model-match/src/patterns.ts) on the real model at unsac/10.3.0 and every
// subject of both hub recordings, plus hand-made models for the edge cases. // per-recording
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, ModelFile, JsonObject } from '@uns-explorer/model-git';
import { collectPatterns, matchTopic } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-match-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** a model with only a convention and the given site files */
function tiny(convention: JsonObject | undefined, files: ModelFile[]): Model {
  return {
    tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
    convention: convention && { path: 'standard/sync/uns-convention.json', json: convention },
    profiles: [], payloads: [], problems: [],
    sites: [{ name: 's1', instances: [], sources: [], files }],
  };
}

test('real model: routes of sites/werk1/sync first (by file, telemetry before transactional), then the convention ot, it', () => {
  const ps = collectPatterns(model, 'werk1');
  const w = model.sites.find((s) => s.name === 'werk1')!;
  const routeFiles = w.files.filter((f) => f.path.startsWith('sites/werk1/sync/'))
    .filter((f) => { const s = f.json['sink'] as JsonObject | undefined; return !!s && (!!s['subjectPatterns'] || !!s['topicPatterns']); });
  assert.ok(routeFiles.length >= 6, `${routeFiles.length} route files`);
  const routes = ps.filter((p) => p.file !== 'standard/sync/uns-convention.json');
  assert.deepEqual([...new Set(routes.map((p) => p.file))], routeFiles.map((f) => f.path));
  for (const f of routeFiles) {
    const mine = routes.filter((p) => p.file === f.path);
    assert.deepEqual(mine.map((p) => p.delivery), ['telemetry', 'transactional'], f.path);
    assert.ok(mine.every((p) => p.machine === f.json['machineId'] && p.world === 'ot'), f.path);
  }
  const cnc2 = routes.find((p) => p.machine === 'cnc-002' && p.delivery === 'telemetry')!;
  assert.deepEqual(cnc2, {
    pattern: 'factory/{site}/{machine}/telemetry/{attr}', separator: '/', delivery: 'telemetry', world: 'ot',
    file: 'sites/werk1/sync/mqtt/opcua-cnc-002-telemetry-to-mqtt.json', machine: 'cnc-002', connectionRef: 'mqtt-99',
  });
  const mtc = routes.find((p) => p.machine === 'cnc-mtc-01' && p.delivery === 'transactional')!;
  assert.equal(mtc.separator, '.');
  assert.equal(mtc.stream, 'FACTORY_TRANSACTIONAL');
  assert.equal(mtc.connectionRef, undefined, 'that route names a server, not a connectionRef');
  const conv = ps.slice(routes.length);
  assert.deepEqual(conv, [
    { pattern: 'factory.{site}.{machine}.telemetry.{attr}', separator: '.', delivery: 'telemetry', world: 'ot', stream: 'FACTORY_TELEMETRY', file: 'standard/sync/uns-convention.json', connectionRef: 'hub' },
    { pattern: 'factory.{site}.{machine}.event.{attr}', separator: '.', delivery: 'transactional', world: 'ot', stream: 'FACTORY_TRANSACTIONAL', file: 'standard/sync/uns-convention.json', connectionRef: 'hub' },
    { pattern: 'business.{enterprise}.{sourceId}.{entity}.{eventType}.{id}', separator: '.', delivery: 'transactional', world: 'it', stream: 'BUSINESS', file: 'standard/sync/uns-convention.json', connectionRef: 'hub' },
  ]);
});

for (const d of readdirSync(hubRoot).sort()) {
  test(`${d}: every factory subject matches its machine and delivery, every business subject its source, unsac subjects nothing`, () => {
    const ps = collectPatterns(model, 'werk1');
    const subjects = new Set(readFileSync(join(hubRoot, d, 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => (JSON.parse(l) as { subject: string }).subject));
    let ot = 0, it = 0;
    for (const s of subjects) {
      const lv = s.split('.');
      const m = matchTopic(s, ps, 'werk1');
      if (lv[0] === 'factory') {
        assert.ok(m, s);
        assert.equal(m.pattern.world, 'ot', s);
        assert.equal(m.tokens['machine'], lv[2], s);
        assert.equal(m.tokens['attr'], lv[4], s);
        assert.equal(m.pattern.delivery, lv[3] === 'telemetry' ? 'telemetry' : 'transactional', s);
        if (m.pattern.machine !== undefined) assert.equal(m.pattern.machine, lv[2], s);
        ot++;
      } else if (lv[0] === 'business') {
        assert.ok(m, s);
        assert.equal(m.pattern.world, 'it', s);
        assert.deepEqual(m.tokens, { enterprise: lv[1], sourceId: lv[2], entity: lv[3], eventType: lv[4], id: lv[5] }, s);
        it++;
      } else assert.equal(m, undefined, s);
    }
    assert.ok(ot > 30 && it > 10, `${ot} ot, ${it} it`);
  });
}

test('a route binds its machine: the first route file in the list does not take another machine\'s topic', () => {
  const ps = collectPatterns(model, 'werk1');
  const m1 = matchTopic('factory/werk1/cnc-002/telemetry/spindleSpeed', ps, 'werk1')!;
  assert.equal(m1.pattern.connectionRef, 'mqtt-99');
  assert.equal(m1.pattern.machine, 'cnc-002');
  const m2 = matchTopic('factory/werk1/sgm-004/event/status', ps, 'werk1')!;
  assert.equal(m2.pattern.file, 'sites/werk1/sync/mqtt/opcua-sgm-004-to-mqtt.json');
  assert.equal(m2.pattern.delivery, 'transactional');
  assert.equal(matchTopic('factory/werk1/unknown-9/telemetry/x', ps, 'werk1'), undefined, 'no MQTT route and the convention is NATS');
  const m3 = matchTopic('factory.werk1.unknown-9.telemetry.x', ps, 'werk1')!;
  assert.equal(m3.pattern.file, 'standard/sync/uns-convention.json', 'a machine without a route falls back to the convention');
});

test('levels: same count, literals equal, placeholders non-empty; the site filter', () => {
  const conv = { worlds: { ot: { sink: { connectionRef: 'hub', streams: { telemetry: 'T' }, subjectPatterns: { telemetry: 'factory.{site}.{machine}.telemetry.{attr}' } } } } };
  const ps = collectPatterns(tiny(conv, []), 's1');
  assert.deepEqual(ps, [{ pattern: 'factory.{site}.{machine}.telemetry.{attr}', separator: '.', delivery: 'telemetry', world: 'ot', stream: 'T', file: 'standard/sync/uns-convention.json', connectionRef: 'hub' }]);
  assert.deepEqual(matchTopic('factory.s1.m.telemetry.a', ps, 's1')?.tokens, { site: 's1', machine: 'm', attr: 'a' });
  assert.equal(matchTopic('factory.s1.m.telemetry.a.b', ps, 's1'), undefined, 'one level more');
  assert.equal(matchTopic('factory.s1.m.telemetry', ps, 's1'), undefined, 'one level less');
  assert.equal(matchTopic('plant.s1.m.telemetry.a', ps, 's1'), undefined, 'literal differs');
  assert.equal(matchTopic('factory.s1..telemetry.a', ps, 's1'), undefined, 'empty placeholder level');
  assert.equal(matchTopic('factory.s2.m.telemetry.a', ps, 's1'), undefined, 'another site');
  assert.equal(matchTopic('factory.s2.m.telemetry.a', ps)?.tokens['site'], 's2', 'no site filter');
  assert.equal(matchTopic('factory/s1/m/telemetry/a', ps, 's1'), undefined, 'the wrong separator');
});

test('no convention, a sync file without patterns, a route with only one delivery and both pattern kinds', () => {
  const files: ModelFile[] = [
    { path: 'sites/s1/sync/a.json', json: { syncType: 'polling' } },
    { path: 'sites/s1/sync/b.json', json: { machineId: 'm1', sink: { connectionRef: 'mq', topicPatterns: { transactional: 'p/{machine}/e/{attr}' } } } },
    { path: 'sites/s1/sync/c.json', json: { sink: { subjectPatterns: { telemetry: 'x.{machine}.{attr}' }, topicPatterns: { telemetry: 'x/{machine}/{attr}' }, streams: { transactional: 'TR' } } } },
    { path: 'sites/s1/connections/hub.json', json: { sink: { subjectPatterns: { telemetry: 'not.a.route' } } } },
  ];
  const ps = collectPatterns(tiny(undefined, files), 's1');
  assert.deepEqual(ps, [
    { pattern: 'p/{machine}/e/{attr}', separator: '/', delivery: 'transactional', world: 'ot', file: 'sites/s1/sync/b.json', machine: 'm1', connectionRef: 'mq' },
    { pattern: 'x.{machine}.{attr}', separator: '.', delivery: 'telemetry', world: 'ot', file: 'sites/s1/sync/c.json' },
    { pattern: 'x/{machine}/{attr}', separator: '/', delivery: 'telemetry', world: 'ot', file: 'sites/s1/sync/c.json' },
  ]);
  assert.equal(matchTopic('p/m2/e/a', ps), undefined, 'the route is for m1 only');
  assert.equal(matchTopic('p/m1/e/a', ps)?.pattern.machine, 'm1');
  assert.deepEqual(collectPatterns(tiny(undefined, files), 'nowhere'), [], 'an unknown site has no routes');
});
