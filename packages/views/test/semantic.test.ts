// UX-P11C oracle: semanticRows (packages/views/src/semantic.ts) — the hub recording after the hotfix replayed into a session with the
// real model at unsac/10.3.0; expectations from the model files and the session.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, Instance } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { semanticRows, valueText } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-sem-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    s.ingest({ topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const w = () => model.sites.find((x) => x.name === 'werk1')!;
const kids = (id: string | null) => w().instances.filter((i) => (id === null ? i.partOf === null || !w().instances.some((x) => x.id === i.partOf) : i.partOf === id));

test('no model → no rows; collapsed: the root instances and the IT header', () => {
  const bare = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  assert.deepEqual(semanticRows(bare, new Set()), []);
  const rows = semanticRows(s, new Set());
  assert.deepEqual(rows.map((r) => r.key), [...kids(null).map((i) => `i:${i.id}`), 'it']);
  const f = rows[0]!;
  const fi = kids(null)[0]!;
  assert.deepEqual([f.kind, f.label, f.depth, f.level, f.hasChildren, f.expanded], ['level', fi.id, 0, fi['equipmentLevel'], true, false]);
  const it = rows.at(-1)!;
  assert.deepEqual([it.kind, it.label, it.depth, it.hasChildren, it.expanded], ['it-header', 'IT sources', 0, true, false]);
});

test('expanded down to sgm-004: levels in partOf order, the machine, then its properties with value, unit and delivery', () => {
  const chain: string[] = [];
  let at: Instance | undefined = w().instances.find((i) => i.id === 'sgm-004');
  while (at) { chain.unshift(at.id); at = w().instances.find((i) => i.id === at!.partOf); }
  const exp = new Set(chain.map((id) => `i:${id}`));
  const rows = semanticRows(s, exp);
  const mi = rows.findIndex((r) => r.key === 'i:sgm-004');
  const m = rows[mi]!;
  const inst = w().instances.find((i) => i.id === 'sgm-004')!;
  assert.deepEqual([m.kind, m.depth, m.sub, m.level, m.profile, m.noData, m.expanded], ['machine', chain.length - 1, inst['name'], inst['equipmentLevel'], inst['class'], undefined, true]);
  const prof = model.profiles.find((p) => p.profileId === inst['class'])!;
  const props = rows.slice(mi + 1, mi + 1 + prof.properties.length);
  assert.deepEqual(props.map((r) => r.label), prof.properties.map((p) => p.name));
  assert.ok(props.every((r) => r.kind === 'property' && r.depth === m.depth + 1 && r.profile === prof.profileId && r.key === `p:sgm-004:${r.label}`));
  for (const r of props) {
    const p = prof.properties.find((x) => x.name === r.label)!;
    assert.equal(r.delivery, p['delivery'] === 'telemetry' ? 'T' : 'E', r.label);
    assert.equal(r.unit, typeof p['unit'] === 'string' ? p['unit'] : undefined, r.label);
    const ts = s.topics().filter((t) => t.resolution?.kind === 'property' && t.resolution.instance.id === 'sgm-004' && t.resolution.property.name === r.label);
    if (ts.length === 0) { assert.deepEqual([r.noData, r.value, r.at], [true, undefined, undefined], r.label); continue; }
    assert.equal(r.at, Math.max(...ts.map((t) => t.samples.at(-1)!.receivedAt)), r.label);
    if (ts.length === 1) { assert.equal(r.value, ts[0]!.last?.ok ? valueText(ts[0]!.last.value) : undefined, r.label); continue; }
    const nums = ts.flatMap((t) => { const v = t.last?.ok ? (t.last.value as { value?: unknown }).value : undefined; return typeof v === 'number' ? [v] : []; });
    const lo = Math.min(...nums), hi = Math.max(...nums);
    assert.equal(r.value, lo === hi ? String(lo) : `${lo} … ${hi}`, r.label);
  }
  assert.ok(props.some((r) => r.label === 'hotrunnerTempC' && r.value?.includes(' … ')), 'the ×8 property shows a range');
  assert.ok(props.some((r) => r.noData) && props.some((r) => !r.noData));
  const silent = rows.find((r) => r.key === 'i:sgm-005')!;
  assert.deepEqual([silent.kind, silent.noData], ['machine', true], 'a machine no topic resolves to');
  assert.equal(rows[mi + 1 + prof.properties.length]?.key, 'i:sgm-005', 'the next sibling follows the properties');
});

test('the IT sources: one row each, with the number of records and the newest receive time', () => {
  const rows = semanticRows(s, new Set(['it']));
  const src = rows.filter((r) => r.kind === 'source');
  // only the IT sources: the profile's category is in convention.worlds.it.categories (OPC UA / MTConnect sources are OT)
  const itCats = ((model.convention!.json['worlds'] as Record<string, Record<string, unknown>>)['it']!['categories']) as string[];
  const it = w().sources.filter((x) => itCats.includes(model.profiles.find((p) => p.profileId === x.json['profileRef'])?.json['category'] as string));
  assert.equal(it.length, 18);
  assert.deepEqual(src.map((r) => r.key), it.map((x) => `s:${x.sourceId}`));
  const recs = s.records()!.all();
  for (const r of src) {
    const sid = r.label;
    const mine = recs.filter((x) => x.sourceId === sid);
    assert.equal(r.sub, w().sources.find((x) => x.sourceId === sid)!.json['profileRef']);
    assert.equal(r.depth, 1);
    if (mine.length === 0) { assert.deepEqual([r.noData, r.value, r.at], [true, undefined, undefined], sid); continue; }
    assert.deepEqual([r.value, r.at, r.noData], [`${mine.length} records`, Math.max(...mine.map((x) => x.receivedAt)), undefined], sid);
  }
  assert.ok(src.some((r) => r.noData) && src.some((r) => !r.noData));
});
