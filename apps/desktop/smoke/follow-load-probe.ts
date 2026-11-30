// UX-F2 end-to-end (0.2.14, owner 11.11.2026 "ja": Follow loads a target it misses): the session as the app has it (history limit,
// scan, completeSources), model next, the demo broker. For a sample of QMS inspection lots: is the lot's order found — Follow as
// before (followRecord) and Follow with loading (followRecordLoading) — and how long Follow with loading takes per lot.
// Before (11.11.2026, exact census): every order_ref of the final lots exists as a customer order; Follow found 681 of 2,188.
//   PROBE_KEY=<access key> [PROBE_N=100] node --import tsx smoke/follow-load-probe.ts
import { WebSocket as WsShim } from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNatsConnector } from '@uns-explorer/connector-nats';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import { openRepo, loadModel, parseModelSource, fetchRemote } from '@uns-explorer/model-git';
import { followRecord, followRecordLoading } from '@uns-explorer/views';
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const src = parseModelSource('https://github.com/TobiasLante/osf-schemas/tree/next');
if (src.kind !== 'url') throw new Error('url expected');
const r = await fetchRemote(src, join(mkdtempSync(join(tmpdir(), 'flp-')), 'm'));
const repo = openRepo(r.dir); const head = (await repo.branch('next'))!; const model = await loadModel(repo, head);
const conn = createNatsConnector();
let asked = 0, filters = 0, got = 0;
const read = conn.readLast!.bind(conn);
conn.readLast = async (f: string[]) => { asked++; filters += f.length; const n = await read(f); got += n ?? 0; return n; };
const s = createSession({ connector: conn, decoders: [jsonDecoder], separator: '.' });
await s.start({ url: 'wss://nats-demo.uns-as-code.com', accessKey: process.env['PROBE_KEY'] ?? '' } as never);
s.setModel(model, 'werk1');
for (let i = 0; i < 300 && conn.info().scan?.state !== 'done'; i++) await wait(1000);
await s.completeSources();
console.log(`MODEL next @${head.commit.slice(0, 7)} · scan ${JSON.stringify(conn.info().scan)} · records ${s.records()!.all().length}`);
const lots = s.records()!.all().filter((x) => x.sourceId === 'sim-v5-qms-inspections' && x.topic.split('.').length === 7 && typeof x.data['order_ref'] === 'string' && x.data['order_ref'] !== '');
const N = Math.min(Number(process.env['PROBE_N'] ?? 100), lots.length);
const sample = Array.from({ length: N }, (_, i) => lots[Math.floor(i * lots.length / N)]!);
const orderFound = (steps: ReturnType<typeof followRecord>) => steps?.[0]?.links.some((l) => l.field === 'order_ref' && l.found) ?? false;
let before = 0, after = 0, stepsBefore = 0, stepsAfter = 0;
const times: number[] = [];
const byType = new Map<string, { n: number; before: number; after: number }>();
for (const x of sample) {
  const b = followRecord(s, x.sourceId, x.id, 2);
  const t0 = Date.now();
  const a = await followRecordLoading(s, x.sourceId, x.id, 2);
  times.push(Date.now() - t0);
  const t = String(x.data['lot_type']);
  const e = byType.get(t) ?? { n: 0, before: 0, after: 0 };
  e.n++; if (orderFound(b)) { before++; e.before++; } if (orderFound(a)) { after++; e.after++; }
  byType.set(t, e);
  stepsBefore += b?.length ?? 0; stepsAfter += a?.length ?? 0;
}
times.sort((p, q) => p - q);
console.log(`QMS lots ${lots.length}, sample ${N}: the order found — before ${before}/${N}, with loading ${after}/${N}`);
for (const [t, e] of byType) console.log(`  ${t}: ${e.before}/${e.n} → ${e.after}/${e.n}`);
console.log(`steps reached: before ${stepsBefore}, with loading ${stepsAfter}`);
console.log(`Follow with loading per lot: median ${times[Math.floor(times.length / 2)]} ms, 90 % ${times[Math.floor(times.length * 0.9)]} ms, max ${times.at(-1)} ms`);
console.log(`asked the broker ${asked} times, ${filters} filters, ${got} messages`);
const miss = sample.filter((x) => !orderFound(followRecord(s, x.sourceId, x.id, 0))).slice(0, 5).map((x) => `${x.id} order_ref ${String(x.data['order_ref'])}`);
if (miss.length) console.log('still missing e.g.', miss.join(' | '));
await s.stop();
process.exit(0);
