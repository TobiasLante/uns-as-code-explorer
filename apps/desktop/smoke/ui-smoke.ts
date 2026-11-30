// UI smoke run: the built page (dist/index.html) in headless Chromium, with window.explorer wired to the REAL main-process
// handlers (session, connectors, views) instead of Electron IPC. Connects through the form, expands, takes a screenshot.
//   SMOKE_URL=nats://127.0.0.1:4222 SMOKE_OUT=/tmp/shot.png [SMOKE_EXPAND=a,a.b] [SMOKE_WAIT=4000] node --import tsx smoke/ui-smoke.ts
//   [SMOKE_SELECT=<topic>] [SMOKE_SEM=profiles:<id>|mapping[:<source>]] [SMOKE_MODEL=<model git folder or URL> [SMOKE_TAG=unsac/x.y.z | SMOKE_MODEL_ENTER=1]] [SMOKE_PROFILE=<dir>: settings + model cache]
import { chromium } from 'playwright-core';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;   // Electron has one; Node 20 does not (wss:// demo broker)

// SMOKE_PROFILE: a folder standing in for the app's profile (settings file, model cache); no keychain, so no secret is kept
const profile = process.env['SMOKE_PROFILE'];
const handlers = createHandlers(profile ? {
  settingsFile: join(profile, 'settings.json'), cacheDir: join(profile, 'models'),
  crypt: { available: async () => false, encrypt: async () => Buffer.alloc(0), decrypt: async () => '' },
  // SMOKE_DEFAULTS: an explorer-defaults.json as a prepared download carries it
  ...(process.env['SMOKE_DEFAULTS'] ? { defaultsFile: process.env['SMOKE_DEFAULTS'] } : {}),
} : {}) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
// a Chromium already on the host (SMOKE_CHROME, else the newest headless shell in the Playwright cache) — the smoke run downloads nothing
function chrome(): string | undefined {
  if (process.env['SMOKE_CHROME']) return process.env['SMOKE_CHROME'];
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  const shells = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort();
  const last = shells.at(-1);
  if (!last) return undefined;
  for (const sub of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) if (existsSync(join(cache, last, sub))) return join(cache, last, sub);
  return undefined;
}
const exe = chrome();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
// SMOKE_VIEWPORT=<w>x<h> (default 1440x900; 1280x800 = Samsung tablet landscape, owner 11.11.2026)
const [vw, vh] = (process.env['SMOKE_VIEWPORT'] ?? '1440x900').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vw!, height: vh! } });
await page.exposeBinding('__explorer', (_src, name: string, args: unknown[]) => handlers[name]!(...args));
// a plain string: a function would carry the helpers tsx adds (__name) into the page
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
// 0.2.0 N1: the "what's new" window of a fresh profile — pictured when SMOKE_NEWS_OUT is set, then closed so the run can click
await page.waitForTimeout(800);
if (await page.locator('#whatsnew[open]').count()) {
  if (process.env['SMOKE_NEWS_OUT']) await page.screenshot({ path: process.env['SMOKE_NEWS_OUT'] });
  if (process.env['SMOKE_NEWS_HIDE']) await page.check('#wn-hide');
  await page.click('#wn-close');
}
// 0.2.0 C1: SMOKE_CONN_TEST=1 — save the form as a named connection, pick it back, print the list
if (process.env['SMOKE_CONN_TEST']) {
  await page.fill('#connect [name=url]', 'nats://saved-one:4222'); await page.fill('#conn-name', 'Test hub'); await page.click('#conn-save'); await page.waitForTimeout(400);
  await page.fill('#connect [name=url]', 'mqtt://other:1883'); await page.selectOption('#conn-pick', 'Test hub'); await page.waitForTimeout(200);
  console.log('CONN', JSON.stringify({ options: await page.locator('#conn-pick option').allTextContents(), url: await page.inputValue('#connect [name=url]'), note: await page.textContent('#conn-note') }));
}
if (process.env['SMOKE_MODEL']) {
  await page.fill('[name=dir]', process.env['SMOKE_MODEL']);
  if (process.env['SMOKE_MODEL_ENTER']) await page.press('[name=dir]', 'Enter'); // the folder, then Enter: no "Read tags" click
  else {
    await page.click('#open-model');
    await wait(3000);
    if (process.env['SMOKE_TAG']) await page.selectOption('#tag', process.env['SMOKE_TAG']);
    await page.click('#model button[type=submit]');
  }
  await wait(4000);
  console.log('MODEL', await page.textContent('#model-msg'));
}
// SMOKE_KEEP=1: the form as the app filled it from the saved settings (no URL typed); its values are printed
if (process.env['SMOKE_KEEP']) {
  await wait(Number(process.env['SMOKE_WAIT'] ?? 4000));
  console.log('PREFILL', JSON.stringify({ url: await page.inputValue('[name=url]'), kind: await page.locator('#connect input[name=kind]:checked').getAttribute('value'),
    caFile: await page.inputValue('[name=caFile]'), model: await page.inputValue('[name=dir]'), tag: await page.inputValue('#tag'), site: await page.inputValue('#site'), msg: await page.textContent('#model-msg') }));
} else {
  await page.fill('[name=url]', process.env['SMOKE_URL'] ?? '');
  // 0.2.8: SMOKE_KEY=<access key> for the demo broker (wss://nats-demo.uns-as-code.com)
  await page.fill('[name=accessKey]', process.env['SMOKE_KEY'] ?? '');
}
await page.click('#connect button[type=submit]');
await wait(Number(process.env['SMOKE_WAIT'] ?? 4000));
const tab = process.env['SMOKE_TAB'] ?? 'topics';
if (tab !== 'topics') { await page.click(`#tabs button[data-tab="${tab}"]`); await wait(1500); }
const body = tab === 'semantic' ? '#sem-rows' : '#rows';
for (const key of (process.env['SMOKE_EXPAND'] ?? '').split(',').filter(Boolean)) {
  await page.locator(`${body} tr[data-key="${key}"] td.name`).click();
  await wait(1300);
}
// SMOKE_SELECT=<topic>: open its detail panel (after SMOKE_EXPAND made it visible)
if (process.env['SMOKE_SELECT']) {
  await page.locator(`#rows tr[data-topic="${process.env['SMOKE_SELECT']}"] td.name`).click();
  await wait(2500);
  console.log('DETAIL', (await page.textContent('#detail .panel-head'))?.trim(), '| facts', await page.locator('#detail .kv > div').count() / 2, '| chart', await page.locator('#detail svg.chart').count());
}
// SMOKE_SEM=profiles:<profileId> | mapping[:<sourceId>]: a Semantic sub-view
if (process.env['SMOKE_SEM']) {
  const [mode, pick] = process.env['SMOKE_SEM'].split(':');
  await page.click(`#sem-mode button[data-mode="${mode}"]`);
  await wait(1500);
  if (pick) { await page.locator(mode === 'profiles' ? `#prof-list li[data-p="${pick}"]` : `#map-list li[data-s="${pick}"]`).click(); await wait(2000); }
  console.log('SEM', mode, '| ring', await page.locator('svg.graph g.nb').count(), '| tables', await page.locator('table.plain').count());
}
// SMOKE_MX=profiles[:<profileId>] | entities:<instanceId> | mapping[:it|ot|<sourceId>]; SMOKE_HOVER=<profileId>: hover that card
if (process.env['SMOKE_MX']) {
  const [mode, pick] = process.env['SMOKE_MX'].split(':');
  // 0.3.0: Mapping sits under Resource (#mx-res); Map / Resource / Process / Use Cases in #mx-mode
  if (mode === 'mapping') { await page.click('#mx-mode button[data-mode="entities"]'); await page.click('#mx-res button[data-mode="mapping"]'); } else await page.click(`#mx-mode button[data-mode="${mode}"]`);
  await wait(2000);
  if (mode === 'profiles' && pick) { await page.locator(`#mx-canvas [data-p="${pick}"]`).first().click(); await wait(1500); }
  // SMOKE_PROP=<property>: open its definition from the git in the profile panel
  if (process.env['SMOKE_PROP']) {
    await page.locator(`#mx-panel li.prop[data-prop="${process.env['SMOKE_PROP']}"]`).click(); await wait(2500);
    console.log('PROP', (await page.textContent('#mx-panel .prop-def .lvl'))?.trim(), '| link', await page.locator('#mx-panel .prop-def a.gh').getAttribute('href').catch(() => 'none'), '| rules', (await page.textContent('#mx-panel .prop-def summary').catch(() => ''))?.slice(0, 60));
  }
  // entities:<id>,<id>,…: click down the plant tree, one instance after the other
  if (mode === 'entities' && pick) for (const id of pick.split(',')) { await page.locator(`#mx-plant-rows tr[data-key="i:${id}"] td.name`).click(); await wait(1500); }
  if (process.env['SMOKE_MXTOPIC']) { await page.locator('#mx-entity tr.clk td.mono').nth(Number(process.env['SMOKE_MXTOPIC']) * 2).click(); await wait(1800); console.log('MESSAGE', (await page.textContent('#mx-entity pre.payload'))?.slice(0, 80).replace(/\s+/g, ' '), '| related', await page.locator('#mx-entity .rel-card').count()); }
  // SMOKE_SRC=<sourceId>: open Business, click that source and its newest record
  if (process.env['SMOKE_SRC']) {
    await page.locator('#mx-plant-rows tr[data-key="it"] td.name').click(); await wait(1500);
    await page.locator(`#mx-plant-rows tr[data-key="s:${process.env['SMOKE_SRC']}"] td.name`).click(); await wait(2000);
    console.log('SRC', (await page.textContent('#mx-entity .mx-ent-head'))?.replace(/\s+/g, ' ').trim(), '| columns', await page.locator('#mx-entity table.plain').first().locator('tr').count() - 1, '| records', await page.locator('#mx-entity tr[data-sr]').count());
    if (await page.locator('#mx-entity tr[data-sr]').count() > 0) { await page.locator('#mx-entity tr[data-sr]').first().click(); await wait(1500); console.log('SRCJSON', (await page.textContent('#mx-entity pre.payload'))?.slice(0, 80).replace(/\s+/g, ' ')); }
  }
  // SMOKE_JOIN=1: the joined records of the instance — count the groups, click the first record, print its JSON head
  if (process.env['SMOKE_JOIN']) {
    console.log('JOINS', await page.locator('#mx-entity .jgroup').count(), 'groups |', (await page.locator('#mx-entity .jgroup h3').allTextContents()).join(' ; '), '| live tiles', await page.locator('#mx-entity .rel-live').count(), '| contract only', await page.locator('#mx-entity .rel-only').count());
    if (await page.locator('#mx-entity tr[data-j]').count() > 0) { await page.locator('#mx-entity tr[data-j]').first().click(); await wait(1500); console.log('JOINED', (await page.textContent('#mx-entity .jhow'))?.trim(), '| mark', await page.textContent('#mx-entity pre.payload mark')); }
  }
  if (mode === 'mapping' && pick) { await page.selectOption('#am-pick', pick); await wait(1500); }
  // SMOKE_OPEN=<profileId>: open a profile through a link (as from Entities), then measure how far its card is from the centre
  if (process.env['SMOKE_OPEN']) {
    await page.evaluate(`(() => { const a = document.createElement('a'); a.setAttribute('data-p', ${JSON.stringify(process.env['SMOKE_OPEN'])}); a.href = '#'; document.getElementById('mx-panel').appendChild(a); a.click(); })()`);
    await wait(1500);
    console.log('CENTRE', JSON.stringify(await page.evaluate(`(() => { const b = document.getElementById('mx-canvas').getBoundingClientRect(); const c = [...document.querySelectorAll('#mx-canvas .mx-card')].find((x) => x.getAttribute('data-p') === ${JSON.stringify(process.env['SMOKE_OPEN'])}).getBoundingClientRect(); return { dx: Math.round(c.left + c.width / 2 - b.left - b.width / 2), dy: Math.round(c.top + c.height / 2 - b.top - b.height / 2), scrollLeft: document.getElementById('mx-canvas').scrollLeft }; })()`)));
  }
  // SMOKE_EDGE=1: the mouse to the right edge, then to the bottom edge of the map; how far the map moved
  if (process.env['SMOKE_EDGE']) {
    const b = (await page.locator('#mx-canvas').boundingBox())!;
    const at = async () => page.evaluate(`[document.getElementById('mx-canvas').scrollLeft, document.getElementById('mx-canvas').scrollTop]`);
    const s0 = await at();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.move(b.x + b.width - 8, b.y + b.height / 2); await wait(1000);
    const s1 = await at();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height - 8); await wait(1000);
    const s2 = await at();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await wait(300);
    const s3 = await at(); await wait(500);
    console.log('EDGE', JSON.stringify({ start: s0, right: s1, bottom: s2, centre: s3, stillAfter: await at() }));
  }
  // SMOKE_CLICKS=<selector>;<selector>…: click these in turn (0.2.12: legend, large map, the empty map); '@x,y' clicks a point of the page
  for (const c of (process.env['SMOKE_CLICKS'] ?? '').split(';').filter(Boolean)) {
    if (c.startsWith('@')) { const [x, y] = c.slice(1).split(',').map(Number); await page.mouse.click(x!, y!); } else await page.locator(c).first().click();
    await wait(1200);
  }
  if (process.env['SMOKE_CLICKS']) console.log('STATE', JSON.stringify(await page.evaluate(`({ body: document.body.className, picked: document.querySelectorAll('#mx-canvas .mx-card.picked').length, lit: document.querySelectorAll('#mx-canvas .mx-link.hl').length, canvasH: Math.round(document.getElementById('mx-canvas').getBoundingClientRect().height), canvasTop: Math.round(document.getElementById('mx-canvas').getBoundingClientRect().top), linksBeforeCards: [...document.querySelector('svg.mx-map').children].findIndex((c) => c.classList.contains('mx-links')) < [...document.querySelector('svg.mx-map').children].findIndex((c) => c.classList.contains('mx-cards')) })`)));
  if (process.env['SMOKE_HOVER']) { await page.locator(`#mx-canvas .mx-card[data-p="${process.env['SMOKE_HOVER']}"]`).hover(); await wait(600); }
  console.log('MX', mode, '| cards', await page.locator('#mx-canvas .mx-card').count(), '| links', await page.locator('#mx-canvas .mx-link').count(), '| lit', await page.locator('#mx-canvas .mx-link.hl').count(),
    '| tree', await page.locator('#mx-plant-rows tr').count(), '| attr rows', await page.locator('#mx-entity table.plain tr').count(), '| map lines', await page.locator('#am-out .am-line').count(), '|', (await page.textContent('#mx-counts'))?.replace(/\s+/g, ' '));
}
if (process.env['SMOKE_FOLLOW']) {
  // "<mode>:<filter>:<n>" — e.g. "orders:CO-2026-10-13:0" or "decisions::0"
  const [mode, filter, n] = process.env['SMOKE_FOLLOW'].split(':');
  if (mode === 'decisions') { await page.click('#follow-mode button[data-mode="decisions"]'); await wait(1200); }
  if (filter) { await page.fill('#article', filter); await wait(1200); }
  await page.locator('#pick li').nth(Number(n ?? 0)).click();
  await wait(5000);
  console.log('FOLLOW', await page.locator('#follow-out .step').count(), 'cards', await page.locator('#pick li').count(), 'listed');
}
console.log('SMOKE', await page.textContent('#connect-msg'), '|', await page.textContent('#status'), '| rows', await page.locator(`${body} tr`).count(), '| gaps', await page.locator('.gap').count());
if (process.env['SMOKE_SCROLL']) { await page.locator(process.env['SMOKE_SCROLL']).first().scrollIntoViewIfNeeded(); await wait(500); }
if (process.env['SMOKE_LAYOUT']) console.log('LAYOUT', JSON.stringify(await page.evaluate(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }; return { scroll: document.scrollingElement.scrollTop, body: r('body'), bar: r('.bar'), status: r('#status'), main: r('main'), docH: document.documentElement.scrollHeight, winH: innerHeight }; })()`)));
await page.screenshot({ path: process.env['SMOKE_OUT'] ?? 'shot.png' });
await browser.close();
await handlers['disconnect']!();
