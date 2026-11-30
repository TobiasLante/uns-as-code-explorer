// (header of docs-shots.ts) Pictures for the public README (0.2.21, opt-b3, 19.11.2026; owner: "readme mit detaillierten anleitungen, auch mit bildern, für manager
// und gewöhnliche menschen"). The REAL page and handlers as a download with an activation sees them: the activation dialog at the first
// start, then the demo plant through a real 2-hour key from the issuer, the model next, MCP / Claude with TWO REAL Claude Code sessions.
//   PROBE_CODE=<file with the activation code> PROBE_OUT=<dir> node --import tsx smoke/docs-shots.ts      (needs `node build.mjs` first)
// The code and the key never reach a picture or the output.
import { chmodSync } from 'node:fs';
import { readFileSync as readSmokePkg } from 'node:fs';
// the app's own version (QA v0.3.0-rc1: a fixed 0.2.21 here showed "0.2.24 is available" over a 0.3.0 app in every screenshot)
const SMOKE_VERSION = (JSON.parse(readSmokePkg(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
import { detectPython, findClaude } from '../src/main/compare-run.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const out = process.env['PROBE_OUT'] ?? tmpdir();
const code = readFileSync(process.env['PROBE_CODE'] ?? '', 'utf8').split('\n')[0]!.trim();
// PROBE_PROFILE: a profile of an earlier run — its 2-hour key is used again (the issuer limits activations per network)
import { rmSync as rmProfile } from 'node:fs';
const prof = process.env['PROBE_PROFILE'] ?? mkdtempSync(join(tmpdir(), 'ux-docs-'));
// the profile made here goes when the smoke ends (each holds ~340 MB; 0.3.0: 1 279 left in /tmp filled the build host) — a given one stays
if (process.env['PROBE_PROFILE'] === undefined) process.on('exit', () => { try { rmProfile(prof, { recursive: true, force: true }); } catch { /* gone already */ } });
const defaultsFile = join(prof, 'explorer-defaults.json');
writeFileSync(defaultsFile, JSON.stringify({ activation: { code, endpoints: ['https://keys.uns-as-code.com/v1/activate', 'https://nats-demo.uns-as-code.com/v1/activate'] } }));
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), defaultsFile, appVersion: SMOKE_VERSION,
  // a keychain as the person's computer has one (a headless Linux has none — its warning is no picture for the README); kept in memory
  crypt: { available: async () => true, encrypt: async (t: string) => Buffer.from('k:' + t).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 38796 },
  // PROBE_COMPARE: a stand-in for claude that ends at once — measures the Explorer's own preparation of a comparison (bridge, loads)
  claude: { find: () => (process.env['PROBE_COMPARE'] ? (() => { const f = join(prof, 'fake-claude'); writeFileSync(f, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:1,result:'ok'})+'\\n'));\n`); chmodSync(f, 0o755); return f; })() : findClaude()), spawn, workDir: join(prof, 'compare'),
    python: () => detectPython(process.platform, (cmd: string, args: string[]) => new Promise((res) => execFile(cmd, args, { timeout: 5000 }, (err, out, errOut) => res({ ok: err === null, out: `${out}${errOut}` })))) } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page: Page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => h[name]!(...args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const home = homedir();
const shot = async (name: string, full = false) => { await page.evaluate((h) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent?.includes(h)) n.textContent = n.textContent.split(h).join('~'); }, home); await page.screenshot({ path: join(out, name), fullPage: full }); console.log('SHOT', name); };
const closeDialogs = async () => { for (const d of ['#whatsnew', '#demo-notice']) if (await page.locator(`${d}[open]`).count()) await page.evaluate((s) => (document.querySelector(s) as HTMLDialogElement).close(), d); };
// the main process's event loop (here the probe's): the longest stall per 10 s — the app must stay responsive while it loads
const lag = monitorEventLoopDelay({ resolution: 20 }); lag.enable();
setInterval(() => { console.log('LAG max', Math.round(lag.max / 1e6), 'ms'); lag.reset(); }, 10000).unref();
const url = pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href;



// ---- live-check (opt-b3, 20.11.2026): the MCP tools against the demo broker as Claude calls them — PROBE_ORDER=<order> [PROBE_LOT=<inspection lot>]
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { writeFileSync as wf2 } from 'node:fs';
await page.goto(url);
await page.waitForTimeout(2000);
const need = ((await h['settings']!()) as { activation?: { needed: boolean } }).activation?.needed !== false;
const act = need ? await h['activate']!({}) as { ok: boolean; message?: string } : { ok: true };
console.log('ACTIVATE', act.ok ? 'ok' : act.message);
await page.goto(url);
await page.waitForTimeout(90000);
console.log('STATUS', (await page.textContent('#status'))?.replace(/wss?:\/\/\S+/, '<broker>'));
if (process.env['PROBE_RECORD']) {
  const cr = new Client({ name: 'live-record', version: '0' });
  await cr.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:38796/mcp')));
  for (const one of process.env['PROBE_RECORD'].split(';').slice(1)) {
    const [s2, t2, i2, f2, to2] = one.split('|');
    const t1 = Date.now();
    const r2 = await cr.callTool({ name: 'work_record', arguments: { spec: s2, anchorType: t2, anchor: i2, ...(f2 ? { from: f2, to: to2 } : {}) } }, undefined, { timeout: 180000 });
    const j2 = JSON.parse((r2.content as { text: string }[])[0]!.text) as any;
    console.log('REC2', s2, Date.now() - t1, 'ms', 'entries', j2.result?.entries?.length, 'complete', j2.result?.complete, 'counts', JSON.stringify(j2.result?.counts), 'views', Object.keys(j2.result?.views ?? {}).join(','), 'unknown', JSON.stringify(j2.unknown).slice(0, 200));
  }
  const [spec, type, id] = process.env['PROBE_RECORD'].split(';')[0]!.split('|');
  const t = Date.now();
  const r = await cr.callTool({ name: 'work_record', arguments: { spec, anchorType: type, anchor: id } }, undefined, { timeout: 180000 });
  const j = JSON.parse((r.content as { text: string }[])[0]!.text) as any;
  console.log('RECORD', Date.now() - t, 'ms', 'entries', j.result?.entries?.length, 'complete', j.result?.complete, 'counts', JSON.stringify(j.result?.counts), 'views', JSON.stringify(j.result?.views)?.slice(0, 300), 'unknown', JSON.stringify(j.unknown).slice(0, 300));
  const e = j.result?.entries?.find((x: any) => x.informationObjectType === 'InspectionLot');
  console.log('PATH', JSON.stringify(e?.path), JSON.stringify(e?.object));
  const oc = await cr.callTool({ name: 'order_context', arguments: { order: id } }, undefined, { timeout: 180000 });
  const o = JSON.parse((oc.content as { text: string }[])[0]!.text) as any;
  console.log('OC', JSON.stringify(o.result?.responses?.map((x: any) => [x.label, x.count])), 'unknown', JSON.stringify(o.unknown).slice(0, 400));
  process.exit(0);
}
if (process.env['PROBE_WQ_ORDER']) {
  const cw = new Client({ name: 'live-wq', version: '0' });
  await cw.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:38796/mcp')));
  const o = process.env['PROBE_WQ_ORDER'];
  const j = async (name: string, args: Record<string, unknown>) => { const t = Date.now(); const r = await cw.callTool({ name, arguments: args }, undefined, { timeout: 180000 }); console.log('MS', name, Date.now() - t); return JSON.parse((r.content as { text: string }[])[0]!.text) as any; };
  const oc = await j('order_context', { order: o });
  const bde = oc.result?.responses?.find((r: any) => r.label === 'BdeConfirmation');
  console.log('OC BDE', bde?.count, JSON.stringify(bde?.sums), JSON.stringify(oc.unknown).slice(0, 400));
  const w = await j('window_query', { class: 'BdeConfirmation', from: '2026-11-19T00:00:00Z', to: new Date().toISOString(), time: 'actual_end_time', sum: ['good_qty', 'scrap_qty'], count: true, groupBy: ['shift', '@day:actual_end_time'], where: { production_order_no: o } });
  console.log('WQ', JSON.stringify(w.result?.groups), w.result?.scanned, JSON.stringify(w.unknown).slice(0, 300));
  const sg = await j('machine_signals', { element: process.env['PROBE_WQ_MACHINE'] ?? 'sgm-006', from: '2026-11-20T07:48:00Z', to: '2026-11-20T15:47:00Z', bucketMin: 15 });
  console.log('SIG', sg.result?.window ? `${sg.result.window.signals.length} signals complete ${sg.result.window.complete}` : JSON.stringify(sg.unknown).slice(0, 300));
  process.exit(0);
}
if (process.env['PROBE_WINDOW']) {
  const cw = new Client({ name: 'live-window', version: '0' });
  await cw.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:38796/mcp')));
  for (const [label, hours, gb] of [['1h machine', 1, ['machine_ref']], ['2d full', 40, ['production_order_no', 'article_ref', 'shift', '@day:actual_end_time', 'machine_ref']]] as const) {
    const t = Date.now();
    const r = await cw.callTool({ name: 'window_query', arguments: { class: 'BdeConfirmation', from: new Date(Date.now() - hours * 3600e3).toISOString(), to: new Date().toISOString(), time: 'actual_end_time', sum: ['good_qty'], groupBy: [...gb] } }, undefined, { timeout: 120000 });
    const j = JSON.parse((r.content as { text: string }[])[0]!.text) as { result?: { groups: unknown[]; complete: boolean; scanned?: number; ms?: number; notes?: string[] }; unknown: { reason: string }[] };
    console.log('WINDOW', label, Date.now() - t, 'ms', j.result ? `groups ${j.result.groups.length} complete ${j.result.complete} scanned ${j.result.scanned} ums ${j.result.ms} notes ${JSON.stringify(j.result.notes)}` : '', JSON.stringify(j.unknown).slice(0, 300));
  }
  process.exit(0);
}
if (process.env['PROBE_COMPARE']) {
  await h['setClaudeContext']!(true);
  const t0 = Date.now(); const rss0 = process.memoryUsage().rss;
  const r = await h['compareStart']!(process.env['PROBE_COMPARE']) as { ok: boolean; message?: string };
  console.log('COMPARE start', r.ok ? 'ok' : r.message, Date.now() - t0, 'ms', 'rss +', Math.round((process.memoryUsage().rss - rss0) / 1e6), 'MB');
  for (let i = 0; i < 600; i++) { const st = await h['compareState']!() as { lanes: Record<string, { status: string }> } | undefined; if (st && Object.values(st.lanes).every((l) => l.status === 'done' || l.status === 'error')) break; await new Promise((x) => setTimeout(x, 500)); }
  console.log('COMPARE done', Date.now() - t0, 'ms', 'rss', Math.round(process.memoryUsage().rss / 1e6), 'MB');
  const lane = join(prof, 'compare', 'lanes', 'plant');
  for (const f of readdirSync(lane).filter((x) => x.startsWith('uns-'))) console.log('FILE', f, readFileSync(join(lane, f), 'utf8').split('\n').length - 2, 'rows');
  try { console.log('NOTES', readFileSync(join(lane, '.claude-lane', 'bridge-notes.txt'), 'utf8').slice(0, 1500)); } catch { /* none */ }
  process.exit(0);
}
const c = new Client({ name: 'live-check', version: '0' });
await c.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:38796/mcp')));
const call = async (name: string, args: Record<string, unknown>) => { const t = Date.now(); const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 120000 }); const text = (r.content as { text: string }[])[0]?.text ?? ''; wf2(join(out, `${name}.json`), text); console.log('CALL', name, Date.now() - t, 'ms', text.length, 'chars'); return JSON.parse(text); };
const settled = await Promise.allSettled([call('order_context', { order: process.env['PROBE_ORDER'] }), call('plan_check', { order: process.env['PROBE_ORDER'] }), call('record_history', { sourceId: 'erp-job-orders', id: `${process.env['PROBE_ORDER']}.10` })]);
console.log('PARALLEL', settled.map((x) => x.status === 'fulfilled' ? 'ok' : `ERR ${String((x as PromiseRejectedResult).reason?.message ?? x.reason).slice(0, 160)}`).join(' | '));
const oc = settled[0]!.status === 'fulfilled' ? (settled[0] as PromiseFulfilledResult<any>).value : await call('order_context', { order: process.env['PROBE_ORDER'] });
console.log('IL', JSON.stringify({ related: oc.result?.inspectionLots?.related, ref: oc.result?.inspectionLots?.byReference?.count, rl: oc.result?.relatedLots?.ids?.length, resp: oc.result?.responses?.map((r: { label: string; count: number; sums: unknown }) => [r.label, r.count, r.sums]) }));
if (process.env['PROBE_LOT']) { const f = await call('follow', { id: process.env['PROBE_LOT'], depth: 1 }); console.log('FOLLOW', JSON.stringify(f.result?.map((x: { id: string; via?: unknown }) => [x.id, x.via])).slice(0, 1500)); }
await c.close();
await browser.close();
process.exit(0);
