// Pictures for the public README (0.2.21, opt-b3, 19.11.2026; owner: "readme mit detaillierten anleitungen, auch mit bildern, für manager
// und gewöhnliche menschen"). The REAL page and handlers as a download with an activation sees them: the activation dialog at the first
// start, then the demo plant through a real 2-hour key from the issuer, the model next, MCP / Claude with TWO REAL Claude Code sessions.
//   PROBE_CODE=<file with the activation code> PROBE_OUT=<dir> node --import tsx smoke/docs-shots.ts      (needs `node build.mjs` first)
// The code and the key never reach a picture or the output.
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
import { readFileSync as readSmokePkg } from 'node:fs';
// the app's own version (QA v0.3.0-rc1: a fixed 0.2.21 here showed "0.2.24 is available" over a 0.3.0 app in every screenshot)
const SMOKE_VERSION = (JSON.parse(readSmokePkg(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const prof = process.env['PROBE_PROFILE'] ?? mkdtempSync(join(tmpdir(), 'ux-docs-'));
// the profile made here goes when the smoke ends (each holds ~340 MB; 0.3.0: 1 279 left in /tmp filled the build host) — a given one stays
if (process.env['PROBE_PROFILE'] === undefined) process.on('exit', () => { try { rmProfile(prof, { recursive: true, force: true }); } catch { /* gone already */ } });
const defaultsFile = join(prof, 'explorer-defaults.json');
writeFileSync(defaultsFile, JSON.stringify({ activation: { code, endpoints: ['https://keys.uns-as-code.com/v1/activate', 'https://nats-demo.uns-as-code.com/v1/activate'] } }));
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), defaultsFile, appVersion: SMOKE_VERSION,
  // a keychain as the person's computer has one (a headless Linux has none — its warning is no picture for the README); kept in memory
  crypt: { available: async () => true, encrypt: async (t: string) => Buffer.from('k:' + t).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 38796 },
  claude: { find: () => findClaude(), spawn, workDir: join(prof, 'compare'),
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

// (1) the first start: the activation dialog
await page.goto(url);
await page.waitForTimeout(2500);
await closeDialogs();
await page.waitForTimeout(500);
if (process.env['PROBE_PROFILE'] === undefined) await shot('01-first-start.png');
if (process.env['PROBE_FIRST_ONLY'] !== undefined) { await browser.close(); process.exit(0); }
// (2) activate as a person would (one click, no e-mail) — the page starts again and connects by itself
const needed = ((await h['settings']!()) as { activation?: { needed: boolean } }).activation?.needed !== false;
const a = needed ? await h['activate']!({}) as { ok: boolean; message?: string } : { ok: true };
console.log('ACTIVATE', needed ? (a.ok ? 'ok' : a.message) : 'kept from the profile');
await page.goto(url);
await page.waitForTimeout(2000);
await closeDialogs();
await page.waitForTimeout(50000);   // the scan
await closeDialogs();
console.log('STATUS', (await page.textContent('#status'))?.replace(/wss?:\/\/\S+/, '<broker>'));
await page.click('#tabs button[data-tab=topics]').catch(() => undefined);
await page.waitForTimeout(1500);
for (const k of ['factory', 'factory.werk1']) { const r = page.locator(`tr[data-key="${k}"]`); if (await r.count()) { await r.first().click(); await page.waitForTimeout(1200); } }
await shot('02-topics.png');
// (3) the Model Explorer: the plant, one machine open
await page.click('#tabs button[data-tab=model]');
await page.waitForTimeout(1500);
await page.click('#mx-mode button[data-mode=entities]');
await page.waitForTimeout(2000);
const want = 'sgm-004';
for (let i = 0; i < 40; i++) {
  const hit = page.locator(`#mx-plant-rows tr[data-key^="i:"][data-key$="${want}"]`);
  if (await hit.count()) { await hit.first().click(); break; }
  const closed = page.locator('#mx-plant-rows tr.parent', { has: page.locator('.tw', { hasText: '▸' }) });
  if (await closed.count() === 0) break;
  await closed.first().click();
  await page.waitForTimeout(1200);
}
await page.waitForTimeout(2000);
const target = await page.$eval(`#mx-plant-rows tr[data-key^="i:"][data-key$="${want}"]`, (r) => r.getAttribute('data-key') ?? '').catch(() => '');
for (let i = 0; i < 20 && target !== ''; i++) {
  const keys = await page.$$eval('#mx-plant-rows tr.parent', (rs, t) => rs.filter((r) => r.querySelector('.tw')?.textContent === '▾').map((r) => r.getAttribute('data-key') ?? '')
    .filter((k) => k.startsWith('i:') && k !== t && /cnc/.test(k)), target);
  if (keys.length === 0) break;
  await page.click(`#mx-plant-rows tr[data-key="${keys[0]}"]`);
  await page.waitForTimeout(800);
}
if (target !== '') { await page.click(`#mx-plant-rows tr[data-key="${target}"]`); await page.waitForTimeout(2500); }
await page.evaluate(() => { document.querySelector('main')!.scrollTop = 0; });
await page.waitForTimeout(1000);
await shot('03-model-explorer.png');
// (4) MCP / Claude: Readiness, Set-up
await page.click('#tab-mcp');
await page.waitForTimeout(1000);
await page.click('#mcp-subtabs button[data-sub=readiness]');
await page.waitForTimeout(3000);
await shot('04-readiness.png');
await page.click('#mcp-subtabs button[data-sub=setup]');
await page.waitForTimeout(1500);
await shot('05-setup.png');
// (5) Compare: the Claude Desktop way, then live side by side
await page.click('#mcp-subtabs button[data-sub=compare]');
await page.waitForTimeout(65000);   // the questions come once a minute
const qs = await page.$$eval('#stage-qselect option', (os) => os.map((o) => (o as HTMLOptionElement).value + ' ' + (o.textContent ?? '').slice(0, 60)));
console.log('QUESTIONS', qs.join(' | '));
const pick = qs.findIndex((q) => /morning-plant-pulse/.test(q));
if (pick >= 0) await page.selectOption('#stage-qselect', String(pick));
await page.click('#stage-modes button[data-mode=desktop-seq]');
await page.waitForTimeout(800);
await shot('06-compare-claude-desktop.png');
await page.click('#stage-modes button[data-mode=live]');
await page.waitForTimeout(800);
await page.click('#stage-run');
const t0 = Date.now();
while (Date.now() - t0 < 10 * 60 * 1000) {
  const st = await h['compareState']!() as { lanes: Record<string, { status: string }> } | undefined;
  if (st && Object.values(st.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status))) break;
  await page.waitForTimeout(3000);
}
await page.waitForTimeout(1500);
const st = await h['compareState']!() as { lanes: Record<string, { status: string; ms: number; tools: { plant: boolean }[]; problems?: { tool: string; why: string }[] }> };
for (const [k, l] of Object.entries(st.lanes)) console.log(`LANE ${k}: ${l.status} ${(l.ms / 1000).toFixed(0)} s, tools ${l.tools.length} (plant ${l.tools.filter((t) => t.plant).length}), problems ${JSON.stringify(l.problems ?? [])}`);
await page.evaluate(() => document.getElementById('lane-plain')!.scrollIntoView({ block: 'start' }));
await page.evaluate(() => { document.querySelector('main')!.scrollTop -= 90; });
await page.waitForTimeout(800);
await shot('07-compare-live.png');
await browser.close();
process.exit(0);
