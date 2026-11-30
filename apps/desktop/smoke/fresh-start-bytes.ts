// fresh Explorer start against the public demo broker: bytes received over the broker websocket(s) over time; then the compare questions
import { WebSocket as WsShim } from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers } from '../src/main/handlers.ts';
const socks: WsShim[] = [];
class Counting extends WsShim { constructor(...a: ConstructorParameters<typeof WsShim>) { super(...a); socks.push(this); } }
(globalThis as { WebSocket?: unknown }).WebSocket = Counting;
const bytes = () => socks.reduce((n, s) => n + (((s as unknown as { _socket?: { bytesRead?: number } })._socket?.bytesRead) ?? 0), 0);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = createHandlers({ cacheDir: join(mkdtempSync(join(tmpdir(), 'fs-')), 'models') }) as any;
const src = 'https://github.com/TobiasLante/osf-schemas/tree/next';
await h.openModel(src); console.log('model', JSON.stringify(await h.useModel(src, 'next', '')).slice(0, 120));
const t0 = Date.now();
console.log('connect', JSON.stringify(await h.connect({ kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', accessKey: process.env['PROBE_KEY'] ?? '' })).slice(0, 200));
let done = false;
for (const at of [10, 30, 60, 120, 180, 300]) {
  while (Date.now() - t0 < at * 1000) await wait(500);
  const st = await h.status();
  if (st.scan?.state === 'done' && !done) done = true;
  console.log(`t=${at}s bytes=${(bytes() / 1e6).toFixed(2)} MB sockets=${socks.length} topics=${st.topics} msgs=${st.messages} scan=${st.scan?.state ?? '-'}`);
}
const q = await h.compareQuestions();
for (const x of q) console.log('Q', x.id, '|', x.en);
console.log(`after questions bytes=${(bytes() / 1e6).toFixed(2)} MB`);
process.exit(0);
