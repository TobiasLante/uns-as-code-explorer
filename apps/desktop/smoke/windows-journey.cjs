// Windows journey — the installed program on a real Windows computer, as a person meets it.
//   node windows-journey.cjs <setup|zip|returning> <exe> <outDir> <profileDir>
// A download that skips the demo reaches the public without activation, without the e-mail field, with a wrong demo end or a model error, so every public
// download — the setup and the zip — walks the same demo journey; "returning" starts with a profile of someone who used an older version (activated before, an old demo end, the old
// git model, the last broker a hub without a model):
//   the activation window first with its e-mail field, Activate, the 2-hour key on the demo broker, the badge names the demo's end the
//   issuer gave (never the key's day, never an old one), the model "UNS-as-Code (werk1)" over the broker and no model error, the questions
//   in MCP / Claude; What's new from its top; the tabs without a page error and never wider than the window
// Each step: a screenshot and a line in result.json { step, ok, detail }; exit 1 when a step failed. Read only toward the broker.
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const [mode, exe, out, prof] = process.argv.slice(2);
if (!['setup', 'zip', 'returning'].includes(mode) || !exe || !out || !prof) { console.log('usage: node windows-journey.cjs <setup|zip|returning> <exe> <outDir> <profileDir>'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
// returning: a profile of someone who used an older version — activated before (no key kept), an old demo end, the old git model, a hub without a model
if (mode === 'returning') {
  fs.mkdirSync(prof, { recursive: true });
  fs.writeFileSync(path.join(prof, 'settings.json'), JSON.stringify({ installId: '6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', activated: true, demoEnd: '2026-11-27', demoNoticeSeen: '2026-11-27',
    model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1' }, connect: { kind: 'nats', url: 'tls://192.0.2.1:38110' }, connections: [{ name: 'old hub', connect: { kind: 'nats', url: 'tls://192.0.2.1:38110' } }] }));
}
const tmp = process.env.TEMP;
const app = spawn(exe, ['--remote-debugging-port=9333', `--user-data-dir=${prof}`], { env: { ...process.env, TEMP: tmp, TMP: tmp }, stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];
let page, n = 0;
const errors = [];
async function step(name, fn) {
  let ok = false, detail = '';
  try { const r = await fn(); ok = r === undefined || r === true || (typeof r === 'object' && r.ok !== false); detail = typeof r === 'object' ? JSON.stringify(r) : String(r ?? ''); }
  catch (e) { detail = e.message.split('\n')[0]; }
  const shot = `${String(++n).padStart(2, '0')}-${name}.png`;
  await page?.screenshot({ path: path.join(out, shot) }).catch(() => undefined);
  steps.push({ step: name, ok, detail, shot });
  console.log(ok ? 'OK  ' : 'FAIL', name, detail.slice(0, 200));
}
const visible = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }, sel);
// the page is never wider than the window (Windows tester 24.11.: the header ran past the edge at ~1000 px)
const fits = () => page.evaluate(() => ({ ok: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
const askDialogOpen = (id) => page.evaluate((i) => document.getElementById(i)?.open === true, id);
// the app starts its page again by design once an activation worked; a question under way at that moment is rejected though nothing is
// wrong. It is asked once more — Playwright answers it from the new page. Any other error (the program closed) stays an error
const dialogOpen = (id) => askDialogOpen(id).catch((e) => { if (!/Execution context was destroyed/.test(e.message)) throw e; return askDialogOpen(id); });

(async () => {
  let b;
  for (let i = 0; i < 60 && !b; i++) { try { b = await chromium.connectOverCDP('http://127.0.0.1:9333'); } catch { await wait(1000); } }
  if (!b) throw new Error('the program did not open (no debugging port)');
  for (let i = 0; i < 30 && !page; i++) { page = b.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://')); if (!page) await wait(1000); }
  if (!page) throw new Error('no window');
  page.on('pageerror', (e) => errors.push(e.message));
  await wait(6000);
  const ver = (await page.textContent('#ver').catch(() => '')) ?? '';
  await step('started', async () => ({ ok: /^\d+\.\d+\.\d+(-rc\d+)?$/.test(ver.trim()), version: ver.trim() }));

  {
    await step('activation-first', async () => ({ ok: (await dialogOpen('activate')) && !(await dialogOpen('whatsnew')) && (await visible('#act-email')) }));
    await step('activate', async () => {
      // one download per button, so that each way into the demo is walked on a real computer
      await page.click(mode === 'zip' ? '#act-later' : '#act-go');
      for (let i = 0; i < 60; i++) { await wait(1000); if (!(await dialogOpen('activate'))) break; }
      const msg = (await page.textContent('#act-msg').catch(() => '')) ?? '';
      return { ok: !(await dialogOpen('activate')) || /2-hour|connected/i.test(msg), msg };
    });
    // the page starts again after the activation: wait for it, then for the connection and the scan
    await wait(5000);
    page = b.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://')) ?? page;
    await step('connected', async () => {
      let st = '';
      for (let i = 0; i < 90; i++) { st = (await page.textContent('#status').catch(() => '')) ?? ''; if (/topics/.test(st) && /2-hour key/.test(st)) break; await wait(2000); }
      return { ok: /topics/.test(st) && /2-hour key/.test(st), status: st.slice(0, 160) };
    });
    await step('whats-new-from-top', async () => {
      if (!(await dialogOpen('whatsnew'))) return { ok: true, note: 'not shown (seen before)' };
      const s = await page.evaluate(() => { const d = document.getElementById('whatsnew'); const t = document.getElementById('wn-title').getBoundingClientRect(), r = d.getBoundingClientRect(); return { scrollTop: d.scrollTop, titleInView: t.top >= r.top && t.bottom <= r.bottom, title: document.getElementById('wn-title').textContent }; });
      return { ok: s.titleInView && s.title.includes(ver.trim()), ...s };
    });
    // a notice can open late (the demo's end comes after the What's new): a person reads it and clicks OK before going on — so before each
    // later step every open notice is closed, as a person would (QA rc5 run: the demo-end notice stayed and covered all later clicks)
    // the 300 ms after a click give the dialog's close time to finish, so the next click does not hit a half-closed dialog
    const closeNotices = async () => { for (const id of ['whatsnew', 'demo-notice']) { if (await dialogOpen(id)) { await page.click(id === 'whatsnew' ? '#wn-close' : '#dn-close').catch(() => undefined); await wait(300); } } };
    await closeNotices();
    await step('whats-new-closed', async () => ({ ok: !(await dialogOpen('whatsnew')) }));
    await step('demo-end-from-issuer', async () => {
      const ed = ((await page.textContent('#edition').catch(() => '')) ?? '').trim();
      const m = ed.match(/until (\d{1,2} \w{3} \d{4})/);
      const day = m ? new Date(m[1] + ' 12:00 UTC').toISOString().slice(0, 10) : '';
      // the end the issuer gave with the activation, as the app keeps it — compared as it is: "at least 7 days ahead" failed every
      // download in the demo's last week. Never the key's own day (today) and never the older profile's end
      let issued = '';
      try { issued = JSON.parse(fs.readFileSync(path.join(prof, 'settings.json'), 'utf8')).demoEnd ?? ''; } catch { /* no settings: not ok */ }
      return { ok: day !== '' && day === issued && day !== '2026-11-27' && Date.parse(day + 'T23:59:59Z') >= Date.now(), badge: ed, issued };
    });
    // the status line shows each of its parts whole (QA v0.3.5: "nats-demo.uns-as-cc" ended at the window's edge)
    await step('status-line-whole', async () => page.evaluate(() => {
      const box = document.getElementById('status').getBoundingClientRect();
      const cut = [...document.querySelectorAll('#status .status-part')].filter((x) => { const r = x.getBoundingClientRect(); return r.right > box.right + 1 || r.left < box.left - 1 || r.bottom > box.bottom + 2; }).map((x) => x.textContent);
      return { ok: cut.length === 0, cut, width: Math.round(box.width), window: innerWidth };
    }));
    await step('model-over-broker', async () => {
      let st = '';
      for (let i = 0; i < 60; i++) { st = (await page.textContent('#status').catch(() => '')) ?? ''; if (/model UNS-as-Code \(werk1\)/.test(st)) break; await wait(2000); }
      const body = await page.evaluate(() => document.body.innerText);
      return { ok: /model UNS-as-Code \(werk1\)/.test(st) && !/no readable git repository|No UNS-as-Code model/i.test(body), status: st.slice(0, 160) };
    });
    await closeNotices();
    await step('questions', async () => {
      await page.click('#tabs button[data-tab="mcp"]'); await wait(1500);
      let opts = [];
      for (let i = 0; i < 60; i++) { opts = await page.$$eval('#stage-qselect option', (o) => o.map((x) => x.textContent)); if (opts.length >= 4) break; await wait(5000); }
      const w = await fits();
      return { ok: opts.length >= 4 && errors.length === 0 && w.ok, questions: opts.length, pageErrors: errors.slice(), ...w };
    });
    for (const tab of ['topics', 'model', 'follow', 'gaps', 'mcp', 'connect']) {
      await closeNotices();
      await step(`tab-${tab}`, async () => { await page.click(`#tabs button[data-tab="${tab}"]`); await wait(1200); const w = await fits(); return { ok: errors.length === 0 && w.ok, pageErrors: errors.slice(), ...w }; });
    }
  }
  await b.close().catch(() => undefined);
})().catch((e) => { steps.push({ step: 'journey', ok: false, detail: e.message }); console.log('FAIL journey', e.message); })
  .finally(async () => {
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ mode, exe, at: new Date().toISOString(), steps, pageErrors: errors }, null, 1));
    try { app.kill(); } catch { /* gone */ }
    await wait(1500);
    process.exit(steps.every((s) => s.ok) ? 0 : 1);
  });
