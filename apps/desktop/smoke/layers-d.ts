// Smoke test for the layered Model Explorer (view D) in the real page: it checks that every class is drawn once in three layers,
// that a click lights the class and its links, that the panel states the links in words, that a click on a link opens that class,
// and that a click on empty canvas clears the focus.
// Setup: the broker must answer unsac.query.model; the saved settings hold the old default model source, so the page has to
// switch to the broker model on its own. The Model Explorer then shows the plant, and nothing on the page names the git, GitHub or "next".
//   BROKER=nats://… [ACCESS_KEY=…] PROBE_OUT=<dir> node --import tsx smoke/layers-d.ts   (run `node build.mjs` first)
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
  // The start dialogs (what's new, demo notice, activation) open some time after the page loads, not all at once.
  // Close what is open, poll every 500 ms, give up after 16 passes, and never stop before pass 4 so late dialogs are caught too.
  for (let i = 0; i < 16; i++) {
    const open = await page.evaluate(() => { let n = 0; for (const sel of ['#whatsnew', '#demo-notice', '#activate']) { const d = document.querySelector(sel) as HTMLDialogElement | null; if (d?.open) { d.close(); n++; } } return n; });
    if (open === 0 && i >= 4) break;
    await page.waitForTimeout(500);
  }
  await page.click('#tabs button[data-tab=model]');
  await page.waitForTimeout(DRAW_MS);
  await page.screenshot({ path: join(out, `layers-d-${width}-start.png`) });
  const bands = await page.evaluate(() => [...document.querySelectorAll('#mx-canvas .lx-band')].map((b) => ({ layer: b.getAttribute('data-layer'), chips: b.querySelectorAll('.lx-chip').length })));
  const total = bands.reduce((n, b) => n + b.chips, 0);
  check(bands.map((b) => b.layer).join(',') === 'uc,pc,rc', `D1 ${width}px: three bands, Use Cases · Process · Resource`, bands);
  const profiles = await page.evaluate(() => Number(document.querySelector('#mx-counts .cnt b')?.textContent?.replace(/,/g, '') ?? -1));
  check(total > 0 && total === profiles, `D2 ${width}px: every class once (${total} chips, ${profiles} profiles in the head)`, { total, profiles });
  // a person clicks Job Order
  await page.click('#mx-canvas .lx-chip[data-p="SMProfile-JobOrder"]');
  // 800 ms: the redraw after a click has to finish before the focus is read
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `layers-d-${width}-joborder.png`) });
  const focus = await page.evaluate(() => ({ picked: [...document.querySelectorAll('#mx-canvas .lx-chip.picked')].map((c) => c.getAttribute('data-p')),
    near: document.querySelectorAll('#mx-canvas .lx-chip.near').length, nearLayers: [...new Set([...document.querySelectorAll('#mx-canvas .lx-chip.near')].map((c) => c.closest('.lx-band')?.getAttribute('data-layer')))],
    words: document.querySelector('#mx-panel .lx-words')?.textContent ?? '', title: document.querySelector('#mx-panel h2')?.textContent ?? '' }));
  check(focus.picked.join() === 'SMProfile-JobOrder', `D3 ${width}px: Job Order is the picked class`, focus.picked);
  check(focus.near >= 3 && focus.nearLayers.length >= 2, `D4 ${width}px: its connections light up in more than one layer (${focus.near} in ${focus.nearLayers.join('/')})`, focus);
  check(/Points to/.test(focus.words) && /Pointed to by/.test(focus.words) && /Job Order/.test(focus.title), `D5 ${width}px: the panel tells the links in words beside Job Order`, focus);
  // a link in the panel opens that class
  const target = await page.evaluate(() => document.querySelector('#mx-panel .lx-words a[data-p]')?.getAttribute('data-p') ?? '');
  await page.click('#mx-panel .lx-words a[data-p]');
  // 800 ms: the redraw after a click has to finish before the picked class is read
  await page.waitForTimeout(800);
  const now = await page.evaluate(() => [...document.querySelectorAll('#mx-canvas .lx-chip.picked')].map((c) => c.getAttribute('data-p')).join());
  check(target !== '' && now === target, `D6 ${width}px: a link in words opens that class (${target})`, now);
  // a click on the empty canvas clears the focus
  await page.evaluate(() => (document.querySelector('#mx-canvas') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.waitForTimeout(500);
  const cleared = await page.evaluate(() => document.querySelectorAll('#mx-canvas .lx-chip.picked, #mx-canvas .lx-chip.near, #mx-canvas .lx-chip.far').length);
  check(cleared === 0, `D7 ${width}px: a click on the empty canvas clears the focus`, cleared);
  // the toggle: the same classes as the norm sorts them, a picked class stays picked
  await page.click('#mx-canvas .lx-chip[data-p="SMProfile-WorkRecord"]');
  await page.click('#lx-view button[data-lx="norm"]');
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(out, `layers-d-${width}-isa95.png`) });
  const norm = await page.evaluate(() => ({ bands: [...document.querySelectorAll('#mx-canvas .lx-band')].map((b) => b.getAttribute('data-layer')),
    chips: document.querySelectorAll('#mx-canvas .lx-chip').length, picked: document.querySelector('#mx-canvas .lx-chip.picked')?.closest('.lx-band')?.getAttribute('data-layer') }));
  check(norm.bands.join() === 'p2,p4,isa88,ext' && norm.chips === profiles, `D10 ${width}px: ISA-95 view — Part 2, Part 4, ISA-88, extensions, every class once (${norm.chips})`, norm);
  check(norm.picked === 'p4', `D11 ${width}px: Work Record stays picked and sits in ISA-95 Part 4`, norm.picked);
  await page.click('#lx-view button[data-lx="layers"]');
  await page.waitForTimeout(400);
  const back = await page.evaluate(() => document.querySelector('#mx-canvas .lx-chip.picked')?.closest('.lx-band')?.getAttribute('data-layer'));
  check(back === 'uc', `D12 ${width}px: back in Layers, Work Record sits in Use Cases`, back);
  // the class view: Job Order's properties with type and ISA-95 path, then its file from the git
  await page.click('#mx-canvas .lx-chip[data-p="SMProfile-JobOrder"]');
  // 800 ms: the redraw after a click has to finish before the focus is read
  await page.waitForTimeout(800);
  const cls = await page.evaluate(() => ({ b2mml: [...document.querySelectorAll('#mx-panel .b2mml')].map((e) => e.textContent ?? ''), types: document.querySelectorAll('#mx-panel .prop-sub').length }));
  check(cls.b2mml.some((t) => /JobOrder\.ID/.test(t)) && cls.types >= 5, `D13 ${width}px: Job Order's properties carry type and ISA-95 path (${cls.b2mml.length} paths)`, cls);
  await page.click('#mx-panel [data-ctab="file"]');
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `layers-d-${width}-file.png`) });
  const file = await page.evaluate(() => document.querySelector('#mx-panel .cls-file')?.textContent ?? '');
  check(/"profileId": "SMProfile-JobOrder"/.test(file) && /propertyMap/.test(file), `D14 ${width}px: the tab shows the class's file (${file.length} characters)`, file.slice(0, 120));
  await page.click('#mx-panel [data-ctab="class"]');
  await page.waitForTimeout(500);
  // views C/E: a question walked through the layers — its path in orange, the story beside it, the step bar
  await page.evaluate(() => (document.querySelector('#mx-canvas') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.selectOption('#q-pick', '8d-order');
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `layers-d-${width}-question.png`) });
  const qv = await page.evaluate(() => ({ path: [...document.querySelectorAll('#mx-canvas .lx-chip.path')].map((c) => c.getAttribute('data-p')), layers: [...new Set([...document.querySelectorAll('#mx-canvas .lx-chip.path')].map((c) => c.closest('.lx-band')?.getAttribute('data-layer')))],
    story: document.querySelector('#mx-panel .q-story')?.textContent ?? '', step: document.querySelector('#q-steps .q-step.on')?.textContent ?? '' }));
  check(qv.path.includes('SMProfile-ProductionOrder') && qv.path.includes('SMProfile-InspectionLot') && qv.layers.length >= 2, `D15 ${width}px: the 8D path lights ${qv.path.length} classes in ${qv.layers.join('/')}`, qv);
  check(/8D for a production order/.test(qv.story) && /anchor/.test(qv.story) && /1.*a question/.test(qv.step), `D16 ${width}px: the story tells the path; the step bar says "a question"`, { story: qv.story.slice(0, 100), step: qv.step });
  await page.click('#mx-panel .q-story a[data-p="SMProfile-MaterialLot"]');
  await page.waitForTimeout(700);
  const st3 = await page.evaluate(() => ({ step: document.querySelector('#q-steps .q-step.on')?.textContent ?? '', picked: document.querySelector('#mx-canvas .lx-chip.picked')?.getAttribute('data-p') }));
  check(st3.picked === 'SMProfile-MaterialLot' && /3/.test(st3.step), `D17 ${width}px: a class on the path opens; the step bar says "one class"`, st3);
  await page.selectOption('#q-pick', '');
  await page.waitForTimeout(500);
  const over = await page.evaluate(() => (document.documentElement.scrollWidth > document.documentElement.clientWidth ? document.documentElement.scrollWidth : 0));
  check(over === 0, `D8 ${width}px: nothing runs past the window`, over);
  check(errors.length === 0, `D9 ${width}px: no page error`, errors);
  await page.close();
}
await browser.close();
console.log(failures === 0 ? 'GREEN layers D' : `RED layers D: ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
