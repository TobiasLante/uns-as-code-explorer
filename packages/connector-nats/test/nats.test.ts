// UX-P3 oracle: the NATS connector (packages/connector-nats/src/nats.ts) against real NATS servers in Docker (nats:2.10-alpine):
// JetStream with the hub's streams, user + password, TLS with a test CA, and a server without JetStream. Only the TEST publishes
// (with its own client); the connector reads. Payloads are real messages of the hub recording.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'nats';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import { createNatsConnector, connectErrorReason } from '../src/index.ts';

const IMAGE = 'nats:2.10-alpine';
const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const containers: string[] = [];
let certs = '';
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

async function server(...args: string[]): Promise<string> {
  const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', ...(certs ? ['-v', `${certs}:/c:ro`] : []), IMAGE, ...args]);
  containers.push(id);
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50; i++) {
    if (sh('docker', ['logs', id]).includes('Server is ready') || sh('docker', ['logs', id]).includes('Listening for client')) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return `127.0.0.1:${port}`;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 5000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }

let js = '', pw = '', tls = '', plain = '';
before(async () => {
  certs = mkdtempSync(join(tmpdir(), 'ux-nats-tls-'));
  const o = (args: string[]) => sh('openssl', args);
  o(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'ca.key'), '-out', join(certs, 'ca.pem'), '-days', '2', '-subj', '/CN=ux-test-ca']);
  o(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'srv.key'), '-out', join(certs, 'srv.csr'), '-subj', '/CN=localhost']);
  writeFileSync(join(certs, 'ext.cnf'), 'subjectAltName=IP:127.0.0.1,DNS:localhost\n');
  o(['x509', '-req', '-in', join(certs, 'srv.csr'), '-CA', join(certs, 'ca.pem'), '-CAkey', join(certs, 'ca.key'), '-CAcreateserial', '-out', join(certs, 'srv.pem'), '-days', '2', '-extfile', join(certs, 'ext.cnf')]);
  o(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'other.key'), '-out', join(certs, 'other-ca.pem'), '-days', '2', '-subj', '/CN=other-ca']);
  for (const f of readdirSync(certs)) chmodSync(join(certs, f), 0o644);
  [js, pw, tls, plain] = await Promise.all([
    server('-js'), server('--user', 'reader', '--pass', 's3cret'),
    server('--tls', '--tlscert', '/c/srv.pem', '--tlskey', '/c/srv.key'), server(),
  ]);
});
after(() => {
  for (const id of containers) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } }
  rmSync(certs, { recursive: true, force: true });
});

test('JetStream: every recorded message arrives with its bytes, its stream, and a receive time; a subject outside the streams has none', async () => {
  const recs = readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string });
  const { streams } = JSON.parse(readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'streams.json'), 'utf8')) as { streams: { name: string; subjects: string[] }[] };
  const pub = await connect({ servers: js });
  const jsm = await pub.jetstreamManager();
  for (const s of streams) await jsm.streams.add({ name: s.name, subjects: s.subjects });
  const pick = [...new Map(recs.map((r) => [r.stream, r])).values()];
  const sample = streams.flatMap((s) => recs.filter((r) => r.stream === s.name).slice(0, 3));
  assert.ok(new Set(sample.map((r) => r.stream)).size >= 3 && pick.length >= 3, 'messages of at least three streams');

  const c = createNatsConnector();
  assert.equal(c.kind, 'nats');
  await c.connect({ url: `nats://${js}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info().streams.map((s) => s.name).sort(), streams.map((s) => s.name).sort());
  assert.deepEqual(c.info().streams.find((s) => s.name === 'FACTORY_TELEMETRY')?.subjects, streams.find((s) => s.name === 'FACTORY_TELEMETRY')!.subjects);
  assert.equal(c.info().url, `nats://${js}`);
  const t0 = Date.now();
  for (const r of sample) pub.publish(r.subject, Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'));
  pub.publish('outside.any.stream', new TextEncoder().encode('{"v":1}'));
  await pub.flush();
  await until(() => got.length >= sample.length + 1);
  const t1 = Date.now();
  assert.equal(got.filter((m) => m.topic.startsWith('_INBOX.') || m.topic.startsWith('$')).length, 0, 'no internal subjects');
  for (const r of sample) {
    const m = got.find((g) => g.topic === r.subject);
    assert.ok(m, r.subject);
    assert.equal(Buffer.from(m.payload).toString(r.encoding === 'base64' ? 'base64' : 'utf8'), r.data, r.subject);
    assert.equal(m.meta?.['stream'], r.stream, r.subject);
    assert.ok(m.receivedAt >= t0 && m.receivedAt <= t1, r.subject);
  }
  const outside = got.find((g) => g.topic === 'outside.any.stream');
  assert.ok(outside);
  assert.equal(outside.meta?.['stream'], undefined);
  await c.close();
  const before = got.length;
  pub.publish(sample[0]!.subject, new TextEncoder().encode('{}'));
  await pub.flush();
  await wait(300);
  assert.equal(got.length, before, 'nothing after close');
  await c.close();
  await pub.close();
});

test('read only: the connector has no publish, request or subscribe-one method', () => {
  const c = createNatsConnector() as unknown as Record<string, unknown>;
  for (const k of ['publish', 'request', 'subscribe']) assert.equal(typeof c[k], 'undefined', k);
  // 0.2.13 UX-G2: readFilter reads history by a subject filter like the scan does (a consumer created, read, deleted) — it publishes nothing
  // 0.2.14 UX-F2: readLast reads single records (stream info with a subject filter, direct get) — reads too, it publishes nothing
  // PIN MOVED 0.7.2-j J5c (opt-b3, oracle author): historyOf reads the versions of one record subject (a consumer created, read, deleted) — reads only
  // PIN MOVED 0.2.19 F5 (opt-b3, oracle author, 18.11.2026): readNewest reads the newest records under a filter (count probe consumer and a
  // StartSequence reader, both deleted after use, deadline) — reads only
  // PIN MOVED 0.2.22 F18 (opt-b3, 20.11.2026; owner: index „will ich“): readIndex reads the pointers of the index stream (a consumer
  // created, read, deleted) — reads only
  // PIN MOVED 0.2.22 Q (opt-b3, 20.11.2026; owner decision „window questions summed in UNSaC central“): queryWindow asks UNSaC's window
  // query on the FIXED subject unsac.query.window (request/reply, a query, nothing stored) — no generic publish/request (checked above)
  // PIN MOVED 0.2.22 context layer (opt-b3, 21.11.2026, owner „99% nach ISA-95“): queryRecord on the fixed subject unsac.query.record
  // PIN MOVED 0.2.22 Q2 (opt-b3, 20.11.2026, owner's 8D test: signals for D4): querySignals, the same on the fixed subject unsac.query.signals
  // PIN MOVED 0.2.24: queryModel, the same on the fixed subject unsac.query.model (the model over the broker instead of the model git)
  assert.deepEqual(Object.keys(c).filter((k) => typeof c[k] === 'function').sort(), ['close', 'connect', 'historyOf', 'info', 'queryModel', 'queryRecord', 'querySignals', 'queryWindow', 'readFilter', 'readIndex', 'readLast', 'readNewest', 'subscribeAll']);
});

test('user + password: the right ones connect, a wrong one is "auth", none is "auth"', async () => {
  const ok = createNatsConnector();
  await ok.connect({ url: `nats://${pw}`, user: 'reader', password: 's3cret' });
  await ok.close();
  for (const o of [{ user: 'reader', password: 'wrong' }, {}]) {
    const c = createNatsConnector();
    await assert.rejects(c.connect({ url: `nats://${pw}`, ...o }), (e: unknown) => e instanceof ConnectError && e.reason === 'auth');
  }
});

test('unreachable: a closed port and an unknown host', async () => {
  for (const url of ['nats://127.0.0.1:1', 'nats://no-such-host.invalid:4222']) {
    await assert.rejects(createNatsConnector().connect({ url }), (e: unknown) => e instanceof ConnectError && e.reason === 'unreachable', url);
  }
});

test('TLS: the right CA connects; a wrong CA, no CA, and TLS asked of a server without TLS are "tls" — never plain text', async () => {
  const ok = createNatsConnector();
  await ok.connect({ url: `tls://${tls}`, caFile: join(certs, 'ca.pem') });
  await ok.close();
  const bad = async (o: { url: string; caFile?: string }) =>
    assert.rejects(createNatsConnector().connect(o), (e: unknown) => e instanceof ConnectError && e.reason === 'tls', JSON.stringify(o));
  await bad({ url: `tls://${tls}`, caFile: join(certs, 'other-ca.pem') });
  await bad({ url: `tls://${tls}` });
  await bad({ url: `tls://${plain}` });
  await bad({ url: `nats://${plain}`, caFile: join(certs, 'ca.pem') });
});

test('a creds file that cannot be read is "other" and names the file', async () => {
  const f = join(tmpdir(), 'ux-no-such.creds');
  await assert.rejects(createNatsConnector().connect({ url: `nats://${plain}`, credsFile: f }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'other' && e.message.includes(f));
});

test('a server without JetStream: messages arrive without a stream, info lists no streams', async () => {
  const c = createNatsConnector();
  await c.connect({ url: `nats://${plain}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info().streams, []);
  const pub = await connect({ servers: plain });
  pub.publish('factory.werk1.sgm-004.telemetry.mouldTempC', new TextEncoder().encode('{"value":93.3}'));
  await pub.flush();
  await until(() => got.length >= 1);
  assert.equal(got[0]?.topic, 'factory.werk1.sgm-004.telemetry.mouldTempC');
  assert.equal(got[0]?.meta?.['stream'], undefined);
  await c.close();
  await pub.close();
});

test('connectErrorReason maps the codes nats.js and node throw', () => {
  const e = (code: string, message = code) => Object.assign(new Error(message), { code });
  for (const code of ['CONNECTION_REFUSED', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ETIMEDOUT', 'TIMEOUT']) assert.equal(connectErrorReason(e(code)), 'unreachable', code);
  for (const code of ['AUTHORIZATION_VIOLATION', 'AUTHENTICATION_EXPIRED', 'AUTHENTICATION_TIMEOUT']) assert.equal(connectErrorReason(e(code)), 'auth', code);
  for (const code of ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_SSL_WRONG_VERSION_NUMBER']) assert.equal(connectErrorReason(e(code)), 'tls', code);
  assert.equal(connectErrorReason(e('SERVER_OPT_NA', 'tls')), 'tls');
  assert.equal(connectErrorReason(e('SERVER_OPT_NA', 'headers')), 'other');
  assert.equal(connectErrorReason(new Error('no code')), 'other');
  assert.equal(connectErrorReason('a string'), 'other');
});
