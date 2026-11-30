// R0217 in the PACKAGED app (17.11.2026): the built Electron app (release/linux-unpacked) headless, driven over CDP — model next, the demo
// broker, the Gaps tab open; every 250 ms the page asks the main process (status over IPC) and the longest wait is the time the app hung.
//   PROBE_KEY=<access key> [PROBE_APP=release/linux-unpacked/uns-as-code-explorer] [PROBE_SECS=120] node --import tsx smoke/packaged-gaps-lag.ts
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const app = spawn(process.env['PROBE_APP'] ?? 'release/linux-unpacked/uns-as-code-explorer',
  ['--ozone-platform=headless', '--no-sandbox', '--remote-debugging-port=9334', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'pkg-'))}`], { stdio: 'ignore' });
try {
  let browser;
  for (let i = 0; i < 30 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:9334'); } catch { await wait(1000); } }
  const page = browser!.contexts()[0]!.pages().find((p) => p.url().startsWith('app://'))!;
  console.log('page', page.url(), await page.title());
  const src = 'https://github.com/TobiasLante/osf-schemas/tree/next';
  console.log('model', await page.evaluate(async (s) => { const e = (window as any).explorer; await e.openModel(s); return JSON.stringify(await e.useModel(s, 'next', '')); }, src));
  await page.evaluate(() => { const d = document.getElementById('whatsnew') as HTMLDialogElement | null; d?.close(); });
  await page.fill('#connect [name=url]', process.env['PROBE_URL'] ?? 'wss://nats-demo.uns-as-code.com');
  await page.fill('input[name=accessKey]', process.env['PROBE_KEY'] ?? '');
  await page.evaluate(() => (document.getElementById('connect') as HTMLFormElement).requestSubmit());
  await wait(3000);
  console.log('form', await page.evaluate(() => [(document.querySelector('#connect [name=url]') as HTMLInputElement | null)?.value, document.getElementById('connect-msg')?.textContent]));
  for (let i = 0; i < 180; i++) { const st = await page.evaluate(() => (window as any).explorer.status()); if (st.scan?.state === 'done') { console.log('scan done', st.topics, 'topics'); break; } await wait(1000); }
  await page.evaluate(() => (document.querySelector('button[data-tab=gaps]') as HTMLButtonElement).click());
  const secs = Number(process.env['PROBE_SECS'] ?? 120);
  const r = await page.evaluate(async (secs) => {
    const waits: number[] = []; const end = Date.now() + secs * 1000;
    while (Date.now() < end) { const t = performance.now(); await (window as any).explorer.status(); waits.push(performance.now() - t); await new Promise((x) => setTimeout(x, 250)); }
    waits.sort((a, b) => a - b);
    return { n: waits.length, p50: Math.round(waits[Math.floor(waits.length / 2)]!), p99: Math.round(waits[Math.floor(waits.length * 0.99)]!), max: Math.round(waits.at(-1)!), over1s: waits.filter((w) => w > 1000).length,
      cards: document.querySelectorAll('#gap-cards > *').length };
  }, secs);
  console.log('status', JSON.stringify(await page.evaluate(() => (window as any).explorer.status()).then((s: any) => ({ c: s.connected, t: s.topics, scan: s.scan }))));
  console.log('gaps tab, status round trip ms', JSON.stringify(r));
  await browser!.close();
} finally { app.kill(); }
