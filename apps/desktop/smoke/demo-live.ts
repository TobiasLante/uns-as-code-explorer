// Demo live check — unsac-qa stage live, every hour: is the public demo broker up and does it deliver data, as a visitor would see it.
// The demo as a visitor meets it, through the app's own handlers: one activation at the issuer, the 2-hour key on the demo broker, data
// flowing, the plant model over the broker, a window query. The code is read from a file and never printed; the key is never printed.
//   CODE_FILE=<file> [OUT=<dir>] node --import tsx smoke/demo-live.ts        → result.json in OUT; exit 1 when a check failed
//   D1 keys.uns-as-code.com issues a 2-hour key (edition special) and names the demo's end (demoUntil: a day at least 7 days ahead, or the confirmed end, not yet past)
//   D2 the second issuer (nats-demo.uns-as-code.com/v1/activate) answers (a request without a code: 400 — no activation spent)
//   D3 the key connects to wss://nats-demo.uns-as-code.com
//   D4 the broker carries the plant (>= 1000 topics after the scan) and live data arrive (messages grow after the scan)
//   D5 the plant model comes over the broker (unsac.query.model): one state, site werk1, the model is used
//   D6 a window query of the last hour (BdeConfirmation) is complete and holds records
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocket as WsShim } from 'ws';
import { createNatsConnector } from '@uns-explorer/connector-nats';
import type { Connector } from '@uns-explorer/connector-api';
import { createHandlers, DEFAULT_CONNECT, DEFAULT_MODEL } from '../src/main/handlers.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const ISSUER = 'https://keys.uns-as-code.com/v1/activate', ISSUER2 = 'https://nats-demo.uns-as-code.com/v1/activate';
const out = process.env['OUT'] ?? mkdtempSync(join(tmpdir(), 'demo-live-'));
mkdirSync(out, { recursive: true });
const code = readFileSync(process.env['CODE_FILE']!, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '')!;
const checks: { id: string; ok: boolean; detail: unknown }[] = [];
const check = (id: string, ok: boolean, detail: unknown) => { checks.push({ id, ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${id} ${JSON.stringify(detail).slice(0, 300)}`); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const claims = (k: string) => JSON.parse(Buffer.from(k.split('.')[1]!, 'base64url').toString()) as { exp?: number; nats?: { tags?: string[] } };

// Limits of the checks below, in the units named here:
//   key lifetime: the issuer gives 120 minutes; 110..125 allows for clock drift and the time the request took.
//   demo end: demoUntil must be at least 7 days ahead, so a visitor does not meet a demo that is about to end.
//   topics: the demo plant carries well over 1000 topics once the scan is done.
//   scan wait: up to 120 polls, one per second; live data wait: 30 s between the two status reads.
//   window: the last hour (3600e3 ms); a day is 86400e3 ms.
//   h = the app's handlers; st/st2 = status after / 30 s after the scan; m0 = message count after the scan;
//   o = the opened model; w = the window query result.
let key = '';
try {
  const r = await fetch(ISSUER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, install: randomUUID(), app: 'qa-demo-live', os: 'linux' }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({})) as { key?: string; demoUntil?: string };
  key = typeof j.key === 'string' ? j.key : '';
  const c = key ? claims(key) : {};
  const min = c.exp ? Math.round((c.exp * 1000 - Date.now()) / 60000) : -1;
  // the end the owner confirmed on 2026-12-24: up to that day its nearness is no fault, after it the check is red
  const confirmedEnd = j.demoUntil === '2026-12-31' && Date.now() < Date.parse('2027-01-01T00:00:00+01:00');
  const ahead = j.demoUntil ? (Date.parse(j.demoUntil) - Date.now()) / 86400e3 : -1;
  check('D1 issuer gives a 2-hour key and the demo end', r.status === 200 && min >= 110 && min <= 125 && (c.nats?.tags ?? []).includes('edition:special') && (ahead >= 7 || confirmedEnd), { status: r.status, keyMinutes: min, demoUntil: j.demoUntil ?? null });
} catch (e) { check('D1 issuer gives a 2-hour key and the demo end', false, (e as Error).message); }
try {
  const r = await fetch(ISSUER2, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ install: randomUUID() }), signal: AbortSignal.timeout(15000) });
  check('D2 the second issuer answers', r.status === 400, { status: r.status });
} catch (e) { check('D2 the second issuer answers', false, (e as Error).message); }

let conn: Connector | undefined;
const prof = mkdtempSync(join(tmpdir(), 'demo-live-p-'));
const h = createHandlers({ settingsFile: join(prof, 's.json'), cacheDir: join(prof, 'm'), connectorFor: () => (conn = createNatsConnector()) } as never) as unknown as Record<string, (...a: unknown[]) => Promise<any>>;
if (key) {
  const c = await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, accessKey: key });
  check('D3 the key connects to the demo broker', c.ok === true, c.ok ? 'connected' : c.message);
  if (c.ok) {
    let st: any = {};
    for (let i = 0; i < 120; i++) { st = await h['status']!(); if (st.scan?.state === 'done') break; await wait(1000); }
    const m0 = st.messages ?? 0;
    await wait(30000);
    const st2 = await h['status']!();
    check('D4 the plant is on the broker and live data arrive', (st2.topics ?? 0) >= 1000 && (st2.messages ?? 0) > m0, { scan: st.scan?.state, topics: st2.topics, messagesAfterScan: m0, messages30sLater: st2.messages });
    const o = await h['openModel']!(DEFAULT_MODEL.source);
    let used: any = { ok: false };
    if (o.ok) used = await h['useModel']!(DEFAULT_MODEL.source, o.tags[0].name, 'werk1');
    check('D5 the plant model comes over the broker', o.ok === true && (o.sites ?? []).includes('werk1') && used.ok !== false, o.ok ? { state: o.tags[0]?.name, sites: o.sites, used: used.ok !== false } : o.message);
    const now = new Date();
    const w: any = conn?.queryWindow ? await conn.queryWindow({ class: 'BdeConfirmation', from: new Date(now.getTime() - 3600e3).toISOString(), to: now.toISOString(), time: 'actual_end_time', count: true }) : { unavailable: 'no window query' };
    const records = Array.isArray(w.groups) ? w.groups.reduce((n: number, g: any) => n + (Number(g.count) || 0), 0) : 0;
    check('D6 a window query of the last hour is complete', w.complete === true && (records > 0 || (w.scanned ?? 0) > 0), { complete: w.complete ?? null, records, scanned: w.scanned ?? null, unavailable: w.unavailable ?? null, error: w.error ?? null });
    await h['disconnect']!();
  }
} else check('D3 the key connects to the demo broker', false, 'no key from D1');

writeFileSync(join(out, 'result.json'), JSON.stringify({ at: new Date().toISOString(), checks }, null, 1));
process.exit(checks.every((c) => c.ok) ? 0 : 1);
