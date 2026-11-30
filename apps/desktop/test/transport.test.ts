// Finding 17 oracle, UI part (security audit 0.2.14): a login inside a broker URL (user:pass@host, token@host) was stored and shown as
// plain text — it is refused with a clear message (the fields are for it), and an old saved one is shown without it; credentials
// over a connection without TLS (nats://, ws://, mqtt://, kafka:// without a CA file) get a one-line warning.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConnectOptions, Connector } from '@uns-explorer/connector-api';
import { createHandlers } from '../src/main/handlers.ts';
import { clearTransport, clearTransportWarning, stripLogin, urlHasLogin } from '../src/main/url-policy.ts';

test('urlHasLogin: user:pass@ or token@ in the address part of any server of the URL', () => {
  for (const u of ['nats://user:pw@host:4222', 'nats://token@host:4222', 'mqtt://u:p@h:1883', 'wss://u:p@nats-demo.uns-as-code.com', 'tls://u@h:4222',
    'kafka://u:p@h1:9092,h2:9092', 'kafka://h1:9092,u:p@h2:9092', 'nats://a:4222, nats://u:p@b:4222', 'u:p@host:4222', ' nats://u:p@h ']) assert.equal(urlHasLogin(u), true, u);
  for (const u of ['nats://host:4222', 'tls://h:4222', 'wss://nats-demo.uns-as-code.com', 'nats://a:4222,nats://b:4222', 'mqtt://host/path@x', 'wss://h/mqtt?x=a@b', 'host:4222', '']) assert.equal(urlHasLogin(u), false, u);
});

test('stripLogin: the URL without its login, each server of a list', () => {
  assert.equal(stripLogin('nats://user:pw@host:4222'), 'nats://host:4222');
  assert.equal(stripLogin('kafka://u:p@h1:9092,v:q@h2:9092'), 'kafka://h1:9092,h2:9092');
  assert.equal(stripLogin('u:p@host:4222'), 'host:4222');
  assert.equal(stripLogin('wss://a:b@c@host/x@y'), 'wss://host/x@y', 'the host is after the last @ of the address part');
  assert.equal(stripLogin('tls://host:4222'), 'tls://host:4222');
});

test('clearTransport: what each connector sends without TLS', () => {
  const clear: [string, string, boolean][] = [
    ['nats', 'nats://h:4222', false], ['nats', 'h:4222', false], ['nats', 'ws://h', false], ['nats', 'ws://h', true], ['nats', 'nats://a:4222,nats://b:4222', false],
    ['mqtt', 'mqtt://h:1883', false], ['mqtt', 'tcp://h:1883', false], ['mqtt', 'ws://h/mqtt', false], ['mqtt', 'ws://h/mqtt', true],
    ['kafka', 'kafka://h:9092', false], ['kafka', 'h:9092', false], ['kafka', 'kafka://h1:9092,h2:9092', false],
  ];
  for (const [kind, url, ca] of clear) assert.equal(clearTransport(kind as 'nats', url, ca), true, `${kind} ${url} ca=${ca}`);
  const tls: [string, string, boolean][] = [
    ['nats', 'tls://h:4222', false], ['nats', 'wss://nats-demo.uns-as-code.com', false], ['nats', 'nats://h:4222', true], ['nats', 'h:4222', true],
    ['mqtt', 'mqtts://h:8883', false], ['mqtt', 'ssl://h:8883', false], ['mqtt', 'tls://h:8883', false], ['mqtt', 'wss://h/mqtt', false], ['mqtt', 'mqtt://h:1883', true], ['mqtt', 'tcp://h:1883', true],
    ['kafka', 'kafka+ssl://h:9093', false], ['kafka', 'kafka://h:9093', true],
  ];
  for (const [kind, url, ca] of tls) assert.equal(clearTransport(kind as 'nats', url, ca), false, `${kind} ${url} ca=${ca}`);
});

test('clearTransportWarning: one line, only when a password or key would go over a clear transport', () => {
  const w = clearTransportWarning({ kind: 'nats', url: 'nats://plant:4222', credentials: true });
  assert.ok(w !== undefined && !w.includes('\n') && /unencrypted/i.test(w) && /tls:\/\//.test(w), w);
  assert.match(clearTransportWarning({ kind: 'mqtt', url: 'mqtt://plant:1883', credentials: true }) ?? '', /mqtts:\/\//);
  assert.match(clearTransportWarning({ kind: 'kafka', url: 'kafka://plant:9092', credentials: true }) ?? '', /kafka\+ssl:\/\//);
  assert.match(clearTransportWarning({ kind: 'nats', url: 'ws://plant', caFile: true, credentials: true }) ?? '', /wss:\/\//, 'a CA file does not make ws:// secure');
  assert.equal(clearTransportWarning({ kind: 'nats', url: 'nats://plant:4222', credentials: false }), undefined, 'no credentials: nothing to warn about');
  assert.equal(clearTransportWarning({ kind: 'nats', url: 'tls://plant:4222', credentials: true }), undefined);
  assert.equal(clearTransportWarning({ kind: 'mqtt', url: 'mqtt://plant:1883', caFile: true, credentials: true }), undefined);
});

test('handlers: a URL with a login is refused (connect, saveConnection, model); an old saved one is shown without it', async () => {
  const seen: ConnectOptions[] = [];
  const connectorFor = (kind: 'nats' | 'mqtt' | 'kafka'): Connector => ({ kind, async connect(o) { seen.push(o); }, async subscribeAll() { /* none */ }, info: () => ({ kind, url: '', streams: [] }), async close() { /* closed */ } });
  const file = join(mkdtempSync(join(tmpdir(), 'ux-login-url-')), 'settings.json');
  const crypt = { available: async () => true, encrypt: async (t: string) => Buffer.from(t).reverse(), decrypt: async (b: Buffer) => Buffer.from(b).reverse().toString() };
  const asked: string[] = [];
  const h = createHandlers({ settingsFile: file, crypt, connectorFor, cacheDir: join(file, '..', 'models'), fetchModel: async (src) => { asked.push(src.cloneUrl); throw new Error('not here'); } });
  const r = await h.connect({ kind: 'nats', url: 'nats://reader:pw-in-url@plant:4222' });
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.message, /user and password|fields/i);
  assert.equal(seen.length, 0, 'the broker is not asked');
  const s = await h.saveConnection('Plant', { kind: 'mqtt', url: 'mqtt://reader:pw-in-url@plant:1883' });
  assert.equal(s.ok, false);
  assert.doesNotMatch(JSON.stringify(await h.settings()), /pw-in-url/);
  const m = await h.openModel('https://x-access-token:ghp_inUrl@git.acme.example/plant/model.git');
  assert.equal(m.ok, false);
  assert.match(m.ok ? '' : m.message, /token/i);
  assert.deepEqual(asked, [], 'the git is not asked');
  // a file of an older version: a saved connection and a model source with a login in the URL — shown without it
  writeFileSync(file, JSON.stringify({ connections: [{ name: 'Old', connect: { kind: 'nats', url: 'nats://reader:pw-old@plant:4222' } }], model: { source: 'https://u:ghp_old@git.acme.example/m.git', ref: 'main' } }));
  const st = await h.settings();
  assert.doesNotMatch(JSON.stringify(st), /pw-old|ghp_old/);
  assert.equal(st.connections?.find((c) => c.name === 'Old')?.connect.url, 'nats://plant:4222');
  assert.equal(st.model?.source, 'https://git.acme.example/m.git');
});
