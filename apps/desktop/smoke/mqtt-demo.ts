// UX-AK4 UI oracle (0.2.7, owner 29.10.2026 on 0.2.6: "das hast du aber toll getestet" — the access key in "Access key" with MQTT
// picked gave "auth: Not authorized"; the 0.2.6 check had put the key into "Password", which is not the owner's path).
// The owner's own path through the REAL page and handlers against the real demo broker, MQTT over wss:
//  1 MQTT, the demo's MQTT URL, the key ONLY in "Access key" (User and Password empty), Connect: connected, topics arrive
//  2 a wrong key in "Access key": refused, not connected
//  3 the key in "Access key" AND something in "Password": a clear message, not connected
//  4 the key in "Password" (User empty) still connects
//   SMOKE_KEY=<access key> SMOKE_OUT=/tmp/x.png node --import tsx smoke/mqtt-demo.ts      (exit 1 on any failed step)
import { chromium } from 'playwright-core';
import { mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHandlers } from '../src/main/handlers.ts';
import type { Crypt } from '../src/main/settings-types.ts';

const KEY = process.env['SMOKE_KEY'] ?? '';
const MQTT_DEMO = 'wss://mqtt-demo.uns-as-code.com/mqtt';
const crypt: Crypt = { available: async () => true, encrypt: async (t) => Buffer.from(t, 'utf8').reverse(), decrypt: async (b) => Buffer.from(b).reverse().toString('utf8') };
const profile = mkdtempSync(join(tmpdir(), 'ux-ak4-ui-'));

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

const msg = async () => (await page.textContent('#connect-msg')) ?? '';
async function connect(f: { accessKey?: string; user?: string; password?: string }) {
  await page.click('[data-tab=connect]');
  await page.click('#disconnect'); await page.waitForTimeout(500);
  await page.check('input[name=kind][value=mqtt]');
  await page.fill('[name=url]', MQTT_DEMO);
  for (const k of ['accessKey', 'user', 'password', 'credsFile', 'caFile'] as const) await page.fill(`[name=${k}]`, (f as Record<string, string | undefined>)[k] ?? '');
  await page.click('#connect button[type=submit]');
  const t = Date.now();
  while (Date.now() - t < 20000) { const m = await msg(); if (m !== '' && !/Connecting|Logging in/.test(m)) return m; await page.waitForTimeout(300); }
  return msg();
}
const topicsShown = async () => Number(((await page.textContent('body'))?.match(/mqtt-demo[^·]*· ([\d,]+) topics/)?.[1] ?? '0').replace(/,/g, ''));

const m1 = await connect({ accessKey: KEY });
check('1 MQTT, key only in "Access key": connected', /connected to wss:\/\/mqtt-demo/.test(m1), m1);
await page.waitForTimeout(10000);
const n1 = await topicsShown();
check('1 topics arrive (the retained last values at once + live)', n1 >= 240, n1);
await page.screenshot({ path: process.env['SMOKE_OUT'] ?? join(profile, 'mqtt-demo.png') });

const m2 = await connect({ accessKey: 'eyJ0eXAiOiJKV1QifQ.wrong.key' });
check('2 a wrong key: refused, not connected', /auth/.test(m2) && !/connected to/.test(m2), m2);

const m3 = await connect({ accessKey: KEY, password: 'something' });
check('3 key AND password: a clear message, not connected', /either/.test(m3) && !/connected to/.test(m3), m3);

const m4 = await connect({ password: KEY });
check('4 the key in "Password" still connects', /connected to wss:\/\/mqtt-demo/.test(m4), m4);

await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
