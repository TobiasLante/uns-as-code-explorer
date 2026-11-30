// Proves in the REAL page that the Explorer shows the plant model from UNS-as-Code over the broker, so a person sees the model and never
// the model git (0.2.24). A broker with UNSaC's unsac.query.model (UNSaC 0.8.1 M1) — the demo, or a local one with the responder — then the start as a
// person has it: the saved model is the OLD default (the git on GitHub), the page connects and opens the model by itself; the Model
// Explorer shows the plant, and nothing on the page names the git, GitHub or "next".
//   BROKER=nats://… [ACCESS_KEY=…] PROBE_OUT=<dir> node --import tsx smoke/broker-model.ts      (needs `node build.mjs` first)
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
const prof = mkdtempSync(join(tmpdir(), 'ux-broker-model-'));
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

// the real page with these handlers: the start connects and opens the model by itself
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
for (const width of [1440, 1280, 1008]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => handlers[name]!(...args));
  await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
  await page.waitForTimeout(START_MS);
  // a person closes the notices; over the demo (wss) the demo notice can open a few seconds after the start, so close what is open until it stays closed
  for (let i = 0; i < 16; i++) {
    const open = await page.evaluate(() => { let n = 0; for (const sel of ['#whatsnew', '#demo-notice', '#activate']) { const d = document.querySelector(sel) as HTMLDialogElement | null; if (d?.open) { d.close(); n++; } } return n; });
    if (open === 0 && i >= 4) break;
    await page.waitForTimeout(500);
  }
  await page.click('#tabs button[data-tab=model]');
  await page.waitForTimeout(DRAW_MS);
  await page.screenshot({ path: join(out, `broker-model-${width}.png`) });
  const text = await page.evaluate(() => document.body.innerText);
  const statusLine = await page.textContent('#status');
  check(/model UNS-as-Code \(werk1\)/.test(statusLine ?? ''), `P1 ${width}px: the status says "model UNS-as-Code (werk1)"`, statusLine);
  const bad = ['model git', 'github.com/TobiasLante/osf-schemas', 'osf-schemas', 'model next', 'model current'].filter((w) => text.toLowerCase().includes(w.toLowerCase()));
  check(bad.length === 0, `P2 ${width}px: the page never names the git, osf-schemas or "next"`, bad);
  check(/profiles/.test(text) && !/0\s+profiles/.test(text), `P3 ${width}px: the Model Explorer shows the profiles`);
  check(errors.length === 0, `P4 ${width}px: no page error`, errors);
  // QA rc5 (11-tab-model at ~1000 px): the head of the Model Explorer (modes, counts, reload) and its tools stay inside the window — no
  // horizontal scrollbar; the map itself may scroll inside its own frame
  const over = await page.evaluate(() => [...document.querySelectorAll('#view-model .mx-head, #view-model .mx-head > *, #view-model .mx-counts > *, #mx-tools, #mx-tools > *')]
    .map((e) => ({ id: e.id || e.className, r: Math.round(e.getBoundingClientRect().right) })).filter((x) => x.r > document.documentElement.clientWidth)
    .concat(document.documentElement.scrollWidth > document.documentElement.clientWidth ? [{ id: 'page', r: document.documentElement.scrollWidth }] : []));
  check(over.length === 0, `P5 ${width}px: nothing of the Model Explorer's head runs past the window`, over);
  await page.close();
}
await browser.close();
console.log(failures === 0 ? 'GREEN broker model' : `RED broker model: ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
