// Compare live (opt-b3, 21./22.11.2026): the REAL page and handlers drive one live comparison "Claude for Manufacturing (Export)" against
// "… + UNS-as-Code" end to end — activation, scan, MCP / Claude → Compare, one question from the drop-down, Run both, wait for both answers
// and the evaluation — and write state.json (answers, inputs, export recipe, claim and fact check) and three screenshots.
//   PROBE_CODE=<activation code file> PROBE_OUT=<dir> [PROBE_Q=<index of the question>] [PROBE_PROFILE=<earlier profile>]
//   [PROBE_COMPARE=1: a stand-in for claude that ends at once — the preparation and the page only]
//   node --import tsx smoke/compare-live.ts      (needs `node build.mjs` first). The code and the key never reach a picture or the output.
// (header of docs-shots.ts) Pictures for the public README (0.2.21, opt-b3, 19.11.2026; owner: "readme mit detaillierten anleitungen, auch mit bildern, für manager
// und gewöhnliche menschen"). The REAL page and handlers as a download with an activation sees them: the activation dialog at the first
// start, then the demo plant through a real 2-hour key from the issuer, the model next, MCP / Claude with TWO REAL Claude Code sessions.
//   PROBE_CODE=<file with the activation code> PROBE_OUT=<dir> node --import tsx smoke/docs-shots.ts      (needs `node build.mjs` first)
// The code and the key never reach a picture or the output.
import { chmodSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WebSocket as WsShim } from 'ws';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
import { detectPython, findClaude } from '../src/main/compare-run.ts';
import { watchStalls } from './stall-watch.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const out = process.env['PROBE_OUT'] ?? tmpdir();
const code = readFileSync(process.env['PROBE_CODE'] ?? '', 'utf8').split('\n')[0]!.trim();
// PROBE_PROFILE: a profile of an earlier run — its 2-hour key is used again (the issuer limits activations per network)
import { rmSync as rmProfile } from 'node:fs';
import { readFileSync as readSmokePkg } from 'node:fs';
// the app's own version (QA v0.3.0-rc1: a fixed 0.2.21 here showed "0.2.24 is available" over a 0.3.0 app in every screenshot)
const SMOKE_VERSION = (JSON.parse(readSmokePkg(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const prof = process.env['PROBE_PROFILE'] ?? mkdtempSync(join(tmpdir(), 'ux-docs-'));
// the profile made here goes when the smoke ends (each holds ~340 MB; 0.3.0: 1 279 left in /tmp filled the build host) — a given one stays
if (process.env['PROBE_PROFILE'] === undefined) process.on('exit', () => { try { rmProfile(prof, { recursive: true, force: true }); } catch { /* gone already */ } });
const defaultsFile = join(prof, 'explorer-defaults.json');
writeFileSync(defaultsFile, JSON.stringify({ activation: { code, endpoints: ['https://keys.uns-as-code.com/v1/activate', 'https://nats-demo.uns-as-code.com/v1/activate'] } }));
const h = createHandlers({ settingsFile: join(prof, 'settings.json'), cacheDir: join(prof, 'models'), defaultsFile, appVersion: SMOKE_VERSION,
  // a keychain as the person's computer has one (a headless Linux has none — its warning is no picture for the README); kept in memory
  crypt: { available: async () => true, encrypt: async (t: string) => Buffer.from('k:' + t).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) },
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 38796 },
  // PROBE_COMPARE: a stand-in for claude that ends at once — measures the Explorer's own preparation of a comparison (bridge, loads)
  claude: { find: () => (process.env['PROBE_COMPARE'] ? (() => { const f = join(prof, 'fake-claude'); writeFileSync(f, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:1,result:'ok'})+'\\n'));\n`); chmodSync(f, 0o755); return f; })() : findClaude()), spawn, workDir: join(prof, 'compare'),
    python: () => detectPython(process.platform, (cmd: string, args: string[]) => new Promise((res) => execFile(cmd, args, { timeout: 5000 }, (err, out, errOut) => res({ ok: err === null, out: `${out}${errOut}` })))) } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1) : undefined;
const exe = shell ? ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find(existsSync) : undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page: Page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => h[name]!(...args));
await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
let pageErrors = 0;
page.on('pageerror', (e) => { pageErrors++; console.log('PAGE ERROR', e.message); });
const home = homedir();
const shot = async (name: string, full = false) => { await page.evaluate((h) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent?.includes(h)) n.textContent = n.textContent.split(h).join('~'); }, home); await page.screenshot({ path: join(out, name), fullPage: full }); console.log('SHOT', name); };
const closeDialogs0 = async () => { for (const d of ['#whatsnew', '#demo-notice']) if (await page.locator(`${d}[open]`).count()) await page.evaluate((s) => (document.querySelector(s) as HTMLDialogElement).close(), d); };
// the main process's event loop (here the probe's): the longest stall per 10 s — the app must stay responsive while it loads
const lag = monitorEventLoopDelay({ resolution: 20 }); lag.enable();
// the probe's own full GC for the MEM line below is no stall of the app (the app never forces one): the window's longest stall before it is
// kept, the GC itself is not measured: the probe's forced GC after a question otherwise showed up as a 437 ms stall in the next window
let carried = 0;
// where a stall's time went (one stall of 1351 ms showed in the QA pod right after PICK 0, never above ~350 ms on the build host): the main thread's
// own run time and its wait for a CPU (the kernel's schedstat), and the time the pod's CPU quota held the whole pod (cgroup cpu.stat). run is
// the app's own work; wait and throttled are the machine's. Linux only — elsewhere the fields stay out
const schedOf = (): number[] | undefined => { try { return readFileSync(`/proc/self/task/${process.pid}/schedstat`, 'utf8').trim().split(' ').map(Number); } catch { return undefined; } };
// path of this pod's cpu.stat: cgroup v2 lists the process's group on the line starting with "0::" (the root group is "/", whose
// files sit directly in /sys/fs/cgroup); without that line (cgroup v1, not Linux) there is no path and no throttled time
const cpuStat = (() => { try { const own = readFileSync('/proc/self/cgroup', 'utf8').split('\n').find((l) => l.startsWith('0::'))?.slice(3); return own === undefined ? undefined : `/sys/fs/cgroup${own === '/' ? '' : own}/cpu.stat`; } catch { return undefined; } })();
const throttledUs = (): number | undefined => { try { const m = cpuStat === undefined ? null : /throttled_usec (\d+)/.exec(readFileSync(cpuStat, 'utf8')); return m ? Number(m[1]) : undefined; } catch { return undefined; } };
type Mark = { at: bigint; sched?: number[]; thr?: number };
const mark = (): Mark => ({ at: process.hrtime.bigint(), sched: schedOf(), thr: throttledUs() });
const spent = (a: Mark, b: Mark): string => {
  const ms = (ns: number) => Math.round(ns / 1e6);
  const run = a.sched && b.sched ? `run ${ms(b.sched[0]! - a.sched[0]!)} ms wait ${ms(b.sched[1]! - a.sched[1]!)} ms` : '';
  const thr = a.thr !== undefined && b.thr !== undefined ? `throttled ${Math.round((b.thr - a.thr) / 1000)} ms` : '';
  return [run, thr].filter((x) => x !== '').join(' ');
};
// one STALL line per gap of the event loop above 500 ms, with where its time went; the probe's own forced GC is no gap of the app
const STALL_LINE_MS = 500;
// gcing: the forced GC runs now; tick: the last 10 ms check; window0: the start of the current 10 s LAG window
let gcing = false, tick = mark(), window0 = tick;
let lastGc = 0;
// a 10 ms timer that arrives late shows how long the event loop was blocked: the gap between two checks minus the 10 ms it waits
// by itself is the stall (ns / 1e6 = ms)
setInterval(() => { const now = mark(); const gap = Number((now.at - tick.at) / 1_000_000n) - 10; if (gap > STALL_LINE_MS && !gcing) console.log('STALL', gap, 'ms', spent(tick, now)); tick = now; }, 10).unref();
setInterval(() => { const now = mark(); console.log('LAG max', Math.round(Math.max(carried, lag.max) / 1e6), 'ms', spent(window0, now)); window0 = now; carried = 0; lag.reset(); }, 10000).unref();
// Runs a full GC without letting its pause count as a stall: save the lag so far, pause the monitors, collect, then resume
// (the STALL check restarts from a fresh tick once the GC's own pause is over)
const GC_LINE_MS = 1000;   // the watch reports a stall a moment after it ended
watchStalls((line) => { if (performance.now() - lastGc > GC_LINE_MS) console.log(line); });
const probeGc = () => { carried = Math.max(carried, lag.max); lag.disable(); gcing = true; global.gc?.(); lastGc = performance.now(); lag.reset(); lag.enable(); setImmediate(() => { gcing = false; tick = mark(); lastGc = performance.now(); }); };
// the demo notice can open late: close, wait, close again
const closeDialogs = async () => { for (let i = 0; i < 4; i++) { await closeDialogs0(); await page.waitForTimeout(700); } };
const url = pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href;
// ---- opt-b3 21.11. scratch: the 8D comparison Export vs + UNSaC against 0.7.8 on .150 — deleted after use
await page.goto(url);
await page.waitForTimeout(2000);
const need = ((await h['settings']!()) as { activation?: { needed: boolean } }).activation?.needed !== false;
const act = need ? await h['activate']!({}) as { ok: boolean; message?: string } : { ok: true };
console.log('ACTIVATE', act.ok ? 'ok' : act.message, 'PROFILE', prof);
// print the key's validity as the issuer gave it, so a short-lived demo key is visible in the log before the long wait below
const MS_PER_MINUTE = 60_000;
const until = (act as { until?: string }).until;
// without an expiry the minutes are unknown; a number such as -1 would read as "already expired"
const minutesLeft = until ? Math.round((Date.parse(until) - Date.now()) / MS_PER_MINUTE) : undefined;
if (act.ok) console.log('KEY until', until ?? '(none)', 'minutes left', minutesLeft ?? 'unknown');
await page.goto(url);
await page.waitForTimeout(90000);
await closeDialogs();
console.log('STATUS', (await page.textContent('#status'))?.replace(/wss?:\/\/\S+/, '<broker>'));
await closeDialogs(); await page.click('#tab-mcp');
await page.waitForTimeout(800);
console.log('CLAUDE CODE', await page.textContent('#cc-state'));
await closeDialogs(); await page.click('#mcp-subtabs button[data-sub=compare]');
await page.waitForTimeout(65000);
const opts: [string, string][] = await page.$$eval('#stage-qselect option', (o) => o.map((x): [string, string] => [(x as HTMLOptionElement).value, x.textContent ?? '']));
for (const [v, t] of opts) console.log('Q', v, t.slice(0, 160));
// 0.2.23-rc1 (owner 24.11.2026: "erste Frage 8d … dann wähle ich morgenbericht und nichts kommt"): PROBE_Q may name several questions,
// asked one after the other in the same app, as a person does — each must start, end and show its own answers
const wanted = (process.env['PROBE_Q'] ?? '').split(',').filter((x) => x !== '');
const picks = wanted.length > 0 ? wanted.map((w) => opts.find(([v]) => v === w)!).filter(Boolean) : [opts.find(([, t]) => /8D/i.test(t)) ?? opts[0]!];
let prevAnswers = '';
let failed = picks.length === 0 || picks.length !== Math.max(1, wanted.length) || pageErrors > 0;
if (failed) console.log('FAIL questions', picks.length, 'of', wanted.length, 'page errors', pageErrors);
for (const [i, pick] of picks.entries()) {
  const sfx = picks.length > 1 ? `-${i}` : '';
  console.log('PICK', pick[0], pick[1]);
  await closeDialogs(); await page.click('#stage-modes button[data-mode=live]');
  await page.selectOption('#stage-qselect', pick[0]);
  await page.waitForTimeout(500);
  await shot(`c-0-ready${sfx}.png`, true);
  await closeDialogs(); await page.click('#stage-run');
  // what a person sees right after Run both: the preparation, and empty sides (never the previous question's answers)
  await page.waitForTimeout(5000);
  const look = await page.evaluate(() => ({ prep: (document.getElementById('stage-prep')?.getBoundingClientRect().height ?? 0) > 0,
    answers: [...document.querySelectorAll('#compare-stage .lane-answer')].map((e) => (e.textContent ?? '').trim().slice(0, 40)) }));
  console.log('AFTER-RUN', i, 'prepVisible', look.prep, 'answers', JSON.stringify(look.answers));
  await shot(`c-05-preparing${sfx}.png`, true);
  await page.waitForTimeout(25000);
  console.log('MSG', await page.textContent('#stage-msg'));
  await shot(`c-1-running${sfx}.png`, true);
  // the run of THIS question: compareState names it once its sessions start — until then the preparation is logged
  const tq = Date.now();
  for (;;) {
    const cur = await h['compareState']!() as { question?: string } | undefined;
    // the drop-down shows the question cut with "…": the run is this question's when its text starts with the shown part
    const shownQ = pick[1].replace(/^[^—]*—\s*/, '').replace(/…\s*$/, '').trim();
    if (cur?.question !== undefined && cur.question.startsWith(shownQ)) break;
    const pr = await h['compareProgress']!() as { done: boolean; steps: { text: string; ms: number; detail?: string }[] } | undefined;
    console.log('PREP', Math.round((Date.now() - tq) / 1000), JSON.stringify(pr?.steps.map((x) => [x.text.slice(0, 60), x.ms, x.detail]) ?? null).slice(0, 400), 'done', pr?.done, 'msg', await page.textContent('#stage-msg'));
    if (pr?.done === true && cur?.question !== undefined && Date.now() - tq > 20000) { console.log('NOT-STARTED', 'shown question', JSON.stringify(cur.question).slice(0, 100)); break; }
    if (Date.now() - tq > 6 * 60 * 1000) { console.log('NOT-STARTED timeout'); break; }
    await page.waitForTimeout(10000);
  }
  const t0 = Date.now();
  let st0: { question?: unknown; lanes: Record<string, { status: string }>; claims?: unknown; claimsNote?: string } | undefined;
  while (Date.now() - t0 < 15 * 60 * 1000) {
    st0 = await h['compareState']!() as typeof st0;
    if (st0 && Object.values(st0.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status)) && (st0.claims !== undefined || st0.claimsNote !== undefined)) break;
    await page.waitForTimeout(5000);
  }
  await page.waitForTimeout(4000);
  const st = await h['compareState']!() as Record<string, unknown>;
  // written beside the app: a busy disk held a synchronous write for over a second, and the probe counted it as a stall of the app
  await writeFile(join(out, `state${sfx}.json`), JSON.stringify(st, null, 1));
  await page.evaluate(() => document.getElementById('compare-stage')?.scrollIntoView());
  await shot(`c-2-done${sfx}.png`, true);
  // the evaluation below the answers, as the person scrolls to it
  await page.locator('#stage-verdict').screenshot({ path: join(out, `c-3-verdict${sfx}.png`) }).catch(() => console.log('NO-VERDICT', i));
  // what the person sees: the question run is this one, both sides have an answer, and it is not the previous question's
  const shown = await page.evaluate(() => [...document.querySelectorAll('#compare-stage .lane-answer, #compare-stage [data-lane] .answer')].map((e) => (e.textContent ?? '').trim()).join('\n---\n'));
  const asked = JSON.stringify((st as { question?: unknown }).question ?? '').slice(0, 120);
  console.log('SEEN', i, pick[0], 'asked', asked, 'answerChars', shown.length, 'sameAsBefore', shown !== '' && shown === prevAnswers);
  probeGc();
  const mu = process.memoryUsage();
  console.log('MEM', i, 'heapMB', Math.round(mu.heapUsed / 1e6), 'rssMB', Math.round(mu.rss / 1e6), 'status', (await page.textContent('#status').catch(() => '')) ?? '');
  // what a person must never see: a run of another question, the previous answers, an invisible preparation
  const why = [!look.prep ? 'preparation not visible' : '', !(st as { question?: string }).question?.startsWith(pick[1].replace(/^[^—]*—\s*/, '').replace(/…\s*$/, '').trim()) ? 'another question ran' : '', shown !== '' && shown === prevAnswers && i > 0 ? 'previous answers shown' : '', shown === '' ? 'no answer shown' : ''].filter(Boolean);
  if (why.length > 0) { console.log('FAIL', i, why.join(', ')); failed = true; }
  prevAnswers = shown;
}
console.log(failed ? 'DONE-FAILED' : 'DONE');
await browser.close();
process.exit(failed ? 1 : 0);
