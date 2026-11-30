// Follow probe (11.11.2026, owner: "bei Follow gibt es nicht so wirklich eine Verknüpfung der verschiedenen Daten"): the real
// handlers against a broker + model; per picked order every link of every step — relation, field, value, found or why not.
//   PROBE_KEY=<access key> PROBE_OUT=<file.json> node --import tsx smoke/follow-probe.ts
import { WebSocket as WsShim } from 'ws';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers } from '../src/main/handlers.ts';
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'probe-'));
const h = createHandlers({ cacheDir: join(dir, 'models') });
const src = process.env['PROBE_MODEL'] ?? 'https://github.com/TobiasLante/osf-schemas/tree/next';
const o = await h.openModel(src); if (!o.ok) throw new Error(o.message);
const u = await h.useModel(src, process.env['PROBE_REF'] ?? 'next', ''); console.log('model', JSON.stringify(u));
const c = await h.connect({ kind: 'nats', url: process.env['PROBE_URL'] ?? 'wss://nats-demo.uns-as-code.com', accessKey: process.env['PROBE_KEY'] ?? '' }); console.log('connect', JSON.stringify(c));
for (let i = 0; i < 180; i++) { const st = await h.status(); if (st.scan?.state === 'done') { console.log('scan', JSON.stringify(st.scan), st.topics); break; } await wait(1000); }
const orders = await h.orders('');
console.log('orders listed', orders.length, JSON.stringify(orders.slice(0, 3)));
const out: unknown[] = [];
for (const r of orders.slice(0, Number(process.env['PROBE_N'] ?? 5))) {
  const steps = await h.follow(r.sourceId, r.id);
  out.push({ order: r, steps });
  console.log(`\n== ${r.sourceId}/${r.id}: ${steps?.length ?? 0} steps`);
  for (const s of steps ?? []) {
    console.log(`  ${'  '.repeat(s.depth)}[${s.depth}] ${s.sourceId}/${s.id}${s.via ? ` via ${s.via.relation}(${s.via.field})` : ''}`);
    for (const l of s.links) console.log(`  ${'  '.repeat(s.depth)}    ${l.found ? "OK  " : "MISS"} ${l.direction} [${l.basis}] ${l.relation} ${l.field}=${String(l.value).slice(0, 40)} → ${l.targetIdProp} ${l.targets.length}${l.problem ? ' !' + l.problem : ''}`);
  }
}
writeFileSync(process.env['PROBE_OUT'] ?? 'probe.json', JSON.stringify(out, null, 1));
await h.disconnect(); process.exit(0);
