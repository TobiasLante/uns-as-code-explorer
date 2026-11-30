// UX-P4B oracle: the Kafka connector (packages/connector-kafka/src/kafka.ts) against a real single-node Kafka in Docker
// (apache/kafka:3.9.1, KRaft). Only the TEST produces (its own client); the connector reads. Payloads are recorded hub messages.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { Kafka, logLevel } from 'kafkajs';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import { createKafkaConnector, kafkaErrorReason } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
let id = '', broker = '';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 20000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(50); }
const freePort = () => new Promise<number>((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });

before(async () => {
  const p = await freePort();
  id = execFileSync('docker', ['run', '-d', '--rm', '-p', `127.0.0.1:${p}:${p}`,
    '-e', 'KAFKA_NODE_ID=1', '-e', 'KAFKA_PROCESS_ROLES=broker,controller', '-e', `KAFKA_LISTENERS=PLAINTEXT://0.0.0.0:${p},CONTROLLER://0.0.0.0:9093`,
    '-e', `KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://127.0.0.1:${p}`, '-e', 'KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER',
    '-e', 'KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT', '-e', 'KAFKA_CONTROLLER_QUORUM_VOTERS=1@localhost:9093',
    '-e', 'KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1', '-e', 'KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR=1', '-e', 'KAFKA_TRANSACTION_STATE_LOG_MIN_ISR=1',
    '-e', 'KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS=0', 'apache/kafka:3.9.1'], { encoding: 'utf8' }).trim();
  for (let i = 0; i < 90 && !execFileSync('sh', ['-c', `docker logs ${id} 2>&1`], { encoding: 'utf8' }).includes('Kafka Server started'); i++) await wait(1000);
  broker = `127.0.0.1:${p}`;
});
after(() => { try { execFileSync('docker', ['rm', '-f', id]); } catch { /* gone */ } });

test('recorded payloads arrive on their topics with bytes, key and compaction hints; internal topics are not read', { timeout: 120000 }, async () => {
  const recs = readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string });
  const tel = recs.find((r) => r.stream === 'FACTORY_TELEMETRY' && !/[#]/.test(r.subject))!;
  const biz = recs.find((r) => r.stream === 'BUSINESS')!;
  const kafka = new Kafka({ clientId: 'test', brokers: [broker], logLevel: logLevel.NOTHING });
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({ waitForLeaders: true, topics: [
    { topic: 'telemetry', numPartitions: 1 },
    { topic: 'orders', numPartitions: 1, configEntries: [{ name: 'cleanup.policy', value: 'compact' }] },
  ] });
  const c = createKafkaConnector();
  assert.equal(c.kind, 'kafka');
  await c.connect({ url: `kafka://${broker}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info(), { kind: 'kafka', url: `kafka://${broker}`, streams: [] });
  const prod = kafka.producer();
  await prod.connect();
  const t0 = Date.now();
  await prod.send({ topic: 'telemetry', messages: [{ value: Buffer.from(tel.data, 'utf8') }] });
  await prod.send({ topic: 'orders', messages: [{ key: 'CO-1', value: Buffer.from(biz.data, 'utf8') }] });
  await until(() => got.length >= 2);
  const a = got.find((m) => m.topic === 'telemetry')!, b = got.find((m) => m.topic === 'orders')!;
  assert.ok(a && b, JSON.stringify(got.map((m) => m.topic)));
  assert.equal(Buffer.from(a.payload).toString('utf8'), tel.data);
  assert.equal(Buffer.from(b.payload).toString('utf8'), biz.data);
  assert.deepEqual(a.meta, { key: 'false', compacted: 'false' });
  assert.deepEqual(b.meta, { key: 'true', compacted: 'true' });
  assert.ok(a.receivedAt >= t0 && a.receivedAt <= Date.now());
  assert.ok(got.every((m) => !m.topic.startsWith('__')), 'no internal topics');
  await c.close();
  const n = got.length;
  await prod.send({ topic: 'telemetry', messages: [{ value: 'after' }] });
  await wait(1500);
  assert.equal(got.length, n, 'nothing after close');
  await c.close();
  // the connector never commits offsets: its group has none
  const groups = (await admin.listGroups()).groups.map((g) => g.groupId).filter((g) => g.startsWith('uns-explorer-'));
  for (const g of groups) {
    const offs = await admin.fetchOffsets({ groupId: g, topics: ['telemetry', 'orders'] });
    assert.ok(offs.every((t) => t.partitions.every((p) => p.offset === '-1')), `no committed offset in ${g}`);
  }
  await prod.disconnect(); await admin.disconnect();
});

test('read only: exactly the four methods', () => {
  const c = createKafkaConnector() as unknown as Record<string, unknown>;
  assert.deepEqual(Object.keys(c).filter((k) => typeof c[k] === 'function').sort(), ['close', 'connect', 'info', 'subscribeAll']);
});

test('unreachable: a closed port and an unknown host; a creds file is a NATS thing', { timeout: 60000 }, async () => {
  for (const url of ['kafka://127.0.0.1:1', 'kafka://no-such-host.invalid:9092']) {
    await assert.rejects(createKafkaConnector().connect({ url }), (e: unknown) => e instanceof ConnectError && e.reason === 'unreachable', url);
  }
  await assert.rejects(createKafkaConnector().connect({ url: `kafka://${broker}`, credsFile: '/x.creds' }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'other' && e.message === 'a creds file is for NATS, not Kafka');
});

test('kafkaErrorReason: by name, then by the text of the message', () => {
  const e = (name: string, message: string) => Object.assign(new Error(message), { name });
  assert.equal(kafkaErrorReason(e('KafkaJSNumberOfRetriesExceeded', 'Connection error: connect ECONNREFUSED 127.0.0.1:1')), 'unreachable');
  assert.equal(kafkaErrorReason(e('KafkaJSConnectionError', 'Connection error: getaddrinfo ENOTFOUND x')), 'unreachable');
  for (const w of ['EAI_AGAIN', 'EHOSTUNREACH', 'ETIMEDOUT', 'Connection timeout']) assert.equal(kafkaErrorReason(e('KafkaJSConnectionError', `x ${w} y`)), 'unreachable', w);
  assert.equal(kafkaErrorReason(e('KafkaJSSASLAuthenticationError', 'SASL PLAIN authentication failed')), 'auth');
  assert.equal(kafkaErrorReason(e('KafkaJSConnectionError', 'self-signed certificate in certificate chain')), 'tls');
  assert.equal(kafkaErrorReason(e('KafkaJSConnectionError', 'unable to verify the first certificate')), 'tls');
  assert.equal(kafkaErrorReason(e('KafkaJSError', 'something else')), 'other');
  assert.equal(kafkaErrorReason('text'), 'other');
});
