// Findings 6, 3 and 21 oracle (security audit 0.2.14): the secrets stay in the main process.
//  6: settings() gives the page no password, access key, token or demo key — only flags (hasPassword, hasAccessKey, hasToken);
//     connect / saveConnection take a stored secret only when the page names the saved connection (stored: <name>), and only for
//     the kind and URL it was saved with; the demo's key is never stored for another URL.
//  3: the git token is stored with its https origin and goes to fetchRemote as { token, tokenOrigin } — a stored one only to the
//     origin it was given for, a typed one never over http.
// 21: without a keychain the page is told (settings().keychain false); a later write never drops a secret already stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConnectOptions, Connector } from '@uns-explorer/connector-api';
import { ModelFetchError } from '@uns-explorer/model-git';
import type { HandlerEnv } from '../src/main/handlers.ts';
import { createHandlers, DEFAULT_CONNECT, DEMO_CONNECTION } from '../src/main/handlers.ts';
import type { Crypt } from '../src/main/settings-types.ts';
import { modelFixtureSkip } from '../../../test/model-fixture.ts';

const keychain = (available = true): Crypt => ({
  available: async () => available,
  encrypt: async (t) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0x5a)),
  decrypt: async (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString('utf8'),
});
const DEMO = DEFAULT_CONNECT.url;
const tmp = (name: string) => join(mkdtempSync(join(tmpdir(), `ux-sec-${name}-`)), 'settings.json');

// a broker that answers every connect and keeps what it was given
function fakeBroker() {
  const seen: ConnectOptions[] = [];
  const connectorFor = (kind: 'nats' | 'mqtt' | 'kafka'): Connector => ({
    kind,
    async connect(o) { seen.push({ ...o }); },
    async subscribeAll() { /* nothing arrives */ },
    info: () => ({ kind, url: '', streams: [] }),
    async close() { /* closed */ },
  });
  return { seen, connectorFor, last: () => seen.at(-1) };
}

// the model git: a clone of the fixture bundle stands for every URL; what fetchRemote was given is kept
const bundle = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'model', 'osf-schemas.bundle');
let fixtureRepo = '';
function modelGit() {
  if (fixtureRepo === '') {
    fixtureRepo = mkdtempSync(join(tmpdir(), 'ux-sec-repo-'));
    execFileSync('git', ['init', '-q', fixtureRepo]);
    execFileSync('git', ['-C', fixtureRepo, 'fetch', '-q', bundle, 'refs/tags/*:refs/tags/*']);
  }
  const asked: { url: string; opts: Record<string, unknown> }[] = [];
  const fetchModel: NonNullable<HandlerEnv['fetchModel']> = async (src, _cache, opts) => {
    asked.push({ url: src.cloneUrl, opts: { ...(opts as Record<string, unknown> | undefined) } });
    if (src.cloneUrl.includes('unreachable')) throw new ModelFetchError('unreachable', 'no route');
    return { dir: fixtureRepo };
  };
  return { asked, fetchModel, last: () => asked.at(-1)?.opts };
}

const secretsIn = (x: unknown, ...secrets: string[]) => secrets.filter((s) => JSON.stringify(x).includes(s));

test('settings(): no password, access key, token or demo key — the flags say what is stored', { skip: modelFixtureSkip }, async () => {
  const file = tmp('flags');
  const git = modelGit();
  const h = createHandlers({ settingsFile: file, crypt: keychain(), cacheDir: join(file, '..', 'models'), fetchModel: git.fetchModel, connectorFor: fakeBroker().connectorFor });
  assert.deepEqual(await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader', password: 'pw-hub-1', accessKey: 'eyJHUB.1' }), { ok: true });
  assert.deepEqual(await h.saveConnection(DEMO_CONNECTION.name, { kind: 'nats', url: DEMO, accessKey: 'eyJDEMO.1' }), { ok: true });
  const opened = await h.openModel('https://git.acme.example/plant/model.git', 'tok-acme-1');
  assert.ok(opened.ok, JSON.stringify(opened));
  const tag = opened.ok ? opened.tags[0]!.name : '';
  assert.equal((await h.useModel('https://git.acme.example/plant/model.git', tag, 'werk1', 'tok-acme-1')).ok, true);
  const s = await h.settings();
  assert.deepEqual(secretsIn(s, 'pw-hub-1', 'eyJHUB.1', 'eyJDEMO.1', 'tok-acme-1'), [], 'no secret reaches the page');
  assert.deepEqual(s.connections, [
    { name: DEMO_CONNECTION.name, connect: { ...DEFAULT_CONNECT, hasAccessKey: true } },
    { name: 'Hub', connect: { kind: 'nats', url: 'tls://hub:4222', user: 'reader', hasPassword: true, hasAccessKey: true } },
  ]);
  assert.deepEqual(s.connect, { ...DEFAULT_CONNECT, hasAccessKey: true });
  assert.deepEqual(s.model, { source: 'https://git.acme.example/plant/model.git', ref: tag, site: 'werk1', hasToken: true, tokenOrigin: 'https://git.acme.example' });
  assert.equal(s.autoConnect, true);
  assert.equal(s.keychain, true);
  const file1 = JSON.parse(readFileSync(file, 'utf8')) as { model: { tokenOrigin?: string } };
  assert.equal(file1.model.tokenOrigin, 'https://git.acme.example', 'the token is stored with its origin');
});

test('connect: a stored secret fills the empty fields only when the page names its connection, and only for its kind and URL', async () => {
  const file = tmp('connect');
  const broker = fakeBroker();
  const h = createHandlers({ settingsFile: file, crypt: keychain(), connectorFor: broker.connectorFor });
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader', password: 'pw-hub-2', accessKey: 'eyJHUB.2' });
  assert.deepEqual(await h.connect({ kind: 'nats', url: 'tls://hub:4222', user: 'reader', stored: 'Hub' }), { ok: true, url: 'tls://hub:4222' });
  assert.equal(broker.last()?.password, 'pw-hub-2');
  assert.equal(broker.last()?.accessKey, 'eyJHUB.2');
  assert.equal(broker.last()?.user, 'reader');
  await h.connect({ kind: 'nats', url: 'tls://evil.example:4222', user: 'reader', stored: 'Hub' });
  assert.deepEqual([broker.last()?.url, broker.last()?.password, broker.last()?.accessKey], ['tls://evil.example:4222', undefined, undefined], 'another URL: nothing stored is sent');
  await h.connect({ kind: 'mqtt', url: 'tls://hub:4222', stored: 'Hub' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], [undefined, undefined], 'another kind: nothing stored is sent');
  await h.connect({ kind: 'nats', url: 'tls://hub:4222' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], [undefined, undefined], 'no marker: nothing stored is sent');
  await h.connect({ kind: 'nats', url: 'tls://hub:4222', password: 'typed-now', stored: 'Hub' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], ['typed-now', 'eyJHUB.2'], 'a typed secret wins; an empty field takes the stored one');
  await h.connect({ kind: 'nats', url: 'tls://hub:4222', stored: 'nobody' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], [undefined, undefined], 'an unknown name: nothing');
  await h.disconnect();
});

test('the demo key: used for the demo URL only; never stored as the demo key for another URL', async () => {
  const file = tmp('demo');
  const broker = fakeBroker();
  const h = createHandlers({ settingsFile: file, crypt: keychain(), connectorFor: broker.connectorFor });
  await h.saveConnection(DEMO_CONNECTION.name, { kind: 'nats', url: DEMO, accessKey: 'eyJDEMO.2' });
  await h.connect({ kind: 'nats', url: DEMO, stored: DEMO_CONNECTION.name });
  assert.equal(broker.last()?.accessKey, 'eyJDEMO.2');
  await h.connect({ kind: 'nats', url: 'wss://evil.example', stored: DEMO_CONNECTION.name });
  assert.equal(broker.last()?.accessKey, undefined, 'the demo key never goes to another host');
  const r = await h.saveConnection(DEMO_CONNECTION.name, { kind: 'nats', url: 'nats://evil.example:4222', accessKey: 'eyJEVIL' });
  assert.equal(r.ok, false, 'the demo name with another URL is refused');
  await h.connect({ kind: 'nats', url: DEMO, stored: DEMO_CONNECTION.name });
  assert.equal(broker.last()?.accessKey, 'eyJDEMO.2', 'the demo key is still the one given for the demo');
  // a key typed for the demo and a connect that worked keeps it for the next start (UX-AK2), only encrypted
  await h.connect({ kind: 'nats', url: DEMO, accessKey: 'eyJDEMO.3' });
  await h.connect({ kind: 'nats', url: DEMO, stored: DEMO_CONNECTION.name });
  assert.equal(broker.last()?.accessKey, 'eyJDEMO.3');
  await h.connect({ kind: 'nats', url: 'wss://other.example', accessKey: 'eyJOTHER' });
  await h.connect({ kind: 'nats', url: DEMO, stored: DEMO_CONNECTION.name });
  assert.equal(broker.last()?.accessKey, 'eyJDEMO.3', 'a key typed for another broker is never kept as the demo key');
  assert.doesNotMatch(readFileSync(file, 'utf8'), /eyJ/);
  await h.disconnect();
});

test('saveConnection: the marker keeps a stored secret for the same URL; another URL or no marker does not carry it', async () => {
  const file = tmp('save');
  const broker = fakeBroker();
  const h = createHandlers({ settingsFile: file, crypt: keychain(), connectorFor: broker.connectorFor });
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader', password: 'pw-hub-3', accessKey: 'eyJHUB.3' });
  const flags = async (name: string) => (await h.settings()).connections?.find((c) => c.name === name)?.connect;
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader2', stored: 'Hub' });
  assert.deepEqual(await flags('Hub'), { kind: 'nats', url: 'tls://hub:4222', user: 'reader2', hasPassword: true, hasAccessKey: true }, 'saved again with the marker: both kept');
  await h.saveConnection('Hub copy', { kind: 'nats', url: 'tls://hub:4222', stored: 'Hub' });
  await h.connect({ kind: 'nats', url: 'tls://hub:4222', stored: 'Hub copy' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], ['pw-hub-3', 'eyJHUB.3'], 'a copy for the same URL carries them');
  await h.saveConnection('Elsewhere', { kind: 'nats', url: 'tls://elsewhere:4222', stored: 'Hub' });
  assert.deepEqual(await flags('Elsewhere'), { kind: 'nats', url: 'tls://elsewhere:4222' }, 'another URL: nothing carried');
  await h.connect({ kind: 'nats', url: 'tls://elsewhere:4222', stored: 'Elsewhere' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], [undefined, undefined]);
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader', password: 'pw-new' , stored: 'Hub' });
  await h.connect({ kind: 'nats', url: 'tls://hub:4222', stored: 'Hub' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], ['pw-new', 'eyJHUB.3'], 'a typed password replaces, the key stays');
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader' });
  assert.deepEqual(await flags('Hub'), { kind: 'nats', url: 'tls://hub:4222', user: 'reader' }, 'no marker: the stored secrets are forgotten');
  await h.disconnect();
});

test('git token: stored with its origin, sent as { token, tokenOrigin } — to that origin only, never over http', { skip: modelFixtureSkip }, async () => {
  const file = tmp('token');
  const git = modelGit();
  const env = { settingsFile: file, crypt: keychain(), cacheDir: join(file, '..', 'models'), fetchModel: git.fetchModel };
  const h = createHandlers(env);
  const opened = await h.openModel('https://git.acme.example/plant/model.git', 'tok-acme-2');
  assert.deepEqual(git.last(), { token: 'tok-acme-2', tokenOrigin: 'https://git.acme.example' });
  const tag = opened.ok ? opened.tags[0]!.name : '';
  assert.equal((await h.useModel('https://git.acme.example/plant/model.git', tag, 'werk1', 'tok-acme-2')).ok, true);
  // the next start: the page sends no token, only "use the stored one"
  const next = createHandlers(env);
  await next.openModel('https://git.acme.example/plant/other.git', '', true);
  assert.deepEqual(git.last(), { token: 'tok-acme-2', tokenOrigin: 'https://git.acme.example' }, 'the same origin: the stored token');
  await next.openModel('https://evil.example/plant/model.git', '', true);
  assert.deepEqual(git.last(), {}, 'another host: no token');
  await next.openModel('http://git.acme.example/plant/model.git', '', true);
  assert.deepEqual(git.last(), {}, 'http is another origin: no token');
  await next.openModel('https://git.acme.example:8443/plant/model.git', '', true);
  assert.deepEqual(git.last(), {}, 'another port is another origin: no token');
  await next.openModel('https://git.acme.example/plant/model.git');
  assert.deepEqual(git.last(), {}, 'no marker: no token');
  const n = git.asked.length;
  const http = await next.openModel('http://git.acme.example/plant/model.git', 'tok-typed');
  assert.equal(http.ok, false);
  assert.match(http.ok ? '' : http.message, /https/);
  assert.equal(git.asked.length, n, 'a typed token over http: the git is not even asked');
  // useModel with another origin and the marker: no token sent there, the stored one stays bound to its origin
  assert.equal((await next.useModel('https://evil.example/plant/model.git', tag, 'werk1', '', true)).ok, true);
  assert.deepEqual(git.last(), {}, 'useModel at another origin: no token');
  const s = await next.settings();
  assert.deepEqual([s.model?.source, s.model?.hasToken, s.model?.tokenOrigin], ['https://evil.example/plant/model.git', true, 'https://git.acme.example']);
  assert.deepEqual(secretsIn(s, 'tok-acme-2'), []);
  // no token typed and no marker: useModel forgets the stored token
  assert.equal((await next.useModel('https://git.acme.example/plant/model.git', tag, 'werk1')).ok, true);
  assert.equal((await next.settings()).model?.hasToken, undefined);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /tokenEnc/);
});

test('a 0.2.14 profile (token without an origin): bound to the https origin of its model source', { skip: modelFixtureSkip }, async () => {
  const file = tmp('legacy');
  const c = keychain();
  const { writeFileSync } = await import('node:fs');
  writeFileSync(file, JSON.stringify({ model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1', tokenEnc: (await c.encrypt('ghp_legacy')).toString('base64') } }));
  const git = modelGit();
  const h = createHandlers({ settingsFile: file, crypt: c, cacheDir: join(file, '..', 'models'), fetchModel: git.fetchModel });
  assert.deepEqual((await h.settings()).model, { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1', hasToken: true, tokenOrigin: 'https://github.com' });
  await h.openModel('https://github.com/TobiasLante/other', '', true);
  assert.deepEqual(git.last(), { token: 'ghp_legacy', tokenOrigin: 'https://github.com' });
  await h.openModel('https://gitlab.example/x/y', '', true);
  assert.deepEqual(git.last(), {});
});

test('finding 21: without a keychain the page is told, and no write drops a secret already stored', { skip: modelFixtureSkip }, async () => {
  const file = tmp('nokeychain');
  const git = modelGit();
  const broker = fakeBroker();
  const env = (available: boolean) => ({ settingsFile: file, crypt: keychain(available), cacheDir: join(file, '..', 'models'), fetchModel: git.fetchModel, connectorFor: broker.connectorFor });
  const h = createHandlers(env(true));
  await h.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', password: 'pw-hub-4', accessKey: 'eyJHUB.4' });
  await h.saveConnection(DEMO_CONNECTION.name, { kind: 'nats', url: DEMO, accessKey: 'eyJDEMO.4' });
  const opened = await h.openModel('https://git.acme.example/plant/model.git', 'tok-acme-4');
  const tag = opened.ok ? opened.tags[0]!.name : '';
  await h.useModel('https://git.acme.example/plant/model.git', tag, 'werk1', 'tok-acme-4');
  const encOf = () => {
    const j = JSON.parse(readFileSync(file, 'utf8')) as { connections?: { name: string; connect: Record<string, string> }[]; demoAccessKeyEnc?: string; model?: Record<string, string> };
    const hub = j.connections?.find((x) => x.name === 'Hub')?.connect;
    return [hub?.['passwordEnc'], hub?.['accessKeyEnc'], j.demoAccessKeyEnc, j.model?.['tokenEnc']];
  };
  const before = encOf();
  assert.ok(before.every((x) => typeof x === 'string' && x !== ''), 'all four stored');
  // the next start has no keychain (e.g. no Secret Service in this session)
  const blind = createHandlers(env(false));
  const s = await blind.settings();
  assert.equal(s.keychain, false, 'the page is told: secrets are not stored');
  assert.notEqual(s.autoConnect, true, 'no automatic connect with a key that cannot be read');
  await blind.dismissWhatsNew('0.2.15');
  await blind.setUpdateCheck(false);
  assert.deepEqual(await blind.saveConnection('Plant', { kind: 'mqtt', url: 'mqtts://plant:8883', user: 'u', password: 'pw-typed' }), { ok: true, secretsStored: false }, 'saved, and said: without its password');
  await blind.saveConnection('Hub', { kind: 'nats', url: 'tls://hub:4222', user: 'reader', stored: 'Hub' });
  // PIN MOVED 0.2.19 (opt-b3, oracle author, 18.11.2026; owner "hardcode ist VERBOTEN"): a site the model lacks (werk2) is refused now
  // (site-from-model W4) — the write without a keychain names no site, the model's only one is taken; the token must survive it
  assert.equal((await blind.useModel('https://git.acme.example/plant/model.git', tag, '', '', true)).ok, true);
  await blind.deleteConnection('nobody');
  assert.deepEqual(encOf(), before, 'every encrypted field is still there, unchanged');
  const r = await blind.connect({ kind: 'nats', url: 'tls://hub:4222', stored: 'Hub' });
  assert.equal(r.ok, false, 'a stored secret that cannot be read is said, not silently left out');
  assert.match(r.ok ? '' : r.message, /keychain/);
  // the keychain is back: everything decrypts
  const back = createHandlers(env(true));
  await back.connect({ kind: 'nats', url: 'tls://hub:4222', stored: 'Hub' });
  assert.deepEqual([broker.last()?.password, broker.last()?.accessKey], ['pw-hub-4', 'eyJHUB.4']);
  const s2 = await back.settings();
  assert.deepEqual([s2.keychain, s2.autoConnect, s2.model?.site, s2.model?.hasToken], [true, true, 'werk1', true]);
  await back.disconnect();
});
