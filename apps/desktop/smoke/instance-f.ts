// 0.3.0 the instance view in the REAL page (board F-entity, instance sgm-004): everything the Entities view showed stays — path, name,
// class, element_id, the names in the systems, the live properties (role, unit, T/E, value, time, topic; a click shows the last JSON),
// data sources, joined records, related objects — and three cards from the model files follow: machine limits, recipes that can bind,
// work records that touch it. Units read as °C/%/min, the topic column shows the end of the topic. Start copied from smoke/layers-d.ts.
//   node build.mjs && BROKER=wss://… ACCESS_KEY=… PROBE_OUT=<dir> node --import tsx smoke/instance-f.ts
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
const prof = mkdtempSync(join(tmpdir(), 'ux-instance-f-'));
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

const PATH = ['factory', 'werk1', 'sgm', 'sgm-line-a', 'sgm-004'];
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
  await page.waitForTimeout(1500);
  await page.click('#mx-mode button[data-mode="entities"]');
  await page.waitForTimeout(2000);
  // a person opens the plant tree down to sgm-004: a row is clicked only while the next one is not shown yet
  for (let i = 0; i < PATH.length; i++) {
    const next = PATH[i + 1];
    if (next !== undefined && await page.locator(`#mx-plant-rows tr[data-key="i:${next}"]`).count() > 0) continue;
    await page.waitForSelector(`#mx-plant-rows tr[data-key="i:${PATH[i]}"] td.name`, { timeout: 15000 });
    await page.locator(`#mx-plant-rows tr[data-key="i:${PATH[i]}"] td.name`).click();
    if (next !== undefined) await page.waitForSelector(`#mx-plant-rows tr[data-key="i:${next}"]`, { timeout: 15000 }).catch(() => undefined);
  }
  // the instance view is drawn when the path ends in sgm-004 and its own cards are there
  await page.waitForFunction(() => /sgm-004$/.test(document.querySelector('#mx-entity .crumbs')?.textContent?.trim() ?? '') && document.querySelector('#ic-limits') !== null, undefined, { timeout: 20000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
  const old = await page.evaluate(() => {
    const ent = document.querySelector('#mx-entity')!;
    const h2 = [...ent.querySelectorAll('h2')].map((h) => h.textContent ?? '');
    const prows = [...ent.querySelectorAll('.mx-ent-grid table.plain tr')].slice(1);
    return {
      crumbs: ent.querySelector('.crumbs')?.textContent ?? '', name: ent.querySelector('.mx-ent-head h2')?.textContent ?? '',
      classLink: ent.querySelector('.mx-ent-head a[data-p]')?.getAttribute('data-p') ?? '', elementId: ent.querySelector('.jident b.mono')?.textContent ?? '',
      names: ent.querySelectorAll('.jident .chip').length, props: prows.length, h2,
      units: prows.map((r) => r.children[2]?.textContent ?? ''), topics: [...ent.querySelectorAll('.mx-ent-grid td.small a[data-t]')].map((a) => ({ text: a.textContent ?? '', title: a.getAttribute('title') ?? '' })),
      sources: ent.querySelectorAll('.mx-ent-grid .mx-list li.mono').length, rel: ent.querySelectorAll('.rel-card').length,
    };
  });
  check(/factory.*werk1.*sgm-line-a.*sgm-004/.test(old.crumbs), `O1 ${width}px: the path`, old.crumbs);
  check(old.name.length > 0 && old.classLink === 'SMProfile-InjectionMoldingMachine', `O2 ${width}px: name "${old.name}" and class`, old);
  check(/sgm-004/.test(old.elementId) && old.names >= 2, `O3 ${width}px: element_id ${old.elementId} and ${old.names} names in the systems`, old);
  check(old.props >= 10 && old.sources >= 1, `O4 ${width}px: ${old.props} properties, ${old.sources} data sources`, old);
  check(old.h2.some((h) => h.startsWith('Joined records')) && old.h2.some((h) => h.startsWith('Related objects')) && old.rel > 0, `O5 ${width}px: joined records and related objects (${old.rel} tiles)`, old.h2);
  check(old.units.includes('°C') && !old.units.some((u) => ['CEL', 'P1', 'MIN', 'C62'].includes(u)), `U1 ${width}px: readable units (${[...new Set(old.units)].filter(Boolean).join(' ')})`, old.units);
  check(old.topics.length > 0 && old.topics.every((t) => (t.text.startsWith('…') ? t.title.endsWith(t.text.slice(2)) : /^#\d+$/.test(t.text) && t.title.endsWith(t.text)) && t.title.length > t.text.length), `U2 ${width}px: ${old.topics.length} topics show their end, the whole topic in the title`, old.topics.slice(0, 2));
  const fresh = await page.evaluate(() => ({
    limits: document.querySelectorAll('#ic-limits tr').length - 1, limitsText: document.querySelector('#ic-limits')?.textContent ?? '',
    recipes: document.querySelectorAll('#ic-recipes > table tr').length - 1, parked: document.querySelectorAll('#ic-recipes tr.ic-parked').length,
    records: [...document.querySelectorAll('#ic-records li b')].map((b) => b.textContent ?? ''),
  }));
  check(fresh.limits > 0 && /settings .* owner Maintenance/.test(fresh.limitsText), `N1 ${width}px: machine limits, ${fresh.limits} rows`, fresh.limitsText.slice(0, 200));
  check(fresh.recipes > 0 && fresh.parked > 0, `N2 ${width}px: recipes that can bind (${fresh.recipes} shown, ${fresh.parked} parked)`, fresh);
  check(fresh.records.includes('breakdown'), `N3 ${width}px: work records ${fresh.records.join(', ')}`, fresh.records);
  await page.screenshot({ path: join(out, `instance-f-${width}-top.png`) });
  await page.locator('#ic-limits').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(out, `instance-f-${width}-cards.png`) });
  await page.locator('#ic-records').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(out, `instance-f-${width}-records.png`) });
  // a click on a property row shows its last JSON in Message
  await page.locator('#mx-entity .mx-ent-grid tr.clk').first().click();
  await page.waitForFunction(() => (document.querySelector('#mx-entity pre.payload')?.textContent ?? '').length > 2, undefined, { timeout: 10000 }).catch(() => undefined);
  const msg = await page.evaluate(() => document.querySelector('#mx-entity pre.payload')?.textContent ?? '');
  check(msg.length > 2, `O6 ${width}px: a property row shows its last message (${msg.length} characters)`, msg.slice(0, 80));
  const cards = await page.evaluate(() => document.querySelectorAll('#ic-limits, #ic-recipes, #ic-records').length);
  check(cards === 3, `N4 ${width}px: the three cards stay after the click`, cards);
  await page.screenshot({ path: join(out, `instance-f-${width}-message.png`) });
  const over = await page.evaluate(() => (document.documentElement.scrollWidth > document.documentElement.clientWidth ? document.documentElement.scrollWidth : 0));
  check(over === 0, `W1 ${width}px: nothing runs past the window`, over);
  check(errors.length === 0, `W2 ${width}px: no page error`, errors);
  await page.close();
}
await browser.close();
console.log(failures === 0 ? 'GREEN instance F' : `RED instance F: ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
