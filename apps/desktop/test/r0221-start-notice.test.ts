// Desktop oracle 0.2.21 "start notice, What's new on Windows, the shipped demo key, the season" (opt-b3, 18.11.2026) — written BEFORE the
// code; never edit it to make it pass.
// Owner 18.11.2026 (direct): "pop-up beim start, dass nur bis zum 31.12. unser SIM NATS verbunden werden kann. ein haken beim pop-up und es
// erscheint nicht mehr" · "unter windows erscheint nicht das pop-up was neu ist, nur unter linux. auch fixen" · "boischen weihnachtsverzierung"
// · "wir liefern den token für NATS mit und der ist aber am 31.12. ungültig". No date in the code: the date is the access key's expiry.
//   W1 What's new from a CHANGELOG with Windows line ends (CRLF — the Windows build checks the repo out with them) gives the same lines
//   N1 a prepared download carries the demo access key (explorer-defaults.json: demoAccessKey): with nothing stored, a connect to the demo
//      uses it; never for another broker; a typed key wins
//   N2 settings(): with the shipped (or a stored) demo key: the demo has a key, the start connects by itself, demoUntil = the key's expiry
//      day; never the key itself
//   N3 the notice: dismissDemoNotice(until) — settings().demoNoticeSeen is that day (a key with a new day shows it again); the page has
//      the dialog #demo-notice with its checkbox #dn-hide
//   X1 the season: seasonal(date) on from 15 November to 6 January, off otherwise; the page has the decoration hook (#season)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseChangelog, whatsNewFor } from '../src/renderer/whatsnew.ts';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';
import type { Connector, ConnectOptions } from '@uns-explorer/connector-api';

const app = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-notice-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const jwt = (claims: Record<string, unknown>) => ['eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const SHIPPED = jwt({ name: 'shipped', exp: Date.parse('2026-12-31T22:59:00Z') / 1000, nats: { tags: ['edition:special'] } });
const keychain = () => ({ available: async () => true, encrypt: async (s: string) => Buffer.from('k:' + s).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) });

test('W1 What\'s new with Windows line ends', () => {
  const md = '# Changelog\n\n## 0.2.21 — beta (2026-11-18)\n- **One.** first\n- second\n  more\n## 0.2.20 — beta\n- old\n';
  const lf = parseChangelog(md), crlf = parseChangelog(md.replace(/\n/g, '\r\n'));
  assert.deepEqual(crlf, lf);
  assert.deepEqual(whatsNewFor('0.2.21', undefined, crlf), ['**One.** first', 'second more']);
});

function prepared(): { settingsFile: string; defaultsFile: string } {
  const d = mkdtempSync(join(dir, 'app-'));
  const defaultsFile = join(d, 'explorer-defaults.json');
  writeFileSync(defaultsFile, JSON.stringify({ demoAccessKey: SHIPPED }));
  return { settingsFile: join(d, 'settings.json'), defaultsFile };
}
function recorder(): { seen: ConnectOptions[]; connectorFor: () => Connector } {
  const seen: ConnectOptions[] = [];
  return { seen, connectorFor: () => ({ kind: 'nats', async connect(o: ConnectOptions) { seen.push(o); }, async subscribeAll() {}, info: () => ({ kind: 'nats', url: '', streams: [] }), async close() {} }) as Connector };
}

test('N1 the shipped demo key: used for the demo only, a typed key wins', async () => {
  const r = recorder();
  const h = createHandlers({ ...prepared(), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })).ok, true);
  assert.equal(r.seen.at(-1)!.accessKey, SHIPPED, 'the demo with nothing stored: the shipped key');
  assert.equal((await h['connect']!({ kind: 'nats', url: 'wss://other.example' })).ok, true);
  assert.equal(r.seen.at(-1)!.accessKey, undefined, 'never for another broker');
  const typed = jwt({ name: 'typed', exp: 2000000000 });
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, accessKey: typed })).ok, true);
  assert.equal(r.seen.at(-1)!.accessKey, typed, 'a typed key wins');
});

test('N2 settings: the demo has a key, connects by itself, demoUntil — never the key', async () => {
  const h = createHandlers({ ...prepared(), crypt: keychain() } as never) as unknown as H;
  const s = await h['settings']!();
  assert.equal(s.connect.hasAccessKey, true);
  assert.equal(s.autoConnect, true);
  assert.equal(s.demoUntil, '2026-12-31');
  assert.ok(!JSON.stringify(s).includes(SHIPPED.split('.')[1]!), 'no key in the settings the page gets');
});

test('N3 the notice: dismissed for its day; the dialog', async () => {
  const p = prepared();
  const h = createHandlers({ ...p, crypt: keychain() } as never) as unknown as H;
  assert.equal((await h['settings']!()).demoNoticeSeen, undefined);
  await h['dismissDemoNotice']!('2026-12-31');
  assert.equal((await h['settings']!()).demoNoticeSeen, '2026-12-31');
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const d = html.slice(html.indexOf('id="demo-notice"'));
  assert.ok(html.includes('<dialog id="demo-notice"') && /id="dn-hide"/.test(d.slice(0, 3000)));
});

test('X1 the season', async () => {
  const { seasonal } = await import('../src/renderer/season.ts');
  for (const d of ['2026-11-15', '2026-11-25', '2026-12-24', '2027-01-06']) assert.equal(seasonal(new Date(d + 'T12:00:00')), true, d);
  for (const d of ['2026-11-14', '2027-01-07', '2026-07-01']) assert.equal(seasonal(new Date(d + 'T12:00:00')), false, d);
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(/id="season"/.test(html));
});

// N4 (owner 18.11.2026 ~19:35Z UTC: "wieso ist die demo plant bis 27.11. offen laut pop up?" — an older demo key the person had typed
// before (ending 27.11.) won over the one shipped with the Special Edition): of the stored and the shipped demo key, the one valid
// longest is used — for the connect and for the date the notice names
test('N4 the stored and the shipped key: the one valid longest wins', async () => {
  const p = prepared();
  const r = recorder();
  const older = jwt({ name: 'older', exp: Date.parse('2026-11-27T12:00:00Z') / 1000 });
  const h = createHandlers({ ...p, crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, accessKey: older })).ok, true);   // typed once: stored for the demo
  const h2 = createHandlers({ ...p, crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h2['settings']!()).demoUntil, '2026-12-31');
  assert.equal((await h2['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })).ok, true);
  assert.equal(r.seen.at(-1)!.accessKey, SHIPPED, 'the shipped key, valid longer');
  // a stored key valid longer than the shipped one stays
  const later = jwt({ name: 'later', exp: Date.parse('2027-03-01T12:00:00Z') / 1000 });
  assert.equal((await h2['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, accessKey: later })).ok, true);
  const h3 = createHandlers({ ...p, crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h3['settings']!()).demoUntil, '2027-03-01');
  assert.equal((await h3['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })).ok, true);
  assert.equal(r.seen.at(-1)!.accessKey, later);
});
