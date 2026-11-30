// 0.3.0 (QA journey on the live demo broker: main-process stalls of 1.0–3.1 s; --trace-gc: major GCs of 440–1076 ms on a ~500 MB live heap,
// almost all of it marking — and marking costs per object and pointer, not per byte): how much live heap the app keeps per topic.
// The recorded plant plus the synthetic plant of r030-plant-data.ts (every step-th message: the same mix of records and signals) ingested
// into the app's own session with the model; the used heap after a full collection before and after, the difference per topic. With
// snapshots: a heap snapshot before and after, its node and edge counts read from the header — the file is never parsed as a whole (a
// JSON.parse of a ~500 MB snapshot took 4.6 GB and the host with it). With --types: the snapshots streamed, the count per object type.
//   node --expose-gc --import tsx apps/desktop/test/heap-per-topic.ts [step=6] [--snapshots] [--types] [--json]
// Run it inside a memory cap (systemd-run --user --scope -p MemoryMax=2500M -p MemorySwapMax=0). Shared by r030-heap-per-topic.test.ts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getHeapStatistics, writeHeapSnapshot } from 'node:v8';
import { plant } from './r030-plant-data.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const BR = 'fixture-core640-9bc9622';
type H = Record<string, (...a: unknown[]) => Promise<any>>;

interface Counts { nodes: number; edges: number; byKind?: Map<string, { n: number; bytes: number; edges: number }> }

/** a snapshot's node and edge count from its header; with types, the snapshot streamed (never parsed whole): the count per type and name */
function countsOf(file: string, types: boolean): Counts {
  const fd = openSync(file, 'r');
  try {
    const CH = 1 << 20;
    const buf = Buffer.alloc(CH);
    let len = readSync(fd, buf, 0, CH, 0);
    const head = buf.toString('utf8', 0, Math.min(len, 65536));
    const at = head.indexOf('"nodes":[');
    assert.ok(at > 0, 'snapshot header');
    const meta = JSON.parse(head.slice('{"snapshot":'.length, head.lastIndexOf('}', at) + 1)) as { meta: { node_fields: string[]; node_types: [string[]] }; node_count: number; edge_count: number };
    const out: Counts = { nodes: meta.node_count, edges: meta.edge_count };
    if (!types) return out;
    const nf = meta.meta.node_fields.length, ti = meta.meta.node_fields.indexOf('type'), ni = meta.meta.node_fields.indexOf('name'), si = meta.meta.node_fields.indexOf('self_size'), ei = meta.meta.node_fields.indexOf('edge_count');
    const typeNames = meta.meta.node_types[0];
    const type = new Uint8Array(meta.node_count), name = new Uint32Array(meta.node_count), size = new Uint32Array(meta.node_count), edges = new Uint32Array(meta.node_count);
    let pos = 0; // file offset of buf[0]
    let i = Buffer.byteLength(head.slice(0, at + '"nodes":['.length));
    const next = (): boolean => { pos += len; len = readSync(fd, buf, 0, CH, pos); i = 0; return len > 0; };
    // the nodes: integers until "]"
    let field = 0, node = 0, num = 0, inNum = false;
    for (;;) {
      if (i >= len && !next()) throw new Error('snapshot ends in nodes');
      const c = buf[i++]!;
      if (c >= 48 && c <= 57) { num = num * 10 + (c - 48); inNum = true; continue; }
      if (inNum) {
        if (field === ti) type[node] = num; else if (field === ni) name[node] = num; else if (field === si) size[node] = num; else if (field === ei) edges[node] = num;
        if (++field === nf) { field = 0; node++; }
        num = 0; inNum = false;
      }
      if (c === 93) break; // ]
    }
    assert.equal(node, meta.node_count);
    // the names worth a string: not of strings and numbers (their name is the value)
    const plain = new Set(['string', 'concatenated string', 'sliced string', 'number', 'bigint']);
    // HEAP_PATTERNS="concatenated string,sliced string": those strings counted by their text with the digits as # (to see what they are)
    const patterned = new Set((process.env['HEAP_PATTERNS'] ?? '').split(',').filter((x) => x !== ''));
    const needed = new Set<number>();
    for (let k = 0; k < node; k++) if (!plain.has(typeNames[type[k]!]!) || patterned.has(typeNames[type[k]!]!)) needed.add(name[k]!);
    // skip to "strings":[
    const key = Buffer.from('"strings":[');
    let matched = 0;
    for (;;) {
      if (i >= len && !next()) throw new Error('snapshot without strings');
      const c = buf[i++]!;
      matched = c === key[matched] ? matched + 1 : c === key[0] ? 1 : 0;
      if (matched === key.length) break;
    }
    // the strings: only the needed ones decoded
    const strings = new Map<number, string>();
    let idx = 0, inStr = false, esc = false, parts: Buffer[] = [], start = 0;
    for (;;) {
      if (i >= len) {
        if (inStr && needed.has(idx)) parts.push(Buffer.from(buf.subarray(start, len)));
        if (!next()) break;
        start = 0;
      }
      const c = buf[i++]!;
      if (!inStr) { if (c === 34) { inStr = true; start = i - 1; parts = []; } else if (c === 93) break; continue; }
      if (esc) { esc = false; continue; }
      if (c === 92) { esc = true; continue; }
      if (c === 34) {
        if (needed.has(idx)) { parts.push(Buffer.from(buf.subarray(start, i))); strings.set(idx, (JSON.parse(Buffer.concat(parts).toString('utf8')) as string).slice(0, 60)); }
        idx++; inStr = false;
      }
    }
    const byKind = new Map<string, { n: number; bytes: number; edges: number }>();
    for (let k = 0; k < node; k++) {
      const t = typeNames[type[k]!]!;
      const kk = patterned.has(t) ? `${t}:${(strings.get(name[k]!) ?? '?').replace(/\d+/g, '#')}` : plain.has(t) ? t : `${t}:${strings.get(name[k]!) ?? '?'}`;
      const e = byKind.get(kk);
      if (e === undefined) byKind.set(kk, { n: 1, bytes: size[k]!, edges: edges[k]! }); else { e.n++; e.bytes += size[k]!; e.edges += edges[k]!; }
    }
    out.byKind = byKind;
    return out;
  } finally { closeSync(fd); }
}

/** the used heap after a full collection (needs --expose-gc) */
function usedAfterGc(): number {
  const gc = (globalThis as { gc?: () => void }).gc;
  assert.ok(gc !== undefined, 'run node with --expose-gc');
  gc(); gc();
  return getHeapStatistics().used_heap_size;
}

export interface HeapPerTopic {
  topics: number; heapMB: number; bytesPerTopic: number;
  /** with snapshots: heap objects and pointers per topic */
  objectsPerTopic?: number; edgesPerTopic?: number;
  /** per object type: objects, bytes and pointers (from it) per topic */
  byKind?: [string, number, number, number][];
}

/** the app's session with every step-th message of the plant: the live heap bytes (and with snapshots: objects and pointers) per topic */
export async function measure(step = 6, o: { snapshots?: boolean; types?: boolean } = {}): Promise<HeapPerTopic> {
  const snaps = o.snapshots === true || o.types === true;
  const dir = mkdtempSync(join(tmpdir(), 'ux-r030-heap-'));
  try {
    const m = mkdtempSync(join(dir, 'model-'));
    execFileSync('git', ['init', '-q', m]);
    execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
    execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
    const claudeDir = join(dir, 'claude-dir');
    mkdirSync(claudeDir, { recursive: true });
    let recorded = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; });
    const { createHandlers } = await import('../src/main/handlers.ts');
    const h = createHandlers({ claude: { find: () => undefined, workDir: join(dir, 'work') }, claudeDir, mcp: undefined } as never) as unknown as H;
    assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
    assert.equal((await h['ingestForTest']!(recorded)).ok, true);
    // the baseline settled: the recording gone, the app's lazy views made once (what goes between the two readings is the plant's)
    recorded = [];
    await h['follow']!('erp-production-orders', 'CO-FILL-0');
    // the snapshots read once both are written: nothing of the first one's reading is on the heap of the second
    const snap = (name: string): string => writeHeapSnapshot(join(dir, name));
    const read = (f: string | undefined): Counts | undefined => { if (f === undefined) return undefined; try { return countsOf(f, o.types === true); } finally { rmSync(f, { force: true }); } };
    const used0 = usedAfterGc();
    const f0 = snaps ? snap('a.heapsnapshot') : undefined;
    let batch: { topic: string; payload: string; receivedAt: number }[] = [];
    let n = 0, topics = 0;
    for (const x of plant()) {
      if (n++ % step !== 0) continue;
      // the topic as a broker hands it over: one flat string (the generator's template literal is a chain of concatenated strings)
      batch.push({ ...x, topic: JSON.parse(JSON.stringify(x.topic)) as string }); topics++;
      if (batch.length === 10_000) { await h['ingestForTest']!(batch); batch = []; }
    }
    await h['ingestForTest']!(batch);
    batch = [];
    // the index's key lists as Follow, the MCP tools and the answer check use them (byKey, withKey)
    await h['follow']!('erp-production-orders', 'CO-FILL-0');
    const used1 = usedAfterGc();
    const f1 = snaps ? snap('b.heapsnapshot') : undefined;
    const s0 = read(f0), s1 = read(f1);
    const out: HeapPerTopic = { topics, heapMB: used1 / 1e6, bytesPerTopic: (used1 - used0) / topics };
    if (s0 !== undefined && s1 !== undefined) {
      out.objectsPerTopic = (s1.nodes - s0.nodes) / topics;
      out.edgesPerTopic = (s1.edges - s0.edges) / topics;
      if (s1.byKind !== undefined) {
        const diff: [string, number, number, number][] = [];
        for (const [k, v] of s1.byKind) {
          const b = s0.byKind!.get(k) ?? { n: 0, bytes: 0, edges: 0 };
          const d = v.n - b.n;
          if (Math.abs(d) >= topics / 100 || Math.abs(v.edges - b.edges) >= topics / 10) diff.push([k, d / topics, (v.bytes - b.bytes) / topics, (v.edges - b.edges) / topics]);
        }
        out.byKind = diff.sort((a, b) => b[1] - a[1]);
      }
    }
    return out;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv[1] === import.meta.filename) {
  const step = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 6);
  const r = await measure(step, { snapshots: process.argv.includes('--snapshots'), types: process.argv.includes('--types') });
  if (process.argv.includes('--json')) { console.log(JSON.stringify(r)); process.exit(0); }
  console.log(`topics ${r.topics}: ${r.bytesPerTopic.toFixed(0)} B/topic, used heap ${r.heapMB.toFixed(0)} MB` + (r.objectsPerTopic !== undefined ? `, ${r.objectsPerTopic.toFixed(1)} objects/topic, ${r.edgesPerTopic!.toFixed(1)} pointers/topic` : ''));
  if (r.byKind !== undefined) console.log('  objects   bytes  pointers  type');
  for (const [k, v, b, e] of r.byKind ?? []) console.log(`  ${v.toFixed(2).padStart(7)} ${b.toFixed(0).padStart(6)} B ${e.toFixed(1).padStart(7)}  ${k}`);
}
