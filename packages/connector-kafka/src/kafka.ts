import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import kafkajs from 'kafkajs';
import type { Admin, Consumer, Kafka as KafkaClient, KafkaConfig } from 'kafkajs';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import type { ConnectFailure, ConnectOptions, Connector, ConnectorInfo } from '@uns-explorer/connector-api';

const { Kafka, logLevel, ConfigResourceTypes } = kafkajs;

export function kafkaErrorReason(e: unknown): ConnectFailure {
  if (!(e instanceof Error)) return 'other';
  if (e.name === 'KafkaJSSASLAuthenticationError') return 'auth';
  if (/certificate|SSL|TLS/.test(e.message)) return 'tls';
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ETIMEDOUT|Connection timeout/.test(e.message)) return 'unreachable';
  return 'other';
}

export function createKafkaConnector(): Connector {
  let kafka: KafkaClient | undefined;
  let admin: Admin | undefined;
  let consumer: Consumer | undefined;
  let url = '';
  let config: KafkaConfig;

  return {
    kind: 'kafka',
    async connect(opts: ConnectOptions): Promise<void> {
      url = opts.url;
      if (opts.credsFile !== undefined) throw new ConnectError('other', 'a creds file is for NATS, not Kafka');
      const brokers = opts.url.replace(/^[a-z+]+:\/\//, '').split(',');
      const cfg: KafkaConfig = { clientId: 'uns-as-code-explorer', brokers, retry: { retries: 0 }, connectionTimeout: 5000, logLevel: logLevel.NOTHING };
      if (opts.caFile !== undefined) {
        try { cfg.ssl = { ca: [readFileSync(opts.caFile, 'utf8')] }; }
        catch (e) { throw new ConnectError('other', 'cannot read ' + opts.caFile + ': ' + (e as Error).message); }
      } else if (opts.url.startsWith('kafka+ssl://')) {
        cfg.ssl = true;
      }
      if (opts.user !== undefined && opts.password !== undefined) cfg.sasl = { mechanism: 'plain', username: opts.user, password: opts.password };
      config = cfg;
      kafka = new Kafka(cfg);
      admin = kafka.admin();
      try { await admin.connect(); }
      catch (e) { admin = undefined; throw new ConnectError(kafkaErrorReason(e), (e as Error).message); }
    },
    async subscribeAll(onMessage: (m: Message) => void): Promise<void> {
      if (admin === undefined) return;
      const topics = (await admin.listTopics()).filter((t) => !t.startsWith('__'));
      const compacted = new Set<string>();
      if (topics.length > 0) {
        const res = await admin.describeConfigs({ includeSynonyms: false, resources: topics.map((name) => ({ type: ConfigResourceTypes.TOPIC, name, configNames: ['cleanup.policy'] })) });
        for (const r of res.resources) {
          if (r.configEntries.some((c) => c.configName === 'cleanup.policy' && (c.configValue ?? '').includes('compact'))) {
            compacted.add(r.resourceName);
          }
        }
      }
      const marks: { topic: string; partition: number; offset: string }[] = [];
      for (const topic of topics) for (const o of await admin.fetchTopicOffsets(topic)) marks.push({ topic, partition: o.partition, offset: o.high });
      // SEC-8 (audit 0.2.14 #8): read only — kafkajs makes a consumer with allowAutoTopicCreation true: on a broker with
      // auto.create.topics.enable, a topic deleted since the listing was created again by the subscribe
      consumer = new Kafka({ ...config, retry: { retries: 5 } }).consumer({ groupId: 'uns-explorer-' + randomUUID(), allowAutoTopicCreation: false });
      await consumer.connect();
      if (topics.length > 0) await consumer.subscribe({ topics, fromBeginning: false });
      const me = consumer;
      const joined = new Promise<void>((res) => { const off = me.on(me.events.GROUP_JOIN, () => { off(); res(); }); });
      await consumer.run({ autoCommit: false, eachMessage: async ({ topic, message }) => {
        if (consumer !== me) return;
        onMessage({ topic, payload: message.value ?? new Uint8Array(), receivedAt: Date.now(), meta: { key: String(message.key !== null), compacted: String(compacted.has(topic)) } });
      }});
      await Promise.race([joined, new Promise<void>((r) => setTimeout(r, 30000))]);
      if (consumer === me && marks.length > 0) {
        for (const mark of marks) consumer.seek(mark);
      }
    },
    info(): ConnectorInfo {
      return { kind: 'kafka', url, streams: [] };
    },
    async close(): Promise<void> {
      const c = consumer, a = admin;
      consumer = undefined; admin = undefined; kafka = undefined;
      if (c !== undefined) await c.disconnect();
      if (a !== undefined) await a.disconnect();
    },
  };
}
