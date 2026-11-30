// 0.3.0 Process context and Use Cases in the REAL page (approved canvas boards A-process and Main): the Model Explorer over the broker
// shows the site's recipes (filter, bands with their tolerance source, parked marked) and its work record specifications (the chain from
// the anchor, the table, the consumer question). The start is the one of smoke/layers-d.ts: the saved model is the old default, the page
// connects and reads the model over the broker by itself.
//   BROKER=wss://… ACCESS_KEY=… PROBE_OUT=<dir> node --import tsx smoke/process-views.ts      (needs `node build.mjs` first)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
import { findClaude } from '../src/main/compare-run.ts';
import { readFileSync as readSmokePkg } from 'node:fs';
// the app's own version (QA v0.3.0-rc1: a fixed 0.2.21 here showed "0.2.24 is available" over a 0.3.0 app in every screenshot)
const SMOKE_VERSION = (JSON.parse(readSmokePkg(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const out = process.env['PROBE_OUT'] ?? tmpdir();
const broker = process.env['BROKER'] ?? 'nats://127.0.0.1:14322';
const prof = mkdtempSync(join(tmpdir(), 'ux-process-views-'));
// an earlier version's settings: the broker saved as the connection that worked, the model saved as the old default
writeFileSync(join(prof, 'settings.json'), JSON.stringify({ model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1' } }));
const handlers = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), appVersion: SMOKE_VERSION,
  crypt: { available: async () => true, encrypt: async (t: string) => Buffer.from('k:' + t).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 38798 },
  claude: { find: () => findClaude(), spawn, workDir: join(prof, 'compare'), python: async () => undefined } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;

let failures = 0;
// the page's start: it connects and reads the model by itself (a few seconds); the Model Explorer then draws its map
const START_MS = 4000, DRAW_MS = 6000;
const check = (ok: boolean, what: string, got?: unknown) => { if (!ok) failures++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}${ok || got === undefined ? '' : ` — ${JSON.stringify(got).slice(0, 300)}`}`); };

// the settings the page starts with: the old default read as UNS-as-Code
const settings = await handlers['settings']!() as { model?: { source: string; ref?: string; site?: string } };
check(settings.model?.source === 'uns-as-code:' && settings.model.ref === 'current' && settings.model.site === 'werk1', 'S1 the saved old default (GitHub next) starts as uns-as-code: / current / werk1', settings.model);

// opening the model before the connection stands waits for it (the start does both at once)
const opening = handlers['openModel']!('uns-as-code:');
const conn = await handlers['connect']!({ kind: 'nats', url: broker, ...(process.env['ACCESS_KEY'] ? { accessKey: process.env['ACCESS_KEY'] } : {}) }) as { ok: boolean };
check(conn.ok === true, 'C1 connected to the broker', conn);
const openedAt = Date.now();
const opened = await opening as { ok: boolean; tags?: { name: string; version: string }[]; sites?: string[]; message?: string };
check(opened.ok === true && opened.tags?.[0]?.name === 'current' && opened.tags[0].version === '' && (opened.sites ?? []).includes('werk1'), 'M1 openModel(uns-as-code:) — one state "current", site werk1', opened);
const used = await handlers['useModel']!('uns-as-code:', 'current', 'werk1') as { ok: boolean; problems?: number; commit?: string; message?: string };
check(used.ok === true, `M2 useModel reads the model over the broker (${Date.now() - openedAt} ms, ${used.problems ?? '?'} files it could not use)`, used);
const status = await handlers['status']!() as { model?: { tag: string; source?: string; site: string } };
check(status.model?.source === 'uns-as-code:' && status.model.site === 'werk1', 'M3 the status names the broker model', status.model);
const files = existsSync(join(prof, 'models')) ? readdirSync(join(prof, 'models')).length : 0;
check(files === 0, 'M4 nothing was cloned: the model cache is empty', files);

// the real page with these handlers
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
for (const width of [1440, 1008]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => handlers[name]!(...args));
  await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
  await page.waitForTimeout(START_MS);
  for (let i = 0; i < 16; i++) {
    const open = await page.evaluate(() => { let n = 0; for (const sel of ['#whatsnew', '#demo-notice', '#activate']) { const d = document.querySelector(sel) as HTMLDialogElement | null; if (d?.open) { d.close(); n++; } } return n; });
    if (open === 0 && i >= 4) break;
    await page.waitForTimeout(500);
  }
  await page.click('#tabs button[data-tab=model]');
  await page.waitForTimeout(DRAW_MS);
  // Process context: the recipes
  await page.click('#mx-mode button[data-mode=process]');
  await page.waitForSelector('#pv-recipes .pv-table tbody tr', { timeout: 20000 }).catch(() => undefined);
  const rec = await page.evaluate(() => ({ rows: document.querySelectorAll('#pv-recipes tbody tr').length, head: document.querySelector('#mx-process .pv-chip.on')?.textContent ?? '',
    parked: document.querySelectorAll('#pv-recipes .pv-status.parked').length, title: document.querySelector('#pv-recipe .pv-title')?.textContent ?? '',
    visible: !document.getElementById('mx-process')!.classList.contains('hidden') }));
  check(rec.visible && rec.rows > 0, `P1 ${width}px: the Process view lists recipes (${rec.head}, ${rec.rows} rows, ${rec.parked} parked)`, rec);
  check(rec.parked > 0, `P2 ${width}px: parked recipes are marked`, rec.parked);
  await page.screenshot({ path: join(out, `process-${width}-start.png`) });
  // a person types a machine, then picks a parked recipe
  await page.fill('#pv-q', 'sgm-004');
  await page.waitForTimeout(300);
  const filtered = await page.evaluate(() => document.querySelectorAll('#pv-recipes tbody tr').length);
  check(filtered > 0 && filtered < rec.rows, `P3 ${width}px: the filter "sgm-004" narrows the list (${filtered} of ${rec.rows})`, filtered);
  await page.click('#pv-recipes tbody tr:has(.pv-status.parked)');
  await page.waitForTimeout(400);
  const det = await page.evaluate(() => ({ title: document.querySelector('#pv-recipe .pv-title')?.textContent ?? '', parked: document.querySelector('#pv-recipe .pv-parked')?.textContent ?? '',
    bands: document.querySelectorAll('#pv-recipe .pv-bands tbody tr').length, binding: document.querySelectorAll('#pv-recipe .pv-bands .pv-tol.binding').length,
    estimate: document.querySelectorAll('#pv-recipe .pv-bands .pv-tol.estimate').length, sel: document.querySelectorAll('#pv-recipes tr.sel').length }));
  check(det.sel === 1 && det.title !== '' && /Parked/.test(det.parked), `P4 ${width}px: a click opens the recipe with its parked reason (${det.title})`, det);
  check(det.bands > 0 && det.binding > 0 && det.estimate > 0, `P5 ${width}px: its bands show binding and estimated tolerances (${det.bands} bands, ${det.binding} binding, ${det.estimate} estimate)`, det);
  await page.screenshot({ path: join(out, `process-${width}-recipe.png`) });
  const overP = await page.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ...[...document.querySelectorAll('#mx-process .pv-pane')].map((p) => p.scrollWidth - p.clientWidth)].filter((x) => x > 0));
  check(overP.length === 0, `P6 ${width}px: nothing runs past the window or a pane`, overP);
  // Use Cases: the work records
  await page.click('#mx-mode button[data-mode=usecases]');
  await page.waitForSelector('#mx-usecases .pv-wr', { timeout: 20000 }).catch(() => undefined);
  const wr = await page.evaluate(() => ({ n: document.querySelectorAll('#mx-usecases .pv-wr').length, head: document.querySelector('#mx-usecases .pv-chip.on')?.textContent ?? '' }));
  check(wr.n > 0, `U1 ${width}px: the Use Cases view lists work records (${wr.head})`, wr);
  await page.screenshot({ path: join(out, `usecases-${width}-start.png`) });
  await page.click('#mx-usecases .pv-wr:nth-child(2)');
  await page.waitForTimeout(400);
  const ud = await page.evaluate(() => ({ title: document.querySelector('#pv-wr .pv-title')?.textContent ?? '', sel: document.querySelector('#mx-usecases .pv-wr.sel')?.getAttribute('data-wr'),
    chain: document.querySelectorAll('#pv-wr .pv-cls').length, rows: document.querySelectorAll('#pv-wr .pv-table tbody tr').length, used: document.querySelector('#pv-wr .pv-tag.used')?.textContent ?? '' }));
  check(ud.title !== '' && ud.chain > 0 && ud.rows > 0, `U2 ${width}px: a click opens the record: chain from the anchor and the table (${ud.sel}: ${ud.chain} classes, ${ud.rows} rows)`, ud);
  check(/used by/.test(ud.used), `U3 ${width}px: the consumer question that uses it (${ud.used})`, ud.used);
  await page.screenshot({ path: join(out, `usecases-${width}-record.png`) });
  const overU = await page.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ...[...document.querySelectorAll('#mx-usecases .pv-pane')].map((p) => p.scrollWidth - p.clientWidth)].filter((x) => x > 0));
  check(overU.length === 0, `U4 ${width}px: nothing runs past the window or a pane`, overU);
  check(errors.length === 0, `E1 ${width}px: no page error`, errors);
  await page.close();
}
await browser.close();
console.log(failures === 0 ? 'GREEN process views' : `RED process views: ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
