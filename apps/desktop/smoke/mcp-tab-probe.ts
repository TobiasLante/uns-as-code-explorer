// MCP tab probe (0.2.19, opt-b3, 18.11.2026): the REAL page and handlers with the app's MCP host (as main.ts wires it), the model next and the
// demo broker; opens the tab "MCP / Claude", calls a tool from the page and one from an outside MCP client, screenshots both.
//   PROBE_KEY=<access key> PROBE_OUT=/tmp/dir node --import tsx smoke/mcp-tab-probe.ts      (needs `node build.mjs` first)
import { chromium } from 'playwright-core';
import { existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const out = process.env['PROBE_OUT'] ?? tmpdir();
const prof = mkdtempSync(join(tmpdir(), 'ux-mcp-tab-'));
const PORT = 38796;
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), crypt: { available: async () => false, encrypt: async () => Buffer.alloc(0), decrypt: async () => '' },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: PORT } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => h[name]!(...args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
await page.waitForTimeout(1500);
if (await page.locator('#whatsnew[open]').count()) await page.click('#wn-close');
await page.waitForTimeout(8000);   // the default model (next) loads by itself
console.log('MODEL', await page.textContent('#model-msg'));
await page.fill('[name=accessKey]', process.env['PROBE_KEY'] ?? '');
await page.click('#connect button[type=submit]');
await page.waitForTimeout(15000);
await page.click('#tab-mcp');
await page.waitForTimeout(1500);
console.log('STATE', (await page.textContent('#mcp-state'))?.replace(/\s+/g, ' ').trim());
console.log('ADD', await page.textContent('#mcp-add'));
await page.selectOption('#mcp-tool', 'resolve_name');
await page.waitForTimeout(300);
await page.fill('#mcp-args input[data-arg=name]', 'sgm-04');
await page.click('#mcp-run');
await page.waitForTimeout(1500);
console.log('TRY', (await page.textContent('#mcp-out'))?.slice(0, 300).replace(/\s+/g, ' '));
await page.screenshot({ path: join(out, 'mcp-tab-try.png'), fullPage: true });
const c = new Client({ name: 'claude-code', version: '0' });
await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`)));
const r = await c.callTool({ name: 'model_sources', arguments: { profile: 'TestSpecification' } });
console.log('CLIENT', (r.content as { text: string }[])[0]!.text.slice(0, 200).replace(/\s+/g, ' '));
await c.close();
await page.click('[data-tab=gaps]'); await page.waitForTimeout(500); await page.click('#tab-mcp'); await page.waitForTimeout(4000);
console.log('CALLS', (await page.textContent('#mcp-calls'))?.replace(/\s+/g, ' ').trim());
await page.screenshot({ path: join(out, 'mcp-tab-calls.png'), fullPage: true });
// 0.2.20: the header switch off → a client gets the switched-off answer; on again → the model's answer, same client
await page.uncheck('#claude-context'); await page.waitForTimeout(800);
const c2 = new Client({ name: 'claude-code', version: '0' });
await c2.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`)));
console.log('OFF', (( await c2.callTool({ name: 'resolve_name', arguments: { name: 'sgm-04' } })).content as { text: string }[])[0]!.text.replace(/\s+/g, ' ').slice(0, 220));
await page.screenshot({ path: join(out, 'mcp-tab-off.png'), fullPage: false });
await page.check('#claude-context'); await page.waitForTimeout(800);
console.log('ON', (( await c2.callTool({ name: 'resolve_name', arguments: { name: 'sgm-04' } })).content as { text: string }[])[0]!.text.replace(/\s+/g, ' ').slice(0, 160));
await c2.close();
console.log('QUESTIONS', (await page.textContent('#compare-questions'))?.replace(/\s+/g, ' ').slice(0, 400));
await page.locator('#ask-claude').scrollIntoViewIfNeeded(); await page.screenshot({ path: join(out, 'mcp-tab-ask.png') }); await page.locator('#compare-questions').scrollIntoViewIfNeeded();
await page.screenshot({ path: join(out, 'mcp-tab-compare.png'), fullPage: true });
await browser.close();
process.exit(0);
