// R0217-GAPS-FAST oracle (17.11.2026, owner: "die windows version hängt sich immer wieder auf"). Measured with the real handlers on the
// demo broker (~30,000 records): gaps() held the main process 54–59 s in one go (Windows: "not responding"), again 15 s after each answer.
// Cause: recordGaps drew linksOf per record — both directions, the declared links of EVERY source recomputed per record — where Gaps needs
// only the outgoing declared links. Here: the hub recording ×24 (≈30,000 records) on the real model; the answer is the same as linksOf
// gives, in well under a second.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex } from '@uns-explorer/records';
import { linksOf } from '@uns-explorer/relations';
import { recordGaps } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
const COPIES = 24;
let dir = '';
let model: Model;
let idx: RecordIndex;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'r0217-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  idx = createRecordIndex(model, 'werk1');
  const lines = readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n');
  for (let c = 0; c < COPIES; c++) {
    for (const l of lines) {
      const r = JSON.parse(l) as { subject: string; data: string; time: string };
      if (!r.subject.startsWith('business.')) continue;
      const lv = r.subject.split('.');
      // every copy its own records (own id and key value); the references keep their values: they find what the original found
      const value = JSON.parse(r.data) as JsonObject;
      const id = `${decodeURIComponent(lv[5]!)}${c === 0 ? '' : `~${c}`}`;
      idx.add({ topic: `${r.subject}~${c}`, sourceId: lv[2]!, eventType: lv[4]!, id, value, receivedAt: Date.parse(r.time) + c });
    }
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('R0217: recordGaps on ≈30,000 records answers in under 1.5 s (was ~2 ms per record: a minute on the demo broker)', () => {
  assert.ok(idx.all().length > 25000, `records: ${idx.all().length}`);
  const t0 = performance.now();
  recordGaps({ model, site: 'werk1', index: idx, programs: [] });
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `recordGaps took ${Math.round(ms)} ms`);
});

test('R0217: the broken keys are the ones linksOf draws (outgoing, declared: edge or model target)', () => {
  const g = recordGaps({ model, site: 'werk1', index: idx, programs: [] }).find((x) => x.kind === 'broken-keys')!;
  // the reference: linksOf on a sample of the copies is the same per copy, so copy 0 times COPIES is the whole
  const groups = new Map<string, { total: number; broken: Set<string>; n: number }>();
  for (const r of idx.all()) {
    if (r.id.includes('~')) continue;
    for (const l of linksOf(r, idx, model, 'werk1')) {
      if (l.direction !== 'out' || (l.basis !== 'edge' && l.basis !== 'target') || l.problem !== undefined || l.value === '') continue;
      const k = `${r.sourceId} ${l.relation} ${l.field} → ${l.targetIdProp}`;
      const e = groups.get(k) ?? { total: 0, broken: new Set<string>(), n: 0 };
      e.total += COPIES; if (!l.found) { e.n += COPIES; e.broken.add(l.value); }
      groups.set(k, e);
    }
  }
  const want = [...groups].filter(([, e]) => e.n > 0).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, e]) => `${k}: ${e.n} of ${e.total} find nothing (${[...e.broken].sort().slice(0, 3).join(', ')})`);
  assert.ok(want.length > 0);
  assert.deepEqual(g.items, want);
});
