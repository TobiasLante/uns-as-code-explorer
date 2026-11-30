// UX-P8C oracle: linksOf finds the incoming links with index.where — never index.all() (which made gaps() take 11 s on the hub).
// Every record of the hub recording on the real model: the same links as a full scan computes, with all() forbidden.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex, BusinessRecord } from '@uns-explorer/records';
import { linksOf } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let idx: RecordIndex;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-links-views-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  idx = createRecordIndex(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; data: string; time: string };
    if (!r.subject.startsWith('business.')) continue;
    const lv = r.subject.split('.');
    idx.add({ topic: r.subject, sourceId: lv[2]!, eventType: lv[4]!, id: decodeURIComponent(lv[5]!), value: JSON.parse(r.data), receivedAt: Date.parse(r.time) });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));
const ids = (rs: BusinessRecord[]) => rs.map((r) => `${r.sourceId}/${r.id}`);

test('every recorded record: the incoming links equal a full scan, and linksOf never calls all()', () => {
  const every = idx.all();
  assert.ok(every.length > 100);
  const noAll: RecordIndex = { ...idx, add: idx.add, get: idx.get, byKey: idx.byKey, where: idx.where, all: () => { throw new Error('linksOf called all()'); } };
  const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
  let incoming = 0;
  for (const r of every) {
    const links = linksOf(r, noAll, model, 'werk1');
    const want = linksOf(r, idx, model, 'werk1');
    assert.deepEqual(links.map((l) => [l.relation, l.direction, l.field, ids(l.records)]), want.map((l) => [l.relation, l.direction, l.field, ids(l.records)]), r.topic);
    for (const l of links.filter((x) => x.direction === 'in')) {
      incoming++;
      const scan = every.filter((x) => x.sourceId === l.records[0]!.sourceId && x !== r && text(x.data[l.field]) === r.keyValue);
      assert.deepEqual(ids(l.records), ids(scan), `${r.topic} ← ${l.relation}`);
    }
  }
  assert.ok(incoming > 20, `incoming links checked: ${incoming}`);
});
