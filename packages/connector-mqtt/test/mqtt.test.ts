// UX-P4A oracle: the MQTT connector (packages/connector-mqtt/src/mqtt.ts) against real Mosquitto brokers in Docker
// (eclipse-mosquitto:2.0): anonymous, user + password, TLS with a test CA. Only the TEST publishes; the connector reads.
// Payloads are real messages of the hub recording, on the MQTT topics the model's routes declare.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mqtt from 'mqtt';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import { createMqttConnector, mqttErrorReason } from '../src/index.ts';

const IMAGE = 'eclipse-mosquitto:2.0';
const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const containers: string[] = [];
let certs = '';
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 5000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }

async function broker(port: number, script: string): Promise<string> {
  const id = sh('docker', ['run', '-d', '--rm', '-p', `127.0.0.1::${port}`, '-v', `${certs}:/c:ro`, IMAGE, 'sh', '-c', script]);
  containers.push(id);
  const hostPort = sh('docker', ['port', id, String(port)]).split('\n')[0]!.split(':').at(-1)!;
  // mosquitto logs to stderr
  for (let i = 0; i < 50 && !sh('sh', ['-c', `docker logs ${id} 2>&1`]).includes('running'); i++) await wait(100);
  return `127.0.0.1:${hostPort}`;
}

let open = '', pw = '', tls = '';
before(async () => {
  certs = mkdtempSync(join(tmpdir(), 'ux-mqtt-tls-'));
  const o = (args: string[]) => sh('openssl', args);
  o(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'ca.key'), '-out', join(certs, 'ca.pem'), '-days', '2', '-subj', '/CN=ux-test-ca']);
  o(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'srv.key'), '-out', join(certs, 'srv.csr'), '-subj', '/CN=localhost']);
  writeFileSync(join(certs, 'ext.cnf'), 'subjectAltName=IP:127.0.0.1,DNS:localhost\n');
  o(['x509', '-req', '-in', join(certs, 'srv.csr'), '-CA', join(certs, 'ca.pem'), '-CAkey', join(certs, 'ca.key'), '-CAcreateserial', '-out', join(certs, 'srv.pem'), '-days', '2', '-extfile', join(certs, 'ext.cnf')]);
  o(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'other.key'), '-out', join(certs, 'other-ca.pem'), '-days', '2', '-subj', '/CN=other-ca']);
  writeFileSync(join(certs, 'pw.conf'), 'listener 1883\nallow_anonymous false\npassword_file /tmp/passwd\n');
  writeFileSync(join(certs, 'tls.conf'), 'listener 8883\nallow_anonymous true\ncafile /c/ca.pem\ncertfile /c/srv.pem\nkeyfile /c/srv.key\n');
  for (const f of readdirSync(certs)) chmodSync(join(certs, f), 0o644);
  chmodSync(certs, 0o755); // the broker runs as user mosquitto, not root
  [open, pw, tls] = await Promise.all([
    broker(1883, 'exec mosquitto -c /mosquitto-no-auth.conf'),
    broker(1883, 'touch /tmp/passwd && chmod 0700 /tmp/passwd && mosquitto_passwd -b /tmp/passwd reader s3cret && chown mosquitto:mosquitto /tmp/passwd && exec mosquitto -c /c/pw.conf'),
    broker(8883, 'exec mosquitto -c /c/tls.conf'),
  ]);
});
after(() => {
  for (const id of containers) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } }
  rmSync(certs, { recursive: true, force: true });
});

test('every recorded payload arrives on its MQTT topic with its bytes, qos and retain flag, and a receive time', async () => {
  const recs = readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l) as { subject: string; data: string; encoding: string })
    // '#' and '+' are MQTT wildcards and illegal in a topic name (the recording has hotrunnerTempC#0 …): only plain names here
    .filter((r) => r.subject.startsWith('factory.') && !/[#+]/.test(r.subject));
  const sample = [...new Map(recs.map((r) => [r.subject.split('.')[3], r])).values()].slice(0, 2);
  assert.equal(sample.length, 2, 'one telemetry and one event message');
  const topic = (s: string) => s.split('.').join('/');
  const bytes = (r: { data: string; encoding: string }) => Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8');
  const pub = await mqtt.connectAsync(`mqtt://${open}`, { reconnectPeriod: 0 });
  await pub.publishAsync('factory/werk1/sgm-004/event/status', '{"value":"RUNNING"}', { qos: 1, retain: true });

  const c = createMqttConnector();
  assert.equal(c.kind, 'mqtt');
  await c.connect({ url: `mqtt://${open}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info(), { kind: 'mqtt', url: `mqtt://${open}`, streams: [] });
  await until(() => got.some((m) => m.topic === 'factory/werk1/sgm-004/event/status'));
  const retained = got.find((m) => m.topic === 'factory/werk1/sgm-004/event/status')!;
  assert.deepEqual(retained.meta, { qos: '1', retained: 'true' });
  const t0 = Date.now();
  await pub.publishAsync(topic(sample[0]!.subject), bytes(sample[0]!), { qos: 0 });
  await pub.publishAsync(topic(sample[1]!.subject), bytes(sample[1]!), { qos: 2 });
  await until(() => got.length >= 3);
  const t1 = Date.now();
  for (const [r, qos] of [[sample[0]!, '0'], [sample[1]!, '2']] as const) {
    const m = got.find((g) => g.topic === topic(r.subject));
    assert.ok(m, r.subject);
    assert.equal(Buffer.from(m.payload).toString(r.encoding === 'base64' ? 'base64' : 'utf8'), r.data);
    assert.deepEqual(m.meta, { qos, retained: 'false' }, r.subject);
    assert.ok(m.receivedAt >= t0 && m.receivedAt <= t1);
  }
  await c.close();
  const n = got.length;
  await pub.publishAsync('factory/werk1/sgm-004/event/x', 'after', { qos: 0 });
  await wait(300);
  assert.equal(got.length, n, 'nothing after close');
  await c.close();
  await pub.publishAsync('factory/werk1/sgm-004/event/status', '', { qos: 1, retain: true });
  await pub.endAsync();
});

test('read only: no publish, subscribe or end method', () => {
  const c = createMqttConnector() as unknown as Record<string, unknown>;
  assert.deepEqual(Object.keys(c).filter((k) => typeof c[k] === 'function').sort(), ['close', 'connect', 'info', 'subscribeAll']);
});

test('user + password: right connects; wrong and none are "auth"', async () => {
  const ok = createMqttConnector();
  await ok.connect({ url: `mqtt://${pw}`, user: 'reader', password: 's3cret' });
  await ok.close();
  for (const o of [{ user: 'reader', password: 'wrong' }, {}]) {
    await assert.rejects(createMqttConnector().connect({ url: `mqtt://${pw}`, ...o }), (e: unknown) => e instanceof ConnectError && e.reason === 'auth', JSON.stringify(o));
  }
});

test('unreachable: a closed port and an unknown host', async () => {
  for (const url of ['mqtt://127.0.0.1:1', 'mqtt://no-such-host.invalid:1883']) {
    await assert.rejects(createMqttConnector().connect({ url }), (e: unknown) => e instanceof ConnectError && e.reason === 'unreachable', url);
  }
});

test('TLS: the right CA connects (mqtts:// and mqtt:// with a CA); a wrong CA, no CA and TLS to a plain broker are "tls"', async () => {
  for (const url of [`mqtts://${tls}`, `mqtt://${tls}`]) {
    const ok = createMqttConnector();
    await ok.connect({ url, caFile: join(certs, 'ca.pem') });
    await ok.close();
  }
  const bad = async (o: { url: string; caFile?: string }) =>
    assert.rejects(createMqttConnector().connect(o), (e: unknown) => e instanceof ConnectError && e.reason === 'tls', JSON.stringify(o));
  await bad({ url: `mqtts://${tls}`, caFile: join(certs, 'other-ca.pem') });
  await bad({ url: `mqtts://${tls}` });
  await bad({ url: `mqtts://${open}` });
});

test('a creds file is a NATS thing: "other", saying so; an unreadable CA file is "other" and names it', async () => {
  await assert.rejects(createMqttConnector().connect({ url: `mqtt://${open}`, credsFile: '/x.creds' }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'other' && e.message === 'a creds file is for NATS, not MQTT');
  const f = join(tmpdir(), 'ux-no-such-ca.pem');
  await assert.rejects(createMqttConnector().connect({ url: `mqtts://${tls}`, caFile: f }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'other' && e.message.includes(f));
});

test('mqttErrorReason maps what mqtt.js and node throw', () => {
  const e = (code: string | number, message = String(code)) => Object.assign(new Error(message), { code });
  for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ETIMEDOUT']) assert.equal(mqttErrorReason(e(code)), 'unreachable', code);
  for (const code of [4, 5, 134, 135]) assert.equal(mqttErrorReason(e(code)), 'auth', String(code));
  for (const code of [3, 133, 136]) assert.equal(mqttErrorReason(e(code)), 'other', String(code));
  for (const code of ['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_SSL_WRONG_VERSION_NUMBER']) assert.equal(mqttErrorReason(e(code)), 'tls', code);
  assert.equal(mqttErrorReason(e('ECONNRESET', 'Client network socket disconnected before secure TLS connection was established')), 'tls');
  assert.equal(mqttErrorReason(e('ECONNRESET', 'socket hang up')), 'other');
  assert.equal(mqttErrorReason(new Error('connack timeout')), 'unreachable', 'mqtt.js: no CONNACK within connectTimeout');
  assert.equal(mqttErrorReason(new Error('x')), 'other');
  assert.equal(mqttErrorReason(42), 'other');
});
