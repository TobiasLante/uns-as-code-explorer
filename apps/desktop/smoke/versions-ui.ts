// 0.7.2-j J5c UI check (opt-81, 17.11.2026): the record detail of a source shows the record's Versions — the REAL page and handlers,
// a local NATS (Docker) whose BUSINESS keeps 100 versions per subject, the core 6.3.0 fixture model. A job order planned on sgm-004,
// re-sent unchanged twice by the daily walk (same Nats-Msg-Id), moved to sgm-005, then back to sgm-004.
//   SMOKE_OUT=/tmp/versions.png node --import tsx smoke/versions-ui.ts      (exit 1 on a failed step; needs `node build.mjs` first)
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { connect, headers as natsHeaders } from 'nats';
import { fetchRemote } from '@uns-explorer/model-git';
import { createHandlers } from '../src/main/handlers.ts';
import type { Crypt } from '../src/main/settings-types.ts';
import { hasModelFixture, MODEL_FIXTURE_REASON } from '../../../test/model-fixture.ts';
// Skip cleanly (exit 0) when the unpublished model fixture is absent.
if (!hasModelFixture) { console.log(`SKIP ${MODEL_FIXTURE_REASON}`); process.exit(0); }

const OUT = process.env['SMOKE_OUT'] ?? join(tmpdir(), 'versions-ui.png');
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (step: string, ok: boolean, got: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${step} — ${JSON.stringify(got)}`); if (!ok) failed++; };

// the broker
const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
for (let i = 0; i < 80 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
const profile = mkdtempSync(join(tmpdir(), 'ux-versions-'));
try {
  const pub = await connect({ servers: `127.0.0.1:${port}` });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BUSINESS', subjects: ['business.>'], max_msgs_per_subject: 100, duplicate_window: 100_000_000 });
  const js = pub.jetstream();
  const ID = 'CO-2026-11-14-0001.10';
  const subj = (ev: string) => `business.factory.werk1.JobOrder.erp-job-orders.${ev}.${ID.replace(/\./g, '%2E')}`;
  const put = async (ev: string, machine: string, status: string, msgId: string) => {
    const h = natsHeaders(); h.set('Nats-Msg-Id', msgId);
    await js.publish(subj(ev), new TextEncoder().encode(JSON.stringify({ data: { job_order_no: ID, machine_ref: machine, status, workorder_ref: 'CO-2026-11-14-0001' }, entity: 'JobOrder', eventType: ev, id: ID })), { headers: h });
    await wait(150);
  };
  await put('created', 'sgm-04', 'RELEASED', 'a');
  await put('updated', 'sgm-04', 'RUNNING', 'b');
  await put('updated', 'sgm-04', 'RUNNING', 'b');   // the daily walk: unchanged, again
  await put('updated', 'sgm-04', 'RUNNING', 'b');
  await put('updated', 'sgm-05', 'RUNNING', 'c');   // moved to sgm-005
  await put('updated', 'sgm-04', 'FINAL_CONFIRMED', 'd');   // back, confirmed
  await pub.close();

  // the model: the core 6.3.0 fixture as a git folder
  const repoDir = join(profile, 'model');
  execFileSync('git', ['init', '-q', repoDir]);
  execFileSync('git', ['-C', repoDir, 'fetch', '-q', join(import.meta.dirname, '..', '..', '..', 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  // the app's folder path offers release tags and the branch main/master: main = the fixture commit 66e00d7
  execFileSync('git', ['-C', repoDir, 'branch', 'main', 'fixture-core630-66e00d7']);

  const crypt: Crypt = { available: async () => true, encrypt: async (t) => Buffer.from(t, 'utf8').reverse(), decrypt: async (b) => Buffer.from(b).reverse().toString('utf8') };
  // the start's own fetch of the default model (GitHub next) made slow on purpose: it comes back AFTER the user's pick (the race of
  // opt-b3's finding 17.11.: the status showed "model next" though another model was in use)
  const slowFetch: typeof fetchRemote = async (...a) => { await wait(8000); return fetchRemote(...a); };
  const handlers = createHandlers({ settingsFile: join(profile, 'settings.json'), cacheDir: join(profile, 'models'), crypt, fetchModel: slowFetch }) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const shell = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)!;
  const exe = ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find((p) => existsSync(p));
  const browser = await chromium.launch(exe ? { executablePath: exe } : {});
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => handlers[name]!(...args));
  await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
  await page.waitForTimeout(1500);
  if (await page.locator('#whatsnew[open]').count()) await page.click('#wn-close');

  // the user's own pick through the model form, right after the start — while the start still fetches the default model (GitHub next)
  await page.evaluate(() => (document.querySelector('button[data-tab="connect"]') as HTMLElement | null)?.click());
  await page.fill('#model [name=dir]', repoDir);
  await page.evaluate(() => (document.getElementById('open-model') as HTMLElement).click());
  for (let i = 0; i < 300 && !(await page.locator('#tag option[value="main"]').count()); i++) await wait(200);
  console.log("versions read:", await page.textContent("#model-msg"), "dir:", await page.inputValue("#model [name=dir]"));
  await page.selectOption('#tag', 'main');
  await page.selectOption('#site', 'werk1');
  await page.evaluate(() => (document.getElementById('model') as HTMLFormElement).requestSubmit());
  for (let i = 0; i < 50 && !/model in use/.test(await page.textContent('#model-msg') ?? ''); i++) await wait(200);
  check('the model form says the pick is in use', /model in use · main @66e00d7/.test(await page.textContent('#model-msg') ?? ''), await page.textContent('#model-msg'));
  await wait(15000);   // long enough for the start's own fetch of the default model to come back
  const st = await page.evaluate(async () => JSON.stringify((await (window as any).explorer.status()).model?.tag));
  check('after the start settled: the model in use is still the pick, not the default', st === '"main"', st);
  const after = { msg: await page.textContent('#model-msg'), tag: await page.inputValue('#tag'), options: await page.locator('#tag option').count() };
  check('after the start settled: the form still shows the pick — no late list of the default, no error', /model in use · main @66e00d7/.test(after.msg ?? '') && after.tag === 'main', after);
  const conn = await page.evaluate(async (url) => JSON.stringify(await (window as any).explorer.connect({ kind: 'nats', url })), `nats://127.0.0.1:${port}`);
  check('connected to the local broker', /"ok":true/.test(conn), conn);
  for (let i = 0; i < 100; i++) { const s = await page.evaluate(async () => JSON.stringify(await (window as any).explorer.status())); if (/"state":"done"/.test(s)) break; await wait(200); }

  const hist = await page.evaluate(async (rid) => (window as any).explorer.recordHistory('erp-job-orders', rid), ID) as { versions: { eventType: string; repeats: number; changed: { field: string; before: string; after: string }[] }[] } | undefined;
  check('the handler gives four versions, the two walk re-sends folded', hist?.versions.map((v) => [v.eventType, v.repeats, v.changed.map((c) => `${c.field}:${c.before}>${c.after}`).join()]).join(' | ') === 'created,0, | updated,2,status:RELEASED>RUNNING | updated,0,machine_ref:sgm-04>sgm-05 | updated,0,machine_ref:sgm-05>sgm-04,status:RUNNING>FINAL_CONFIRMED', hist?.versions);

  // the page: Model Explorer → the source erp-job-orders → the record
  await page.evaluate(() => (document.querySelector('button[data-tab="model"]') as HTMLElement | null)?.click());
  await page.waitForTimeout(800);
  await page.evaluate(() => (document.querySelector('#mx-mode button[data-mode="entities"]') as HTMLElement | null)?.click());
  await page.waitForTimeout(1500);
  const row = page.locator('#mx-plant-rows tr[data-key="s:erp-job-orders"]');
  if (!(await row.count())) for (const k of await page.locator('#mx-plant-rows tr.parent').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-key')))) {
    if (await row.count()) break;
    await page.evaluate((key) => (document.querySelector(`#mx-plant-rows tr[data-key="${key}"]`) as HTMLElement | null)?.click(), k);
    await page.waitForTimeout(300);
  }
  check('the source row is in the tree', (await row.count()) > 0, await row.count());
  await row.first().evaluate((r) => (r as HTMLElement).click());
  await page.waitForTimeout(1500);
  await page.evaluate(() => (document.querySelector('[data-sr]') as HTMLElement | null)?.click());
  await page.waitForTimeout(2000);
  const section = await page.evaluate(() => [...document.querySelectorAll('#mx-entity .card h2')].map((h) => h.textContent ?? '').find((t) => t.startsWith('Versions')) ?? '');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#mx-entity .src-versions tr')].slice(1).map((r) => (r as HTMLElement).innerText.replace(/\s+/g, ' ').trim()));
  check('the record detail shows a Versions section', section.startsWith('Versions'), section);
  check('four rows: first version, status (+2 unchanged re-sends), sgm-04 → sgm-05, back', rows.length === 4 && /first version/.test(rows[0]!) && /\+2 unchanged re-sends/.test(rows[1]!) && /machine_ref sgm-04 → sgm-05/.test(rows[2]!) && /sgm-05 → sgm-04/.test(rows[3]!), rows);
  await page.locator('#mx-entity .src-versions').scrollIntoViewIfNeeded().catch(() => undefined);
  check('the status bar names the model in use', /model main \(werk1\)/.test(await page.textContent('#status') ?? ''), await page.textContent('#status'));
  await page.screenshot({ path: OUT, fullPage: false });
  console.log('screenshot', OUT);
  await browser.close();
  await (handlers['disconnect']?.() ?? Promise.resolve()).catch(() => undefined);
} finally {
  try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ }
  rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
