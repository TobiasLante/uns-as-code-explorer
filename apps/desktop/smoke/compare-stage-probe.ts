// Compare stage probe (0.2.21, opt-b3, 18.11.2026): the REAL page and handlers with the app's MCP host and TWO REAL Claude Code sessions
// (as main.ts wires them), the model next and the demo broker. Opens MCP / Claude → Compare, picks the first question, runs both,
// screenshots while they run and at the end, prints each lane's status, time, tool calls and the first lines of the answer.
//   PROBE_KEY=<access key> PROBE_OUT=/tmp/dir [PROBE_Q=<index>] node --import tsx smoke/compare-stage-probe.ts      (needs `node build.mjs` first)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
import { findClaude } from '../src/main/compare-run.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const out = process.env['PROBE_OUT'] ?? tmpdir();
const prof = mkdtempSync(join(tmpdir(), 'ux-stage-probe-'));
const PORT = 38797;
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), crypt: { available: async () => false, encrypt: async () => Buffer.alloc(0), decrypt: async () => '' },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: PORT },
  claude: { find: () => findClaude(), spawn, workDir: join(prof, 'compare') } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => h[name]!(...args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
await page.waitForTimeout(1500);
if (await page.locator('#whatsnew[open]').count()) await page.click('#wn-close');
await page.waitForTimeout(8000);
console.log('MODEL', await page.textContent('#model-msg'));
await page.fill('[name=accessKey]', process.env['PROBE_KEY'] ?? '');
await page.click('#connect button[type=submit]');
await page.waitForTimeout(45000);   // the scan
console.log('STATUS', await page.textContent('#status'));
console.log('EDITION', (await page.textContent('#edition'))?.trim() || '(none)');
// no broker host in the pictures (the page's CSP refuses a style tag — hidden through the DOM)
await page.evaluate(() => { document.getElementById('status')!.style.visibility = 'hidden'; const c = document.getElementById('cc-state'); if (c) c.style.display = 'none'; });
await page.click('#tab-mcp');
await page.waitForTimeout(800);
console.log('CLAUDE CODE', await page.textContent('#cc-state'));
await page.click('#mcp-subtabs button[data-sub=compare]');   // open by default since 0.2.21; clicked all the same
await page.waitForTimeout(65000);   // the questions are asked again once a minute
console.log('QUESTIONS', await page.locator('#stage-qselect option').count());
await page.click('#stage-modes button[data-mode=live]');
await page.selectOption('#stage-qselect', String(process.env['PROBE_Q'] ?? 0));   // 0.2.21: the questions in a drop-down
await page.screenshot({ path: join(out, 'stage-0-ready.png') });
await page.click('#stage-run');
await page.waitForTimeout(25000);
console.log('MSG', await page.textContent('#stage-msg'));
await page.screenshot({ path: join(out, 'stage-1-running.png') });
const t0 = Date.now();
while (Date.now() - t0 < 8 * 60 * 1000) {
  const st = await h['compareState']!() as { lanes: Record<string, { status: string }> } | undefined;
  if (st && Object.values(st.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status))) break;
  await page.waitForTimeout(3000);
}
await page.waitForTimeout(1000);
await page.screenshot({ path: join(out, 'stage-2-done.png') });
const st = await h['compareState']!() as { question: string; lanes: Record<string, { status: string; ms: number; tools: { name: string; plant: boolean }[]; text: string; error?: string; model?: string }> };
console.log('QUESTION', st.question);
for (const [k, l] of Object.entries(st.lanes)) console.log(`LANE ${k}: ${l.status} ${(l.ms / 1000).toFixed(0)} s, model ${l.model}, tools ${l.tools.length} (plant ${l.tools.filter((t) => t.plant).length}): ${l.tools.map((t) => t.name).join(' ')}${l.error ? ` ERROR ${l.error}` : ''}\n  ${l.text.slice(0, 600).replace(/\n/g, '\n  ')}`);
await page.evaluate(() => document.getElementById('compare-stage')!.scrollIntoView());
await page.screenshot({ path: join(out, 'stage-3-full.png'), fullPage: true });
await browser.close();
process.exit(0);
