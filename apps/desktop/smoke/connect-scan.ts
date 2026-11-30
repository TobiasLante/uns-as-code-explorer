// UX-SC1 UI oracle (0.2.7, owner 29.10.2026: "wir müssen verbinden und scannen trennen … einloggen -> connected -> scanning …
// Scanning unter den Topics und der Fortschritt muss sichtbar sein"; 0.2.6 took 2-4 minutes until "connected").
// The owner's path through the REAL page and handlers against the real demo broker (NATS, the key in "Access key"):
//  1 Connect: "Logging in" while it logs in, then "connected" within 20 s — not after the history
//  2 the Topics tab opens by itself and shows the scan with a progress bar, the status bar says scanning
//  3 the topics fill in while it scans (the count in the status bar grows before the scan is done)
//  4 the scan ends: "Scan done" with the values read; the broker's own $… streams are not read
//   SMOKE_KEY=<access key> SMOKE_OUT=/tmp/x.png node --import tsx smoke/connect-scan.ts      (exit 1 on any failed step)
import { chromium } from 'playwright-core';
import { mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import type { Crypt } from '../src/main/settings-types.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;   // Electron has one; Node 20 does not
const KEY = process.env['SMOKE_KEY'] ?? '';
const crypt: Crypt = { available: async () => true, encrypt: async (t) => Buffer.from(t, 'utf8').reverse(), decrypt: async (b) => Buffer.from(b).reverse().toString('utf8') };
const profile = mkdtempSync(join(tmpdir(), 'ux-sc1-ui-'));
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)!;
const exe = ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find((p) => existsSync(p));
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
let failed = 0;
const check = (step: string, ok: boolean, got: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${step} — ${JSON.stringify(got)}`); if (!ok) failed++; };

const handlers = createHandlers({ settingsFile: join(profile, 'settings.json'), cacheDir: join(profile, 'models'), crypt }) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => handlers[name]!(...args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
await page.waitForTimeout(1500);
if (await page.locator('#whatsnew[open]').count()) await page.click('#wn-close');

await page.selectOption('#conn-pick', 'UNS-as-Code demo');
await page.fill('[name=accessKey]', KEY);
const t0 = Date.now();
await page.click('#connect button[type=submit]');
await page.waitForTimeout(300);
const first = (await page.textContent('#connect-msg')) ?? '';
check('1 while it logs in: "Logging in"', /Logging in/.test(first), first.slice(0, 80));
let m = '';
while (Date.now() - t0 < 20000) { m = (await page.textContent('#connect-msg')) ?? ''; if (/connected to|: /.test(m) && !/Logging in/.test(m)) break; await page.waitForTimeout(200); }
const secs = (Date.now() - t0) / 1000;
check('1 connected within 20 s, not after the history', /connected to wss:\/\/nats-demo/.test(m) && secs < 20, { msg: m, secs });
await page.waitForTimeout(1500);
const onTopics = await page.locator('#view-topics.on').count() === 1;
const scan = (await page.textContent('#scan')) ?? '';
const bar = (await page.textContent('#status')) ?? '';
check('2 the Topics tab is open and shows the scan with a progress bar', onTopics && /Scanning what the broker holds/.test(scan) && await page.locator('#scan progress').count() === 1, { onTopics, scan: scan.slice(0, 120) });
check('2 the status bar says scanning', /scanning/.test(bar), bar);
if (process.env['SMOKE_OUT']) await page.screenshot({ path: process.env['SMOKE_OUT'] });
const count = async () => Number(((await page.textContent('#status')) ?? '').match(/· ([\d,]+) topics/)?.[1]?.replace(/,/g, '') ?? '0');
const seen: number[] = [];
for (let i = 0; i < 20 && /Scanning/.test((await page.textContent('#scan')) ?? ''); i++) { seen.push(await count()); await page.waitForTimeout(700); }
check('3 the topics fill in while it scans', seen.length > 1 && seen.at(-1)! > seen[0]! && seen.at(-1)! > 0, seen);
let done = '';
while (Date.now() - t0 < 300000) { done = (await page.textContent('#scan')) ?? ''; if (/Scan done/.test(done)) break; await page.waitForTimeout(1000); }
check('4 the scan ends: "Scan done" with the values read, the $… streams not read', /Scan done · [\d,]+ values from 3 streams · live from here on/.test(done), { done, secs: (Date.now() - t0) / 1000 });
if (process.env['SMOKE_OUT']) await page.screenshot({ path: process.env['SMOKE_OUT'].replace(/\.png$/, '-done.png') });
await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
