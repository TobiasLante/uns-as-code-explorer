// The tablet page (0.2.12) in Chromium as the Tab S8 shows it (1280 × 800 landscape, touch), served over http like the app's WebView:
// connect to the demo broker with the key, the model git (branch next) cloned into IndexedDB, the map tapped, pinched, tapped empty,
// then a restart — which keeps no key here (no Android Keystore in Chromium, security audit 0.2.14). GitHub sends no CORS headers —
// the app uses native HTTP; here Chromium runs without CORS.
//   SMOKE_KEY=<access key> SMOKE_OUT=<folder> node --import tsx smoke/tablet-smoke.ts        (exit 1 on any failed step)
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';

const KEY = process.env['SMOKE_KEY'] ?? '';
const OUT = process.env['SMOKE_OUT'] ?? 'smoke-out';
mkdirSync(OUT, { recursive: true });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const step = (ok: boolean, what: string, detail: unknown) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${what} — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); };

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.map': 'application/json' };
const dist = join(import.meta.dirname, '..', 'dist');
const server = createServer((req, res) => {
  const f = join(dist, decodeURIComponent((req.url ?? '/').split('?')[0]!) === '/' ? 'index.html' : decodeURIComponent(req.url!.split('?')[0]!));
  if (!f.startsWith(dist) || !existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${(server.address() as { port: number }).port}/`;

const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)!;
const browser = await chromium.launch({ executablePath: join(cache, shell, 'chrome-headless-shell-linux64', 'chrome-headless-shell'), args: ['--disable-web-security'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X706B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' });
// 0.2.14 UX-F2: count the direct gets of the last message of a subject the page sends over its websocket (only Follow's readLast asks so)
// and the stream infos asked with a subject filter (only readLast asks so: a record by id, also when it is not there)
await ctx.addInitScript(`(() => { const send = WebSocket.prototype.send; window.__lastBySubj = 0; window.__byFilter = 0; WebSocket.prototype.send = function (d) { try { const t = typeof d === 'string' ? d : new TextDecoder().decode(d); if (t.includes('last_by_subj')) window.__lastBySubj++; if (t.includes('subjects_filter')) window.__byFilter++; } catch (e) { /* binary */ } return send.call(this, d); }; })()`);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const status = () => page.textContent('#status');

// 1 connect: the form holds the demo; the key, Connect
await page.goto(url); await wait(2500);
if (await page.locator('#wn-close, .wn button').count() > 0) await page.locator('#wn-close, .wn button').first().click().catch(() => {});
step((await page.inputValue('[name=url]')) === 'wss://nats-demo.uns-as-code.com', '1 the form holds the demo broker', await page.inputValue('[name=url]'));
await page.fill('[name=accessKey]', KEY);
await page.locator('#connect button[type=submit]').tap();
let st = '';
for (let i = 0; i < 30 && !/topics/.test(st); i++) { await wait(1000); st = (await status()) ?? ''; }
step(/nats-demo/.test(st) && /\d+ topics/.test(st), '1 connected, topics arrive', st);
await page.screenshot({ path: join(OUT, '1-topics.png') });

// 2 the model: git next cloned into IndexedDB (the start loads the default model) — wait until the Model Explorer has cards
const t0 = Date.now();
await page.locator('#tabs button[data-tab="model"]').tap();
let cards = 0;
for (let i = 0; i < 240 && cards === 0; i++) { await wait(1000); cards = await page.locator('#mx-canvas .mx-card').count(); }
step(cards > 50, '2 the model git loaded into the tablet (IndexedDB), the map drawn', { cards, links: await page.locator('#mx-canvas .mx-link').count(), secs: Math.round((Date.now() - t0) / 1000), status: await status() });
await page.screenshot({ path: join(OUT, '2-map.png') });

// 3 tap a card: picked, its lines dark, the lines still behind the cards
await page.locator('#mx-canvas .mx-card[data-p="SMProfile-OperationsResponse"]').tap(); await wait(2000);
const state = () => page.evaluate(`({ picked: document.querySelectorAll('#mx-canvas .mx-card.picked').length, lit: document.querySelectorAll('#mx-canvas .mx-link.hl').length, zoom: document.getElementById('mx-zoom-v').textContent, behind: (() => { const k = [...document.querySelector('svg.mx-map').children]; return k.findIndex((c) => c.classList.contains('mx-links')) < k.findIndex((c) => c.classList.contains('mx-cards')); })(), panel: document.querySelector('#mx-panel h2')?.textContent ?? '' })`) as Promise<{ picked: number; lit: number; zoom: string; behind: boolean; panel: string }>;
let s = await state();
step(s.picked === 1 && s.lit > 0 && s.behind && /Operations Response/.test(s.panel), '3 tap a card: picked, its lines lit, lines behind the cards', s);
await page.screenshot({ path: join(OUT, '3-tapped.png') });

// 4 pinch with two fingers (CDP touch events): the zoom changes, the pick stays
const cdp = await ctx.newCDPSession(page);
const box = (await page.locator('#mx-canvas').boundingBox())!;
const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
const touch = (type: string, d: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
await touch('touchStart', 60);
for (let d = 70; d <= 140; d += 10) { await touch('touchMove', d); await wait(40); }
await touch('touchEnd', 0); await wait(1500);
const z = await state();
step(z.zoom !== s.zoom && z.picked === 1 && z.behind, '4 two fingers apart: the map zooms in, the pick stays', { before: s.zoom, after: z.zoom, picked: z.picked });
await page.screenshot({ path: join(OUT, '4-pinched.png') });

// 5 large map, then a tap on the empty map: nothing picked, every line light
await page.locator('#mx-big').tap(); await wait(1200);
step(await page.evaluate(`document.body.classList.contains('mx-big') && getComputedStyle(document.querySelector('header.bar')).display === 'none'`) as boolean, '5 large map: the head hidden', await page.evaluate(`document.body.className`));
await page.screenshot({ path: join(OUT, '5-large.png') });
await page.locator('#mx-panel-close').tap(); await wait(1000);
s = await state();
step(s.picked === 0 && s.lit === 0, '5 × closes the profile: nothing picked, no line lit', s);
await page.locator('#mx-big').tap(); await wait(800);

// 5b (0.2.14 UX-F2) Follow on the tablet: what Follow has not loaded is asked from the broker by id — over nats.ws in the WebView.
// The production orders listed are the active ones, their customer orders are loaded; their customers mostly not: Follow from the
// oldest order on until one asks the broker (a stream info with a subject filter) — its customer order found, the cards there.
await page.locator('#tabs button[data-tab="follow"]').tap(); await wait(1500);
for (let i = 0; i < 60 && (await page.locator('#pick li[data-k]').count()) === 0; i++) await wait(1000);
const t5 = Date.now();
const f = await page.evaluate(`(async () => {
  const rows = (await window.explorer.orders('')).filter((x) => x.sourceId === 'erp-production-orders').reverse();
  let tried = 0;
  for (const r of rows.slice(0, 40)) {
    const asked0 = window.__byFilter, gets0 = window.__lastBySubj; tried++;
    const steps = await window.explorer.follow(r.sourceId, r.id);
    if (window.__byFilter === asked0) continue;
    const so = steps[0] && steps[0].links.find((l) => l.field === 'sales_order_ref');
    return { tried, order: r.sourceId + '/' + r.id, steps: steps.length, salesOrder: so ? so.found : null, asked: window.__byFilter - asked0, directGets: window.__lastBySubj - gets0, reached: [...new Set(steps.slice(1).map((x) => x.sourceId))] };
  }
  return { tried, asked: 0 };
})()`) as { steps?: number; salesOrder?: boolean | null; asked?: number };
step((f.steps ?? 0) > 1 && f.salesOrder === true && (f.asked ?? 0) > 0, '5b Follow on the tablet asks the broker for what it misses (readLast over nats.ws)', { ...f, ms: Date.now() - t5 });
await page.locator('#pick li[data-k]').first().tap(); await wait(3000);
step(await page.locator('#follow-out .step').count() > 1, '5b the Follow cards render', { cards: await page.locator('#follow-out .step').count(), head: (await page.textContent('#follow-out .chain'))?.trim() });
await page.screenshot({ path: join(OUT, '5b-follow.png') });

// 6 restart. Security audit 0.2.14 (finding 4): the app keeps the key only sealed by the Android Keystore (its plugin ExplorerSecrets)
// — Chromium has no such plugin, so here no secret is stored at all (neither plain nor base64) and the restart does not connect by
// itself. On Android the key is kept and the app connects by itself: smoke/keystore-emulator.ts proves the Keystore part there.
const stored = await page.evaluate(`Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k)).join('\\n')`) as string;
const b64 = Buffer.from(KEY, 'utf8').toString('base64');
step(KEY !== '' && !stored.includes(KEY) && !stored.includes(b64.slice(0, 24)) && !/accessKeyEnc|passwordEnc|tokenEnc/i.test(stored), '6 without a Keystore no secret is stored (no key, no base64 of it, no sealed field)', { bytes: stored.length });
await page.reload();
st = '';
for (let i = 0; i < 12 && !/topics/.test(st); i++) { await wait(1000); st = (await status()) ?? ''; }
step(!/topics/.test(st), '6 restart: no key kept without a Keystore — the app does not connect by itself', st);
await page.screenshot({ path: join(OUT, '6-restart.png') });

await browser.close(); server.close();
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
