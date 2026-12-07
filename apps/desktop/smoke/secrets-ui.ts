// Findings 6, 3, 21 UI oracle (security audit 0.2.14): the REAL page (dist/index.html) in headless Chromium against the REAL handlers,
// with a fake broker and a fake model git (createHandlers' connectorFor / fetchModel). A profile with stored secrets (a saved hub with
// password and access key, the demo key, a git token for git.acme.example):
//  1 nothing secret reaches the page — not in the DOM, not in any field — and the start connects to the demo with its kept key
//  2 the picked hub: empty secret fields that say "stored"; Connect sends the stored password and key (the main process puts them in)
//  3 the same form with another URL: nothing stored goes there
//  4 the model token: the field is empty and says where one is stored; another host gets no token
//  5 without a keychain: the page says that secrets are not stored
//   node --import tsx smoke/secrets-ui.ts      (exit 1 on any failed step; run after npm run build)
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ConnectOptions, Connector } from '@uns-explorer/connector-api';
import { createHandlers } from '../src/main/handlers.ts';
import type { HandlerEnv } from '../src/main/handlers.ts';
import type { Crypt } from '../src/main/settings-types.ts';
import { hasModelFixture, MODEL_FIXTURE_REASON } from '../../../test/model-fixture.ts';
// Without the unpublished model fixture this smoke cannot run; report SKIP and exit 0 so a public checkout stays green.
if (!hasModelFixture) { console.log(`SKIP ${MODEL_FIXTURE_REASON}`); process.exit(0); }

const SECRETS = ['pw-hub-UI', 'eyJHUB.UI', 'eyJDEMO.UI', 'tok-acme-UI'];
const keychain = (available: boolean): Crypt => ({
  available: async () => available,
  encrypt: async (t) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0x5a)),
  decrypt: async (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString('utf8'),
});
const seen: ConnectOptions[] = [];
const connectorFor = (kind: 'nats' | 'mqtt' | 'kafka'): Connector => ({
  kind, async connect(o) { seen.push({ ...o }); }, async subscribeAll() { /* nothing */ }, info: () => ({ kind, url: '', streams: [] }), async close() { /* closed */ },
});
const repoDir = mkdtempSync(join(tmpdir(), 'ux-sec-ui-repo-'));
execFileSync('git', ['init', '-q', repoDir]);
execFileSync('git', ['-C', repoDir, 'fetch', '-q', join(import.meta.dirname, '..', '..', '..', 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
const asked: { url: string; opts: Record<string, unknown> }[] = [];
const fetchModel: NonNullable<HandlerEnv['fetchModel']> = async (src, _c, opts) => { asked.push({ url: src.cloneUrl, opts: { ...(opts as Record<string, unknown>) } }); return { dir: repoDir }; };

const profile = mkdtempSync(join(tmpdir(), 'ux-sec-ui-'));
const env = (available: boolean) => ({ settingsFile: join(profile, 'settings.json'), cacheDir: join(profile, 'models'), crypt: keychain(available), connectorFor, fetchModel });
// the profile: stored as the app stores it
{
  const h = createHandlers(env(true));
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub.example:4222', user: 'reader', password: SECRETS[0]!, accessKey: SECRETS[1]! });
  await h.saveConnection('UNS-as-Code demo', { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', accessKey: SECRETS[2]! });
  const o = await h.openModel('https://git.acme.example/plant/model.git', SECRETS[3]!);
  const tag = o.ok ? o.tags[0]!.name : '';
  await h.useModel('https://git.acme.example/plant/model.git', tag, 'werk1', SECRETS[3]!);
  await h.dismissWhatsNew('0.2.14');
  asked.length = 0;   // what the start of the page fetches is counted from here
}

const cache = join(homedir(), '.cache', 'ms-playwright');
const shell = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)!;
const exe = ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'].map((s) => join(cache, shell, s)).find((p) => existsSync(p));
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
let failed = 0;
const check = (step: string, ok: boolean, got: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${step} — ${JSON.stringify(got)}`); if (!ok) failed++; };

async function open(available: boolean) {
  const handlers = createHandlers(env(available)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeBinding('__explorer', (_s, name: string, args: unknown[]) => handlers[name]!(...args));
  await page.addInitScript(`window.explorer = new Proxy({}, { get: (_t, name) => (...args) => window.__explorer(name, args) });`);
  await page.goto(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'index.html')).href);
  await page.waitForTimeout(2500);
  if (await page.locator('#whatsnew[open]').count()) await page.click('#wn-close');
  return { page, errors, handlers };
}
// every text the page holds: its HTML and the value of each field
const pageText = async (page: Awaited<ReturnType<typeof open>>['page']) => page.evaluate(`document.documentElement.outerHTML + [...document.querySelectorAll('input, textarea, select')].map((x) => x.value).join('\\n')`) as Promise<string>;

// 1
const a = await open(true);
let pageTextCache = await pageText(a.page);
check('1 no secret in the page (DOM and fields)', SECRETS.every((s) => !pageTextCache.includes(s)), SECRETS.filter((s) => pageTextCache.includes(s)));
const demoConnect = seen.find((o) => o.url === 'wss://nats-demo.uns-as-code.com');
check('1 the start connected to the demo with its kept key (put in by the main process)', demoConnect?.accessKey === SECRETS[2], { accessKey: demoConnect?.accessKey === SECRETS[2] ? '(the demo key)' : demoConnect?.accessKey ?? null });
// 2
await a.page.click('#tabs button[data-tab="connect"]');
await a.page.selectOption('#conn-pick', 'Hub');
await a.page.waitForTimeout(300);
const f2 = await a.page.evaluate(`({ pw: document.querySelector('#connect [name=password]').value, key: document.querySelector('#connect [name=accessKey]').value, pwHint: document.querySelector('#connect [name=password]').placeholder, stored: !document.getElementById('conn-stored').classList.contains('hidden') })`) as { pw: string; key: string; pwHint: string; stored: boolean };
check('2 the picked hub: empty secret fields that say "stored"', f2.pw === '' && f2.key === '' && /stored/.test(f2.pwHint) && f2.stored, f2);
seen.length = 0;
await a.page.click('#connect button[type=submit]');
await a.page.waitForTimeout(1500);
check('2 Connect: the stored password and key were put in', seen.at(-1)?.url === 'tls://hub.example:4222' && seen.at(-1)?.password === SECRETS[0] && seen.at(-1)?.accessKey === SECRETS[1], { url: seen.at(-1)?.url, password: seen.at(-1)?.password === SECRETS[0], accessKey: seen.at(-1)?.accessKey === SECRETS[1] });
// 3
await a.page.click('#tabs button[data-tab="connect"]');
await a.page.fill('#connect [name=url]', 'tls://evil.example:4222');
await a.page.waitForTimeout(200);
const hidden3 = await a.page.evaluate(`document.getElementById('conn-stored').classList.contains('hidden')`);
seen.length = 0;
await a.page.click('#connect button[type=submit]');
await a.page.waitForTimeout(1500);
check('3 another URL: nothing stored is sent, the "stored" line is gone', seen.at(-1)?.url === 'tls://evil.example:4222' && seen.at(-1)?.password === undefined && seen.at(-1)?.accessKey === undefined && hidden3 === true, { url: seen.at(-1)?.url, password: seen.at(-1)?.password ?? null, accessKey: seen.at(-1)?.accessKey ?? null, hidden3 });
// 4
await a.page.click('#tabs button[data-tab="connect"]');
const t4 = await a.page.evaluate(`({ value: document.querySelector('#model [name=token]').value, hint: document.querySelector('#model [name=token]').placeholder, at: document.getElementById('token-stored-at').textContent, shown: !document.getElementById('token-stored').classList.contains('hidden') })`) as { value: string; hint: string; at: string; shown: boolean };
check('4 the token field is empty and says where a token is stored', t4.value === '' && /stored/.test(t4.hint) && t4.at === 'git.acme.example' && t4.shown, t4);
const startFetch = asked.find((x) => x.url.startsWith('https://git.acme.example/'));
check('4 the start read the model with the stored token, bound to its origin', startFetch?.opts['token'] === SECRETS[3] && startFetch?.opts['tokenOrigin'] === 'https://git.acme.example', { token: startFetch?.opts['token'] === SECRETS[3], tokenOrigin: startFetch?.opts['tokenOrigin'] ?? null });
asked.length = 0;
await a.page.fill('#model [name=dir]', 'https://evil.example/x/model.git');
await a.page.press('#model [name=dir]', 'Tab');
await a.page.waitForTimeout(2500);
check('4 another host: no token', asked.length > 0 && asked.every((x) => x.opts['token'] === undefined), asked.map((x) => ({ url: x.url, token: x.opts['token'] === undefined ? null : '(a token)' })));
pageTextCache = await pageText(a.page);
check('4 still no secret in the page', SECRETS.every((s) => !pageTextCache.includes(s)), SECRETS.filter((s) => pageTextCache.includes(s)));
// a token typed for one host does not stay in the field when the URL moves to another host
await a.page.fill('#model [name=token]', 'typed-for-evil');
await a.page.fill('#model [name=dir]', 'https://other.example/y/model.git');
await a.page.press('#model [name=dir]', 'Tab');
await a.page.waitForTimeout(1500);
const t4b = await a.page.inputValue('#model [name=token]');
check('4 the token field empties when the model URL\'s host changes', t4b === '', { token: t4b });
check('no page errors', a.errors.length === 0, a.errors);
await a.page.close();
// 5
const b = await open(false);
const banner = await b.page.evaluate(`({ shown: !document.getElementById('keychain').classList.contains('hidden'), text: document.getElementById('keychain').textContent })`) as { shown: boolean; text: string };
check('5 no keychain: the page says secrets are not stored', banner.shown && /not stored/.test(banner.text), banner);
check('5 no automatic connect with a key that cannot be read', !seen.some((o) => o.url === 'wss://nats-demo.uns-as-code.com' && o.accessKey !== undefined), seen.length);
await b.page.close();
// 6 (finding 17): a password over a connection without TLS — one line says so; with TLS it is gone
const c = await open(true);
await c.page.click('#tabs button[data-tab="connect"]');
await c.page.selectOption('#conn-pick', '');
await c.page.fill('#connect [name=url]', 'nats://plant.example:4222');
await c.page.fill('#connect [name=password]', 'typed-pw');
await c.page.waitForTimeout(300);
const warn6 = await c.page.evaluate(`({ shown: !document.getElementById('conn-warn').classList.contains('hidden'), text: document.getElementById('conn-warn').textContent })`) as { shown: boolean; text: string };
await c.page.fill('#connect [name=url]', 'tls://plant.example:4222');
await c.page.waitForTimeout(300);
const tls6 = await c.page.evaluate(`document.getElementById('conn-warn').classList.contains('hidden')`);
check('6 a password over nats:// without TLS: one warning line; tls:// clears it', warn6.shown && /unencrypted/i.test(warn6.text) && !warn6.text.includes('\n') && tls6 === true, { ...warn6, hiddenWithTls: tls6 });
await c.page.close();
await browser.close();
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
