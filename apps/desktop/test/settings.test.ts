// UX-P14A oracle: loadSettings / saveSettings (apps/desktop/src/main/settings.ts) — the last connect and model input in a JSON
// file; password and token only encrypted (a fake keychain here: the app passes Electron's safeStorage).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Crypt, SavedSettings } from '../src/main/settings-types.ts';
import { loadSettings, saveSettings } from '../src/main/settings.ts';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'ux-settings-')); });
after(() => rmSync(dir, { recursive: true, force: true }));

// a fake keychain: reversible, but the text never appears as is
const keychain = (available = true): Crypt => ({
  available: async () => available,
  encrypt: async (p) => Buffer.from('k1:' + [...p].reverse().join(''), 'utf8'),
  decrypt: async (b) => { const s = b.toString('utf8'); if (!s.startsWith('k1:')) throw new Error('not my key'); return [...s.slice(3)].reverse().join(''); },
});
const otherMachine: Crypt = { available: async () => true, encrypt: async (p) => Buffer.from(p), decrypt: async () => { throw new Error('Error while decrypting the ciphertext'); } };
const full: SavedSettings = {
  connect: { kind: 'nats', url: 'tls://unsac-hub-nats:38110', user: 'reader', password: 'pw-Ü-42!', credsFile: '/home/u/hub.creds', caFile: '/home/u/ca.pem' },
  model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1', token: 'ghp_secretToken123' },
};

test('round trip: what was saved comes back; the file holds the secrets only encrypted, is 0600, and its folder is created', async () => {
  const f = join(dir, 'a', 'b', 'settings.json');
  const c = keychain();
  assert.deepEqual(await saveSettings(f, full, c), { saved: true, secretsStored: true });
  assert.deepEqual(await loadSettings(f, c), full);
  const text = readFileSync(f, 'utf8');
  for (const secret of ['pw-Ü-42!', 'ghp_secretToken123']) assert.ok(!text.includes(secret), 'no secret in plain text');
  const json = JSON.parse(text) as Record<string, Record<string, unknown>>;
  assert.deepEqual(json, {
    connect: { kind: 'nats', url: full.connect!.url, user: 'reader', passwordEnc: (await c.encrypt('pw-Ü-42!')).toString('base64'), credsFile: '/home/u/hub.creds', caFile: '/home/u/ca.pem' },
    model: { source: full.model!.source, ref: 'next', site: 'werk1', tokenEnc: (await c.encrypt('ghp_secretToken123')).toString('base64') },
  }, 'the file format');
  assert.equal(text, JSON.stringify(json, null, 2) + '\n');
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.ok(!existsSync(f + '.tmp'), 'no temp file left');
});

test('a second save replaces the first; empty strings and missing parts are left out', async () => {
  const f = join(dir, 'second.json');
  const c = keychain();
  await saveSettings(f, full, c);
  const next: SavedSettings = { connect: { kind: 'mqtt', url: 'mqtts://broker:8883', user: '', password: '', credsFile: '', caFile: '/etc/ca.pem' } };
  assert.deepEqual(await saveSettings(f, next, c), { saved: true, secretsStored: true });
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { connect: { kind: 'mqtt', url: 'mqtts://broker:8883', caFile: '/etc/ca.pem' } });
  assert.deepEqual(await loadSettings(f, c), { connect: { kind: 'mqtt', url: 'mqtts://broker:8883', caFile: '/etc/ca.pem' } });
  const onlyModel: SavedSettings = { model: { source: '/home/u/osf-schemas', ref: 'unsac/12.0.0', site: '' } };
  await saveSettings(f, onlyModel, c);
  assert.deepEqual(await loadSettings(f, c), { model: { source: '/home/u/osf-schemas', ref: 'unsac/12.0.0' } });
  await saveSettings(f, {}, c);
  assert.deepEqual(await loadSettings(f, c), {});
});

test('no keychain: password and token are not written (secretsStored false), the rest is; without secrets secretsStored stays true', async () => {
  const f = join(dir, 'nokey.json');
  assert.deepEqual(await saveSettings(f, full, keychain(false)), { saved: true, secretsStored: false });
  const text = readFileSync(f, 'utf8');
  assert.ok(!text.includes('pw-Ü-42!') && !text.includes('ghp_secretToken123') && !text.includes('Enc'), 'nothing of a secret');
  const { password: _p, ...connect } = full.connect!;
  const { token: _t, ...model } = full.model!;
  assert.deepEqual(await loadSettings(f, keychain()), { connect, model });
  const g = join(dir, 'nokey2.json');
  assert.deepEqual(await saveSettings(g, { connect, model }, keychain(false)), { saved: true, secretsStored: true });
  assert.deepEqual(await saveSettings(g, { connect: { ...connect, password: 'x' } }, keychain(false)), { saved: true, secretsStored: false }, 'one secret is enough');
});

test('load: a missing, broken or foreign file gives {}; invalid parts are dropped one by one; it never throws', async () => {
  const c = keychain();
  const w = (name: string, text: string) => { const f = join(dir, name); writeFileSync(f, text); return f; };
  assert.deepEqual(await loadSettings(join(dir, 'missing.json'), c), {});
  assert.deepEqual(await loadSettings(w('broken.json', '{"connect": {'), c), {});
  assert.deepEqual(await loadSettings(w('array.json', '[1,2]'), c), {});
  assert.deepEqual(await loadSettings(w('null.json', 'null'), c), {});
  assert.deepEqual(await loadSettings(dir, c), {}, 'a folder, not a file');
  const model = { source: '/m', ref: 'unsac/1.0.0' };
  assert.deepEqual(await loadSettings(w('kind.json', JSON.stringify({ connect: { kind: 'amqp', url: 'amqp://x' }, model })), c), { model }, 'unknown broker kind');
  assert.deepEqual(await loadSettings(w('url.json', JSON.stringify({ connect: { kind: 'nats', url: 4222 }, model })), c), { model }, 'url not a string');
  assert.deepEqual(await loadSettings(w('nourl.json', JSON.stringify({ connect: { kind: 'kafka', url: '' } })), c), {}, 'empty url');
  assert.deepEqual(await loadSettings(w('src.json', JSON.stringify({ connect: { kind: 'kafka', url: 'k:9092' }, model: { source: '', ref: 'x' } })), c),
    { connect: { kind: 'kafka', url: 'k:9092' } }, 'empty model source');
  assert.deepEqual(await loadSettings(w('types.json', JSON.stringify({
    connect: { kind: 'nats', url: 'nats://h:4222', user: 7, credsFile: ['x'], caFile: '/ca', extra: 'ignored' },
    model: { source: '/m', ref: 3, site: 'werk1', other: true }, more: 1,
  })), c), { connect: { kind: 'nats', url: 'nats://h:4222', caFile: '/ca' }, model: { source: '/m', site: 'werk1' } }, 'fields of the wrong type');
  assert.deepEqual(await loadSettings(w('connarr.json', JSON.stringify({ connect: ['nats'], model: 'x' })), c), {}, 'parts that are no objects');
});

test('a secret this keychain cannot read (another machine, keychain gone, not base64 text) is left out; the rest loads', async () => {
  const f = join(dir, 'foreign.json');
  await saveSettings(f, full, keychain());
  const { password: _p, ...connect } = full.connect!;
  const { token: _t, ...model } = full.model!;
  assert.deepEqual(await loadSettings(f, otherMachine), { connect, model }, 'decrypt throws');
  assert.deepEqual(await loadSettings(f, keychain(false)), { connect, model }, 'keychain not available: decrypt is not called');
  const json = JSON.parse(readFileSync(f, 'utf8')) as { connect: Record<string, unknown> };
  json.connect['passwordEnc'] = 5;
  writeFileSync(f, JSON.stringify(json));
  assert.deepEqual((await loadSettings(f, keychain())).connect, connect, 'passwordEnc not a string');
});

test('a file that cannot be written: { saved: false, secretsStored: false }, never a throw; a file already there stays as it was', async () => {
  const blocker = join(dir, 'blocker');
  writeFileSync(blocker, 'a file, not a folder');
  assert.deepEqual(await saveSettings(join(blocker, 'settings.json'), full, keychain()), { saved: false, secretsStored: false });
  const f = join(dir, 'keep.json');
  await saveSettings(f, { model: { source: '/before' } }, keychain());
  const throwing: Crypt = { available: async () => true, encrypt: async () => { throw new Error('keychain locked'); }, decrypt: async () => '' };
  assert.deepEqual(await saveSettings(f, full, throwing), { saved: false, secretsStored: false }, 'encrypt throws');
  assert.deepEqual(await loadSettings(f, keychain()), { model: { source: '/before' } });
});

// 0.2.3 UX-AK2 (owner 28.10.2026, spec change: "wss … soll als default kommen … den rest als default raus werfen"): the broker of a prepared download (explorer-defaults.json) or of the
// last connection is no longer the default — the connect form always holds the demo broker. (Replaces the 26.10. creds-path
// carry-over, which only served that default.)
test('settings(): neither the defaults next to the app nor the last connection fill the connect form — the demo does', async () => {
  const { createHandlers, DEFAULT_CONNECT } = await import('../src/main/handlers.ts');
  const app = join(dir, 'UNS-0.1.1-win');
  mkdirSync(join(app, 'connection'), { recursive: true });
  const defaultsFile = join(app, 'explorer-defaults.json');
  writeFileSync(defaultsFile, JSON.stringify({ connect: { kind: 'nats', url: 'tls://h:1', credsFile: 'connection/explorer.creds', caFile: 'connection/ca.pem' } }));
  const settingsFile = join(dir, 'gone', 'settings.json');
  const c = keychain();
  await saveSettings(settingsFile, { connect: { kind: 'nats', url: 'tls://saved:2', user: 'reader', credsFile: join(dir, 'x.creds') }, model: full.model! }, c);
  const s = await createHandlers({ settingsFile, crypt: c, defaultsFile }).settings();
  assert.deepEqual(s.connect, DEFAULT_CONNECT);
  // finding 6 (0.2.15, contract change): the token stays in the main process — the page sees hasToken and the origin it is for
  const { token: _token, ...publicModel } = full.model!;
  assert.deepEqual(s.model, { ...publicModel, hasToken: true, tokenOrigin: 'https://github.com' }, 'the model stays as saved');
});

// with no model saved and none in the defaults next to the app, the default model is used (0.2.24: UNS-as-Code over the broker)
test('settings(): no model saved anywhere ⇒ the UNS-as-Code model over the broker (PIN MOVED 0.2.24); a saved model stays as it was', async () => {
  const { createHandlers, DEFAULT_MODEL } = await import('../src/main/handlers.ts');
  // PIN MOVED 0.2.19 (opt-b3, oracle author, 18.11.2026; owner "hardcode ist VERBOTEN … SSOT ist next"): no plant name in the code — the
  // site comes from the model (its only site); the source next stays (owner 27.10., the SSOT)
  // PIN MOVED 0.2.24 (a person must see the model but never reach the model git): the default
  // model is the one of UNS-as-Code over the connected broker (unsac.query.model), no longer the public git on GitHub
  assert.deepEqual(DEFAULT_MODEL, { source: 'uns-as-code:', ref: 'current' });
  const none = join(dir, 'none.json');
  assert.deepEqual((await createHandlers({ settingsFile: none, crypt: keychain() }).settings()).model, DEFAULT_MODEL, 'nothing saved, no defaults file');
  const emptyDefaults = join(dir, 'empty-defaults.json'); writeFileSync(emptyDefaults, '{}');
  assert.deepEqual((await createHandlers({ settingsFile: none, crypt: keychain(), defaultsFile: emptyDefaults }).settings()).model, DEFAULT_MODEL, 'a defaults file without a model');
  const own = join(dir, 'own.json'), c = keychain();
  await saveSettings(own, { model: { source: '/plant/osf-schemas', ref: 'unsac/14.0.0', site: 'werk2' } }, c);
  assert.deepEqual((await createHandlers({ settingsFile: own, crypt: c, defaultsFile: emptyDefaults }).settings()).model, { source: '/plant/osf-schemas', ref: 'unsac/14.0.0', site: 'werk2' }, 'a saved model wins');
  const conn = join(dir, 'conn.json');
  await saveSettings(conn, { connect: { kind: 'nats', url: 'nats://broker:4222' } }, c);
  const s = await createHandlers({ settingsFile: conn, crypt: c }).settings();
  // 0.2.3 UX-AK2 (owner 28.10.2026): the connect form holds the demo broker, whatever was saved
  assert.deepEqual([s.connect?.url, s.model], ['wss://nats-demo.uns-as-code.com', DEFAULT_MODEL], 'a saved broker without a model: the form holds the demo, the model is the default');
});

// 0.2.24 (a person sees the model, never the model git): an earlier version saved the old default (the public git on GitHub) —
// it starts as the UNS-as-Code model over the broker, its site kept; saved with a token it stays the git (read with the person's own access)
test('settings(): the saved old default (GitHub next) without a token starts as uns-as-code:; with a token it stays', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const c = keychain();
  const plain = join(dir, 'old-default.json');
  await saveSettings(plain, { model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next/', ref: 'next', site: 'werk1' } }, c);
  assert.deepEqual((await createHandlers({ settingsFile: plain, crypt: c }).settings()).model, { source: 'uns-as-code:', ref: 'current', site: 'werk1' });
  const tokened = join(dir, 'old-default-token.json');
  await saveSettings(tokened, { model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1', token: 'ghp_own' } }, c);
  assert.equal((await createHandlers({ settingsFile: tokened, crypt: c }).settings()).model?.source, 'https://github.com/TobiasLante/osf-schemas/tree/next');
});
