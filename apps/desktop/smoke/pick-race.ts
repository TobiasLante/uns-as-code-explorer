// The real page with the real handlers and a model from the fixtures, no broker: a second pick while the first one's answer is still on its
// way. The answer of the first pick must not replace the second one's. Needs `node build.mjs` first.
//   node --import tsx smoke/pick-race.ts
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHandlers } from '../src/main/handlers.ts';

const SLOW_MS = 2500, FIRST = 'first', SECOND = 'second';
const dir = mkdtempSync(join(tmpdir(), 'ux-pick-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const model = join(dir, 'model');
execFileSync('git', ['init', '-q', '-b', 'none', model]);
execFileSync('git', ['-C', model, 'fetch', '-q', join(import.meta.dirname, '..', '..', '..', 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
const handlers = createHandlers({ settingsFile: join(dir, 'settings.json'), cacheDir: join(dir, 'models') }) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
execFileSync('git', ['-C', model, 'checkout', '-q', 'fixture-core640-9bc9622']);
const used = await handlers['useModel']!(model, 'fixture-core640-9bc9622', 'werk1') as { ok: boolean };
if (!used.ok) throw new Error(`the model of the fixture did not open: ${JSON.stringify(used)}`);

// the late answer: the call whose argument is `slow` comes back after SLOW_MS
let slow = '';
const order = (id: string) => ({ sourceId: 'erp', id, status: 'Running', article: '', at: '' });
const instead: Record<string, (...a: unknown[]) => unknown> = {
  orders: () => [order(FIRST), order(SECOND)],
  follow: (_source, id) => [{ key: `erp/${String(id)}`, sourceId: 'erp', id: `step of ${String(id)}`, keyValue: `step of ${String(id)}`, depth: 0, links: [], receivedAt: Date.now(), topic: 'orders', eventType: '', data: {} }],
};
const call = async (name: string, args: unknown[]) => {
  const answer = instead[name] !== undefined ? instead[name](...args) : await handlers[name]!(...args);
  if (slow !== '' && args.includes(slow)) await new Promise((r) => setTimeout(r, SLOW_MS));
  return answer;
};
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.exposeBinding('__explorer', (_src, name: string, args: unknown[]) => call(name, args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
await page.waitForTimeout(800);
for (const close of ['#wn-close', '#act-later']) if (await page.locator(close).isVisible().catch(() => false)) await page.click(close);

let failed = 0;
const click = (selector: string) => page.$eval(selector, (e) => (e as HTMLElement).click());
/** picks `first` with a late answer, then `second`; the panel must show the second and never go back to the first */
async function secondStays(what: string, panel: string, first: { at: string; asks: string; shows: string }, second: { at: string; shows: string }): Promise<void> {
  slow = first.asks;
  await click(first.at); await page.waitForTimeout(150); await click(second.at);
  const seen: string[] = [];
  for (let waited = 0; waited < SLOW_MS + 1500; waited += 100) {
    await page.waitForTimeout(100);
    const text = await page.$eval(panel, (e) => (e as HTMLElement).innerText);
    const shows = text.includes(second.shows) ? 'second' : text.includes(first.shows) ? 'first' : '-';
    if (seen.at(-1) !== shows) seen.push(shows);
  }
  slow = '';
  const ok = seen.at(-1) === 'second' && !seen.slice(seen.indexOf('second')).includes('first');
  if (!ok) failed++;
  console.log(ok ? 'OK  ' : 'FAIL', what, seen.join(' → '));
}

await click('#tabs button[data-tab=model]'); await page.waitForTimeout(1500);
const classes = await page.$$eval('#mx-canvas [data-p]', (es) => es.map((e) => e.getAttribute('data-p') ?? ''));
const pid = (id: string) => `#mx-canvas [data-p="${id}"]`;
const name = async (id: string) => { await click(pid(id)); await page.waitForTimeout(600); return page.$eval('#mx-panel h2, #mx-panel h3', (e) => (e as HTMLElement).innerText); };
const [a, b] = [classes[0]!, classes.find((c) => c !== classes[0])!], nameA = await name(a), nameB = await name(b);
await secondStays('class', '#mx-panel', { at: pid(a), asks: a, shows: nameA }, { at: pid(b), shows: nameB });
await click('#mx-mode button[data-mode=entities]'); await page.waitForTimeout(1200);
// the tree folded out until two rows without rows below them are there (a pick of such a row changes nothing in the tree)
const leaves = () => page.$$eval('#mx-plant-rows tr[data-key^="i:"]:not(.parent)', (es) => es.map((e) => e.getAttribute('data-key') ?? ''));
for (let i = 0; i < 20 && (await leaves()).length < 2; i++) {
  await page.$$eval('#mx-plant-rows tr.parent', (es) => (es.find((e) => e.querySelector('.tw')?.textContent === '▸') as HTMLElement | undefined)?.click());
  await page.waitForTimeout(500);
}
const [x, y] = await leaves() as [string, string], row = (key: string) => `#mx-plant-rows tr[data-key="${key}"]`;
const title = async (key: string) => { await click(row(key)); await page.waitForTimeout(1500); return page.$eval('#mx-entity h2', (e) => (e as HTMLElement).innerText); };
const titleY = await title(y), titleX = await title(x);
await secondStays('instance', '#mx-entity h2', { at: row(x), asks: x.slice(2), shows: titleX }, { at: row(y), shows: titleY });
await click('#tabs button[data-tab=follow]'); await page.waitForTimeout(1200);
await secondStays('follow', '#follow-out', { at: `#pick li[data-k="erp/${FIRST}"]`, asks: FIRST, shows: `step of ${FIRST}` }, { at: `#pick li[data-k="erp/${SECOND}"]`, shows: `step of ${SECOND}` });
await browser.close();
console.log(failed === 0 ? 'ALL OK' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
