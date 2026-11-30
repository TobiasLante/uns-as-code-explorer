// UX-AK2 UI oracle (0.2.3, owner 28.10.2026: "du machst wieder mal 80 %"): the owner's own path through the REAL page and handlers,
// against the real demo broker. An install updated over 0.1.x/0.2.x with the old hub connection (tls + creds + CA) saved:
//  1 the form opens on the demo (wss), the old hub fills nothing, nothing connects by itself
//  2 the old saved connection + a pasted key: a clear message, no silent connect to the hub
//  3 pick "UNS-as-Code demo", paste the key, Connect: connected to the demo, topics arrive
//  4 restart (new handlers, same profile): connects to the demo BY ITSELF with the kept key
//   SMOKE_KEY=<access key> SMOKE_OUT=/tmp/x.png node --import tsx smoke/upgrade-demo.ts      (exit 1 on any failed step)
import { chromium } from 'playwright-core';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { saveSettings } from '../src/main/settings.ts';
import type { Crypt } from '../src/main/settings-types.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;   // Electron has one; Node 20 does not
const KEY = process.env['SMOKE_KEY'] ?? '';
const DEMO = 'wss://nats-demo.uns-as-code.com';
const crypt: Crypt = { available: async () => true, encrypt: async (t) => Buffer.from(t, 'utf8').reverse(), decrypt: async (b) => Buffer.from(b).reverse().toString('utf8') };
const profile = mkdtempSync(join(tmpdir(), 'ux-ak2-ui-'));
const settingsFile = join(profile, 'settings.json');
const hub = { kind: 'nats' as const, url: 'tls://192.0.2.99:38110', credsFile: 'C:\\Users\\x\\UNS-0.1.2-win\\connection\\explorer.creds', caFile: 'C:\\Users\\x\\UNS-0.1.2-win\\connection\\ca.pem' };
await saveSettings(settingsFile, { connect: hub, connections: [{ name: 'test', connect: hub }], whatsNewSeen: '9.9.9' }, crypt);

const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)!;
const exe = ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find((p) => existsSync(p));
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
let failed = 0;
const check = (step: string, ok: boolean, got: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${step} — ${JSON.stringify(got)}`); if (!ok) failed++; };

async function open() {
  const handlers = createHandlers({ settingsFile, cacheDir: join(profile, 'models'), crypt }) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => handlers[name]!(...args));
  await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
  await page.waitForTimeout(1500);
  if (await page.locator('#whatsnew[open]').count()) await page.click('#wn-close');
  return page;
}
const form = async (page: Awaited<ReturnType<typeof open>>) => ({ url: await page.inputValue('[name=url]'), creds: await page.inputValue('[name=credsFile]'), ca: await page.inputValue('[name=caFile]'), key: (await page.inputValue('[name=accessKey]')).length > 0 });
const msg = async (page: Awaited<ReturnType<typeof open>>) => (await page.textContent('#connect-msg')) ?? '';
const waitMsg = async (page: Awaited<ReturnType<typeof open>>, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = await msg(page); if (/connected to|: /.test(m) && !/Connecting/.test(m)) return m; await page.waitForTimeout(300); } return msg(page); };

// 0 (owner 28.10.: "ich kann den token nicht speichern wenn ich unter save gehe"): pick the demo, paste the key, Save — no Connect.
//   The key must be kept for the demo, and the next start must connect by itself.
{
  const p0 = await open();
  await p0.selectOption('#conn-pick', 'UNS-as-Code demo');
  await p0.fill('[name=accessKey]', KEY);
  await p0.click('#conn-save'); await p0.waitForTimeout(600);
  const note = (await p0.textContent('#conn-note')) ?? '';
  check('0 Save on the picked demo with a key: saved', /saved/i.test(note) && !/built in/i.test(note), note);
  await p0.close();
  const p1 = await open();
  // finding 6 (0.2.15, contract change): the key stays in the main process — the form says it is stored, its field stays empty
  const k = { field: (await p1.inputValue('[name=accessKey]')).length, stored: /stored/.test((await p1.getAttribute('[name=accessKey]', 'placeholder')) ?? '') };
  check('0 next start: the form says the key is stored (never the key itself)', k.field === 0 && k.stored, k);
  const m0 = await waitMsg(p1);
  check('0 next start: connected to the demo by itself', m0.includes(`connected to ${DEMO}`), m0);
  await p1.evaluate('window.explorer.disconnect()'); await p1.close();
  // back to the old install for steps 1-4: no demo key yet
  await saveSettings(settingsFile, { connect: hub, connections: [{ name: 'test', connect: hub }], whatsNewSeen: '9.9.9' }, crypt);
}
// 1
let page = await open();
const f1 = await form(page);
check('1 the form opens on the demo, the old hub fills nothing', f1.url === DEMO && f1.creds === '' && f1.ca === '', f1);
const opts = await page.locator('#conn-pick option').allTextContents();
check('1 the demo is the first saved connection, the own one after it', opts[1] === 'UNS-as-Code demo' && opts.includes('test'), opts);
await page.waitForTimeout(1500);
check('1 nothing connected by itself (no key yet)', !/connected to/.test(await msg(page)), await msg(page));
// 2
await page.selectOption('#conn-pick', 'test'); await page.fill('[name=accessKey]', KEY); await page.click('#connect button[type=submit]');
const m2 = await waitMsg(page);
check('2 old hub + pasted key: a clear message, not connected', /access key/i.test(m2) && /creds file/i.test(m2) && !/connected to/.test(m2), m2);
// 3
await page.selectOption('#conn-pick', 'UNS-as-Code demo');
const f3 = await form(page);
check('3 picking the demo empties the hub fields', f3.url === DEMO && f3.creds === '' && f3.ca === '', f3);
await page.fill('[name=accessKey]', KEY); await page.click('#connect button[type=submit]');
const m3 = await waitMsg(page);
check('3 connected to the demo', m3.includes(`connected to ${DEMO}`), m3);
// 0.2.7 UX-SC1: "connected" comes before the scan — the topics fill in during it, so wait for them (at most 30 s)
let bar3 = '';
for (let t = Date.now(); Date.now() - t < 30000 && !/[1-9][\d,]* topics/.test(bar3); await page.waitForTimeout(500)) bar3 = (await page.textContent('#status, .status, footer').catch(() => '')) ?? '';
check('3 topics arrive', /[1-9][\d,]* topics/.test(bar3), bar3.slice(0, 120));
check('3 the key is kept only encrypted', !readFileSync(settingsFile, 'utf8').includes(KEY.slice(0, 40)), 'settings.json scanned');
await page.evaluate('window.explorer.disconnect()'); await page.close();
// 4
page = await open();
const m4 = await waitMsg(page);
check('4 restart: connected to the demo by itself', m4.includes(`connected to ${DEMO}`), m4);
// 0.2.7 UX-SC1: "connected" comes before the scan — the topics fill in during it, so wait for them (at most 30 s)
let bar4 = '';
for (let t = Date.now(); Date.now() - t < 30000 && !/[1-9][\d,]* topics/.test(bar4); await page.waitForTimeout(500)) bar4 = (await page.textContent('#status, .status, footer').catch(() => '')) ?? '';
check('4 topics arrive after the restart', /[1-9][\d,]* topics/.test(bar4), bar4.slice(0, 120));
if (process.env['SMOKE_OUT']) await page.screenshot({ path: process.env['SMOKE_OUT'] });
await browser.close();
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
