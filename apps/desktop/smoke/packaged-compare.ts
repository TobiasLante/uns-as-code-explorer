// Packaged Compare probe (0.2.21, opt-b3): the BUILT app (release/linux-unpacked) headless over CDP — model next, the demo broker, then
// Compare with two real Claude Code sessions: the skill and the Claude for Manufacturing plugin come out of app.asar.
//   PROBE_KEY=<access key> node --import tsx smoke/packaged-compare.ts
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
  // 0.2.21: Compare from the PACKAGED app — the skill and the Claude for Manufacturing plugin are copied out of app.asar into the lanes
  for (let i = 0; i < 180; i++) { const st = await page.evaluate(() => (window as any).explorer.status()); if (st.scan?.state === 'done') { console.log('scan done', st.topics, 'topics'); break; } await wait(1000); }
  console.log('claude', JSON.stringify(await page.evaluate(() => (window as any).explorer.claudeCode()).then((c: any) => ({ found: c.found }))));
  await wait(65000);
  const qs = await page.evaluate(() => (window as any).explorer.compareQuestions());
  console.log('start', JSON.stringify(await page.evaluate((q) => (window as any).explorer.compareStart(q), qs[1].en)));
  let st: any;
  for (let i = 0; i < 200; i++) { st = await page.evaluate(() => (window as any).explorer.compareState()); if (st && Object.values(st.lanes).every((l: any) => ['done', 'failed', 'stopped'].includes(l.status))) break; await wait(3000); }
  for (const [k, l] of Object.entries(st.lanes) as [string, any][]) console.log(`LANE ${k}: ${l.status} ${Math.round(l.ms / 1000)} s, skills ${l.tools.filter((t: any) => t.name === 'Skill').map((t: any) => t.detail).join(', ')}; plant tools ${l.tools.filter((t: any) => t.plant).length}${l.error ? ' ERROR ' + l.error : ''}`);
} finally { app.kill(); }
process.exit(0);
