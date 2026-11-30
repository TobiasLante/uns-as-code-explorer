// Lag probe (17.11.2026, owner: "die windows version hängt sich immer wieder auf"): the real main-process handlers against the demo
// broker + model, polled like the renderer (every 1 s status + the open tab); measures how long the main event loop is blocked.
//   PROBE_KEY=<access key> PROBE_SECS=240 node --import tsx smoke/lag-probe.ts
import { WebSocket as WsShim } from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { createHandlers } from '../src/main/handlers.ts';
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = createHandlers({ cacheDir: join(mkdtempSync(join(tmpdir(), 'lag-')), 'models') });
const src = process.env['PROBE_MODEL'] ?? 'https://github.com/TobiasLante/osf-schemas/tree/next';
const o = await h.openModel(src); if (!o.ok) throw new Error(o.message);
console.log('model', JSON.stringify(await h.useModel(src, process.env['PROBE_REF'] ?? 'next', '')));
// a gap in a 50 ms ticker = the loop was blocked that long (what Windows sees as "not responding" past ~5 s)
let last = performance.now(), worst = 0; const blocks: { at: number; ms: number }[] = []; const t0 = performance.now();
setInterval(() => { const n = performance.now(), g = n - last - 50; last = n; if (g > 200) blocks.push({ at: Math.round((n - t0) / 1000), ms: Math.round(g) }); worst = Math.max(worst, g); }, 50);
const h2 = monitorEventLoopDelay({ resolution: 10 }); h2.enable();
const calls: Record<string, number[]> = {};
const timed = async <T>(name: string, f: () => Promise<T>): Promise<T> => { const s = performance.now(); try { return await f(); } finally { (calls[name] ??= []).push(performance.now() - s); } };
const c = await h.connect({ kind: 'nats', url: process.env['PROBE_URL'] ?? 'wss://nats-demo.uns-as-code.com', accessKey: process.env['PROBE_KEY'] ?? '' });
console.log('connect', JSON.stringify(c));
const secs = Number(process.env['PROBE_SECS'] ?? 240);
const tabs = (process.env['PROBE_TABS'] ?? 'topics,model,gaps,connect').split(',');
for (let i = 0; i < secs; i++) {
  const tab = tabs[Math.floor(i / 30) % tabs.length];
  const st = await timed('status', () => h.status());
  if (tab === 'topics') await timed('topics', () => h.topics([]));
  if (tab === 'model') { await timed('modelMap', () => h.modelMap()); await timed('mappings', () => h.mappings()); }
  if (tab === 'gaps') await timed('gaps', () => h.gaps());
  if (tab === 'connect' && i % 5 === 0) await timed('hero', () => h.hero());
  if (i % 10 === 0) console.log(`t=${i}s tab=${tab} topics=${st.topics} msgs=${st.messages} scan=${st.scan?.state}:${st.scan?.done}/${st.scan?.streams} read=${st.scan?.read} rss=${Math.round(process.memoryUsage().rss / 1e6)}MB worstBlock=${Math.round(worst)}ms`);
  await wait(1000);
}
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0); };
for (const [k, v] of Object.entries(calls)) console.log(`call ${k}: n=${v.length} p50=${pct(v, .5)}ms p95=${pct(v, .95)}ms max=${pct(v, 1)}ms`);
console.log(`loop delay p50=${Math.round(h2.percentile(50) / 1e6)}ms p99=${Math.round(h2.percentile(99) / 1e6)}ms max=${Math.round(h2.max / 1e6)}ms`);
console.log(`blocks >200ms: ${blocks.length}`, JSON.stringify(blocks.sort((a, b) => b.ms - a.ms).slice(0, 25)));
await h.disconnect(); process.exit(0);
