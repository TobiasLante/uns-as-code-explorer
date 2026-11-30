// SEC-8 oracle (audit 0.2.14 #8): the Explorer is read only, but its Kafka consumer was made with kafkajs's default
// allowAutoTopicCreation: true — on a broker with auto.create.topics.enable, subscribing to a topic deleted since the listing created
// it again at the customer. The consumer is now made with allowAutoTopicCreation: false (the admin client already is).
// No broker: kafkajs's client is stubbed for this test (admin and consumer), the options the connector makes its consumer with are read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import kafkajs from 'kafkajs';
import type { ConsumerConfig } from 'kafkajs';
import { createKafkaConnector } from '../src/index.ts';

test('the consumer is made with allowAutoTopicCreation false', async () => {
  const proto = kafkajs.Kafka.prototype as unknown as Record<'admin' | 'consumer', unknown>;
  const real = { admin: proto.admin, consumer: proto.consumer };
  const made: ConsumerConfig[] = [];
  proto.admin = () => ({
    connect: async () => undefined,
    disconnect: async () => undefined,
    listTopics: async () => ['orders', '__consumer_offsets'],
    describeConfigs: async () => ({ resources: [] }),
    fetchTopicOffsets: async () => [{ partition: 0, offset: '3', high: '3', low: '0' }],
  });
  proto.consumer = (config: ConsumerConfig) => {
    made.push(config);
    const events = { GROUP_JOIN: 'consumer.group_join' };
    return {
      events,
      connect: async () => undefined,
      disconnect: async () => undefined,
      subscribe: async () => undefined,
      run: async () => undefined,
      seek: () => undefined,
      on: (_e: string, cb: () => void) => { setImmediate(cb); return () => undefined; },
    };
  };
  try {
    const c = createKafkaConnector();
    await c.connect({ url: 'kafka://stand-in:9092' });
    await c.subscribeAll(() => undefined);
    await c.close();
  } finally {
    proto.admin = real.admin;
    proto.consumer = real.consumer;
  }
  assert.equal(made.length, 1, 'one consumer');
  assert.equal(made[0]!.allowAutoTopicCreation, false);
  assert.match(made[0]!.groupId, /^uns-explorer-/, 'its own group, as before');
});
