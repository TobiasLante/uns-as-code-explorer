// 0.3.0 (QA journey on the live demo broker, ~178 k topics: main-process stalls of 1.0–3.1 s; --trace-gc: major GCs of 440–1076 ms on a
// ~500 MB live heap, almost all of it marking — and marking costs per object and per pointer): the app kept ~1.7 KB in ~30 heap objects per
// topic (the decoded message next to its value, a path array per tree node, empty lists per topic, one key string per record and per key
// value, a list of one per key value, …). Here the recorded plant and every 6th message of the synthetic plant (~48 k topics, the same mix of
// records and signals as the demo broker) go into the app's session with the model; the live heap per topic after a full collection stays
// at the new level: bytes, heap objects and pointers (the counts from the header of a heap snapshot before and after — never parsed whole).
// Measured in a child process with --expose-gc (heap-per-topic.ts); e61f6e3: 1,653 B, 30.1 objects, 125.9 pointers per topic.
import { test } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { HeapPerTopic } from './heap-per-topic.ts';

const app = join(import.meta.dirname, '..');

test('H1 ~48 k topics of the plant in the session: under 1,200 bytes, 18 heap objects and 95 pointers per topic after a full collection', { timeout: 600_000 }, (t) => {
  const out = execFileSync(process.execPath, ['--expose-gc', '--import', 'tsx', join(import.meta.dirname, 'heap-per-topic.ts'), '6', '--snapshots', '--json'], { cwd: app, encoding: 'utf8', maxBuffer: 1 << 20 });
  const r = JSON.parse(out.trim().split('\n').at(-1)!) as HeapPerTopic;
  const message = `${r.topics} topics: ${r.bytesPerTopic.toFixed(0)} B, ${r.objectsPerTopic!.toFixed(1)} objects, ${r.edgesPerTopic!.toFixed(1)} pointers per topic (used heap ${r.heapMB.toFixed(0)} MB)`;
  t.diagnostic(message);
  assert.ok(r.topics > 40_000, message);
  assert.ok(r.bytesPerTopic < 1200, message);
  assert.ok(r.objectsPerTopic! < 18, message);
  assert.ok(r.edgesPerTopic! < 95, message);
});
