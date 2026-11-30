// (header of docs-shots.ts) Pictures for the public README (0.2.21, opt-b3, 19.11.2026; owner: "readme mit detaillierten anleitungen, auch mit bildern, für manager
// und gewöhnliche menschen"). The REAL page and handlers as a download with an activation sees them: the activation dialog at the first
// start, then the demo plant through a real 2-hour key from the issuer, the model next, MCP / Claude with TWO REAL Claude Code sessions.
//   PROBE_CODE=<file with the activation code> PROBE_OUT=<dir> node --import tsx smoke/docs-shots.ts      (needs `node build.mjs` first)
// The code and the key never reach a picture or the output.
import { chromium } from 'playwright-core';
import { readFileSync as readSmokePkg } from 'node:fs';
// the app's own version (QA v0.3.0-rc1: a fixed 0.2.21 here showed "0.2.24 is available" over a 0.3.0 app in every screenshot)
const SMOKE_VERSION = (JSON.parse(readSmokePkg(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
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


// ---- six-questions run (opt-b3, 20.11.2026, owner: „du testes selber heute Nacht alle 6 fragen … die Antworten müssen 1a … sein"):
// the real page and handlers, two real Claude Code sessions per question, the demo broker; every lane's answer, tools and problems saved as
// they are — nothing changed, nothing picked. PROBE_ONLY=<comma list of question ids> narrows.
import { writeFileSync as wf } from 'node:fs';
await page.goto(url);
await page.waitForTimeout(2000);
const needed6 = ((await h['settings']!()) as { activation?: { needed: boolean } }).activation?.needed !== false;
const a6 = needed6 ? await h['activate']!({}) as { ok: boolean; message?: string } : { ok: true };
console.log('ACTIVATE', needed6 ? (a6.ok ? 'ok' : a6.message) : 'kept from the profile');
await page.goto(url);
await page.waitForTimeout(2000);
await closeDialogs();
await page.waitForTimeout(90000);   // the scan, then the sources read ahead
await closeDialogs();
console.log('STATUS', (await page.textContent('#status'))?.replace(/wss?:\/\/\S+/, '<broker>'));
await page.click('#tab-mcp');
await page.waitForTimeout(1000);
await page.click('#mcp-subtabs button[data-sub=compare]');
await page.waitForTimeout(65000);   // the questions
await page.click('#stage-modes button[data-mode=live]');
const qs6 = await page.$$eval('#stage-qselect option', (os) => os.map((o) => ({ v: (o as HTMLOptionElement).value, t: o.textContent ?? '' })));
const only = (process.env['PROBE_ONLY'] ?? '').split(',').filter(Boolean);
for (const q of qs6) {
  const skill = q.t.split(' — ')[0]!.trim();
  if (only.length > 0 && !only.some((x) => q.t.includes(x))) continue;
  await page.selectOption('#stage-qselect', q.v);
  await page.waitForTimeout(500);
  await page.waitForSelector('#stage-run:not(.hidden)', { timeout: 10 * 60 * 1000 });
  const asked = (await page.textContent('#stage-qfull'))?.trim() ?? '';
  await page.click('#stage-run');
  // the new run first: its question in the state (the previous run's state is still there until the new one is registered)
  for (let i = 0; i < 120; i++) { const s0 = await h['compareState']!() as { question?: string } | undefined; if (s0?.question !== undefined && asked !== '' && s0.question.trim() === asked) break; await page.waitForTimeout(1000); }
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60 * 1000) {
    const st = await h['compareState']!() as { lanes: Record<string, { status: string }> } | undefined;
    if (st && Object.values(st.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status))) break;
    await page.waitForTimeout(5000);
  }
  const st = await h['compareState']!() as { question: string; lanes: Record<string, { status: string; ms: number; text: string; tools: { name: string; detail: string; plant: boolean }[]; problems?: { tool: string; why: string }[]; error?: string }> };
  const md = [`# ${skill}`, '', `Question: ${st.question}`, ''];
  for (const [k, l] of Object.entries(st.lanes)) {
    md.push(`## ${k} — ${l.status}, ${(l.ms / 1000).toFixed(0)} s, ${l.tools.length} tool calls (plant ${l.tools.filter((t) => t.plant).length})${l.error ? ` ERROR ${l.error}` : ''}`, '');
    md.push('Problems: ' + JSON.stringify(l.problems ?? []), '', 'Tools: ' + l.tools.map((t) => `${t.name}(${t.detail.slice(0, 60)})`).join(' · '), '', l.text, '');
  }
  wf(join(out, `${skill}.md`), md.join('\n'));
  console.log('DONE', skill, Object.entries(st.lanes).map(([k, l]) => `${k}:${l.status}:${l.tools.length}`).join(' '));
}
await browser.close();
process.exit(0);
