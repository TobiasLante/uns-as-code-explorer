// Freeze probe (0.3.0, QA journey on v0.3.0-rc4: the main process froze 23,975 ms during question 6 — "Machine rockwell-01 has stopped
// (status IDLE). Diagnose it" — right after the plant lane's joined_records / order_context): the real main-process handlers against the
// live demo broker and its UNS-as-Code model, then the MCP tools of that question for one machine, one after another, each with its time
// and the longest stall of the event loop while it ran. No browser, no Claude. Result 29.11.2026 (rockwell-01): the tools stay under
// 0.5 s of stall each (joined_records 211–413 ms, order_context ≤ 99 ms) — the freeze was the answer check after them (answer-check-probe.ts).
//   PROBE_CODE=<activation code file> [PROBE_PROFILE=<dir of an earlier run: its 2-hour key is used again>] [PROBE_MACHINE=rockwell-01]
//   [PROBE_ORDER=<order>] node --import tsx smoke/freeze-probe.ts        (the code and the key are never printed)
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const machine = process.env['PROBE_MACHINE'] ?? 'rockwell-01';
const code = readFileSync(process.env['PROBE_CODE'] ?? '', 'utf8').split('\n')[0]!.trim();
const prof = process.env['PROBE_PROFILE'] ?? mkdtempSync(join(tmpdir(), 'ux-freeze-'));
if (!existsSync(prof)) mkdirSync(prof, { recursive: true });
const defaultsFile = join(prof, 'explorer-defaults.json');
writeFileSync(defaultsFile, JSON.stringify({ activation: { code, endpoints: ['https://keys.uns-as-code.com/v1/activate', 'https://nats-demo.uns-as-code.com/v1/activate'] } }));
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), defaultsFile, appVersion: '0.3.0',
  crypt: { available: async () => true, encrypt: async (t: string) => Buffer.from('k:' + t).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<any>>;

// a gap in a 10 ms ticker = the loop was blocked that long
let last = performance.now(), gap = 0;
setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last - 10); last = n; }, 10).unref();
const timed = async (name: string, f: () => Promise<unknown>): Promise<any> => {
  gap = 0; last = performance.now();
  const t0 = performance.now();
  const r = await f();
  await wait(30);
  const size = JSON.stringify(r ?? null).length;
  console.log(`CALL ${name}: ${Math.round(performance.now() - t0)} ms, longest stall ${Math.round(gap)} ms, answer ${size} chars, rss ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
  return r;
};

const need = ((await h['settings']!()) as { activation?: { needed: boolean } }).activation?.needed !== false;
const act = need ? await h['activate']!({}) : { ok: true };
console.log('ACTIVATE', act.ok ? (need ? 'ok' : 'kept') : act.message, 'PROFILE', prof);
if (!act.ok) process.exit(2);
const c = await h['connect']!({ kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', stored: 'UNS-as-Code demo' });
console.log('CONNECT', c.ok ? 'ok' : c.message);
if (!c.ok) process.exit(2);
const o = await h['openModel']!('uns-as-code:');
const u = await h['useModel']!('uns-as-code:', 'current', '');
console.log('MODEL', o.ok, JSON.stringify(u.ok ? { ok: true, problems: u.problems } : u));
const t0 = Date.now();
for (;;) {
  const st = await h['status']!();
  if (st.scan?.state === 'done' || Date.now() - t0 > 8 * 60_000) { console.log('SCAN', st.scan?.state, 'topics', st.topics, 'messages', st.messages, 'after', Math.round((Date.now() - t0) / 1000), 's'); break; }
  if ((Date.now() - t0) % 30_000 < 1000) console.log('scan', st.scan?.done, '/', st.scan?.streams, 'topics', st.topics, 'rss', Math.round(process.memoryUsage().rss / 1e6), 'MB');
  await wait(1000);
}
// as after the preparation of a comparison: the background reads after the scan, and the gaps made ahead
for (let i = 0; i < 20; i++) { await h['status']!(); await wait(1000); }
await h['setClaudeContext']!(true);
await timed('model_gaps', () => h['mcpTry']!('model_gaps', {}));
const wr = await timed('work_record', () => h['mcpTry']!('work_record', { spec: 'breakdown', anchorType: 'Machine', anchor: machine }));
const wrText = JSON.stringify(wr).slice(0, 600);
console.log('WORK_RECORD head', wrText.replace(/"(key|token)[^,]*,/gi, ''));
await timed('machine_signals', () => h['mcpTry']!('machine_signals', { element: machine }));
await timed('active_limits', () => h['mcpTry']!('active_limits', { element: machine }));
await timed('active_limits again', () => h['mcpTry']!('active_limits', { element: machine }));
// as the preparation of a comparison does: the question's records filled from the broker's index until nothing is still loading (the
// preparation runs the fill up to four rounds; here joined_records itself, which fills first, up to six times)
let jr: any;
for (let i = 0; i < 6; i++) {
  jr = await timed(`joined_records ${i}`, () => h['mcpTry']!('joined_records', { element: machine }));
  const why = ((jr?.unknown ?? []) as { reason: string }[]).map((u) => u.reason.slice(0, 160));
  console.log('UNKNOWN', JSON.stringify(why).slice(0, 600));
  if (!why.some((w) => /still loading/.test(w)) && !(jr?.result && 'loading' in jr.result)) break;
}
// the work record the preparation built (kept 10 minutes per spec and anchor): its head, then one type, as the lane reads it
const wr2 = await timed('work_record (kept)', () => h['mcpTry']!('work_record', { spec: 'breakdown', anchorType: 'Machine', anchor: machine }));
console.log('WORK_RECORD', JSON.stringify({ total: wr2?.result?.entriesTotal, types: wr2?.result?.types?.map((t: any) => [t.class, t.entries]), unknown: wr2?.unknown }).slice(0, 600));
// the running order: PROBE_ORDER, else the newest joined production order (Running first)
let order = process.env['PROBE_ORDER'];
try {
  const j = jr as { result?: { groups?: { profileId: string; count: number; records: { id: string; data: Record<string, unknown> }[] }[] } };
  for (const g of j.result?.groups ?? []) console.log('GROUP', g.profileId, g.count);
  const pos = (j.result?.groups ?? []).filter((g) => /ProductionOrder/i.test(g.profileId)).flatMap((g) => g.records);
  order ??= (pos.find((r) => Object.values(r.data).some((v) => typeof v === 'string' && /^run/i.test(v))) ?? pos[0])?.id;
} catch { console.log('joined_records answer', JSON.stringify(jr).slice(0, 200)); }
// else the running order of the work record (its ProductionOrder entries, Running first)
if (order === undefined) {
  const po = await timed('work_record ProductionOrder', () => h['mcpTry']!('work_record', { spec: 'breakdown', anchorType: 'Machine', anchor: machine, type: 'ProductionOrder', limit: 500 }));
  const es = (po?.result?.entries ?? []) as { object?: { id?: string }; data?: Record<string, unknown> }[];
  const run = es.filter((e) => Object.values(e.data ?? {}).some((v) => typeof v === 'string' && /^(run|in.?progress|released|active)/i.test(v)));
  console.log('ORDERS', es.length, 'running', run.length, JSON.stringify(es.slice(0, 2).map((e) => e.data)).slice(0, 400));
  order = (run[0] ?? es[0])?.object?.id;
}
console.log('ORDER', order);
if (order !== undefined) {
  await timed('order_context', () => h['mcpTry']!('order_context', { order }));
  await timed('joined_records again', () => h['mcpTry']!('joined_records', { element: machine }));
  await timed('order_context again', () => h['mcpTry']!('order_context', { order }));
}
await h['disconnect']!();
process.exit(0);
