// Gaps probe (11.11.2026): the real handlers against the demo broker + model next, AFTER the scan is done — every gap with its items
//   PROBE_KEY=<access key> node --import tsx smoke/gaps-probe.ts
import { WebSocket as WsShim } from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers } from '../src/main/handlers.ts';
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = createHandlers({ cacheDir: join(mkdtempSync(join(tmpdir(), 'gp-')), 'models') });
const src = 'https://github.com/TobiasLante/osf-schemas/tree/next';
await h.openModel(src); console.log('model', JSON.stringify(await h.useModel(src, 'next', '')));
console.log('connect', JSON.stringify(await h.connect({ kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', accessKey: process.env['PROBE_KEY'] ?? '' })));
for (let i = 0; i < 200; i++) { const st = await h.status(); if (st.scan?.state === 'done') { console.log('scan done', st.topics, 'topics'); break; } await wait(1000); }
await wait(5000);
for (const g of await h.gaps()) console.log(`\n[${g.severity}] ${g.kind}: ${g.title}\n   evidence: ${g.evidence.join(' | ')}\n   items (${g.items.length}): ${g.items.slice(0, 8).join(' ; ')}`);
process.exit(0);
