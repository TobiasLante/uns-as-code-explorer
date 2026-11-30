// Screenshots for the Special Edition page (0.2.21, opt-b3, 18.11.2026; asked by opt-81 for the owner): the REAL page and handlers, the
// model next and the demo broker. (1) the Model Explorer — the plant tree from the model and one machine open; (2) MCP / Claude → Compare
// replaying a recorded live run. The status line (broker host) is hidden; no key, host or path in the pictures.
//   PROBE_KEY=<access key> PROBE_OUT=<dir> [PROBE_MACHINE=sgm-004] node --import tsx smoke/shots-probe.ts
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const out = process.env['PROBE_OUT'] ?? tmpdir();
const prof = mkdtempSync(join(tmpdir(), 'ux-shots-'));
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), crypt: { available: async () => false, encrypt: async () => Buffer.alloc(0), decrypt: async () => '' },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 38798 },
  claude: { find: () => undefined, spawn, workDir: process.env['PROBE_RUNS'] ?? join(prof, 'compare') } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: Number(process.env['PROBE_W'] ?? 1600), height: Number(process.env['PROBE_H'] ?? 1000) } });
await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => h[name]!(...args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
await page.waitForTimeout(1500);
for (const d of ['#whatsnew', '#demo-notice', '#activate']) if (await page.locator(`${d}[open]`).count()) await page.evaluate((s) => (document.querySelector(s) as HTMLDialogElement).close(), d);
await page.waitForTimeout(8000);
await page.fill('[name=accessKey]', process.env['PROBE_KEY'] ?? '');
await page.click('#connect button[type=submit]');
await page.waitForTimeout(45000);
// no host in the pictures
// (the page's CSP refuses a style tag — the elements are hidden through the DOM)
await page.evaluate(() => { document.getElementById('status')!.style.visibility = 'hidden'; document.getElementById('cc-state')!.style.display = 'none'; });
// (1) the Model Explorer: entities, the tree unfolded down to the machine
await page.click('#tabs button[data-tab=model]');
await page.waitForTimeout(1500);
await page.click('#mx-mode button[data-mode=entities]');
await page.waitForTimeout(2000);
const want = process.env['PROBE_MACHINE'] ?? 'sgm-004';
// fold out (▸) row by row until the machine's row is there
for (let i = 0; i < 40; i++) {
  const hit = page.locator(`#mx-plant-rows tr[data-key^="i:"][data-key$="${want}"]`);
  if (await hit.count()) { await hit.first().click(); break; }
  const closed = page.locator('#mx-plant-rows tr.parent', { has: page.locator('.tw', { hasText: '▸' }) });
  if (await closed.count() === 0) break;
  await closed.first().click();
  await page.waitForTimeout(1200);
}
await page.waitForTimeout(2000);
// the CNC branch folded again (the tree fits the picture), then the machine opened again, the page at its top
const target = await page.$eval(`#mx-plant-rows tr[data-key^="i:"][data-key$="${want}"]`, (r) => r.getAttribute('data-key') ?? '').catch(() => '');
for (let i = 0; i < 20 && target !== ''; i++) {
  const keys = await page.$$eval('#mx-plant-rows tr.parent', (rs, t) => rs.filter((r) => r.querySelector('.tw')?.textContent === '▾').map((r) => r.getAttribute('data-key') ?? '')
    .filter((k) => k.startsWith('i:') && k !== t && /cnc/.test(k)), target);   // the long CNC branch only — ids are codes, not paths
  if (keys.length === 0) break;
  await page.click(`#mx-plant-rows tr[data-key="${keys[0]}"]`);
  await page.waitForTimeout(800);
}
if (target !== '') { await page.click(`#mx-plant-rows tr[data-key="${target}"]`); await page.waitForTimeout(2500); }
await page.evaluate(() => { document.querySelector('main')!.scrollTop = 0; });
await page.waitForTimeout(1500);
await page.screenshot({ path: join(out, 'explorer-shot-model.png') });
// (2) MCP / Claude → Compare in the Claude Desktop way (two windows): a question picked, the steps and the live feed of Claude's calls
await page.click('#tab-mcp');
await page.waitForTimeout(800);
await page.click('#mcp-subtabs button[data-sub=compare]');
await page.waitForTimeout(65000);   // the questions come once a minute
await page.locator('#stage-questions button').first().click();
await page.click('#stage-copy');
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, 'explorer-shot-claude.png') });
await page.click('#stage-modes button[data-mode=desktop-seq]');
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, 'explorer-shot-claude-seq.png') });
await page.click('#stage-modes button[data-mode=live]');
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, 'explorer-shot-claude-live-empty.png') });
// 0.2.21 (owner: "auf dem laptop … zerschossen"): the lanes and the steps keep a readable height at any window size, the footer below them
const box = async (sel: string) => (await page.locator(sel).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
const lane = await box('#lane-plain'), foot = await box('.stage-foot.live-only');
console.log('LAYOUT live lane', Math.round(lane.height), 'px high; footer below it:', foot.y >= lane.y + lane.height - 1);
await page.click('#stage-modes button[data-mode=desktop-seq]');
await page.waitForTimeout(500);
const steps = await box('#desktop-steps'), foot2 = await box('.stage-foot.desktop-only');
console.log('LAYOUT desktop steps', Math.round(steps.height), 'px high; footer below them:', foot2.y >= steps.y + steps.height - 1);
if (lane.height < 400 || steps.height < 300 || foot.y < lane.y + lane.height - 1 || foot2.y < steps.y + steps.height - 1) { console.log('LAYOUT FAIL'); process.exitCode = 1; }
await browser.close();
process.exit(0);
