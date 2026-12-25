// The scan starts with the broker's stream list. A list that fails once (the connection is cut, the broker answers too late or is not ready
// for a moment) says nothing about what the broker holds: taken as "no streams", the scan ended as done with nothing read, and a full
// plant looked empty but for its live values. The server here is a plain TCP server that speaks as much NATS as the scan needs, so which
// request fails, and how, is certain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import type { Connector } from '@uns-explorer/connector-api';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

const STREAM = 'PLANT', HELD = ['plant.a', 'plant.b', 'plant.c'];
const HELD_STREAM = {
  config: { name: STREAM, subjects: ['plant.>'], allow_direct: true },
  state: { messages: HELD.length, bytes: 1, first_seq: 1, last_seq: HELD.length, num_subjects: HELD.length, consumer_count: 0 },
};
/** what the server does with one request for the stream list */
type Answer = 'list' | 'empty' | 'cut' | 'silent' | 'not ready' | 'refused' | 'no account';
interface Broker { url: string; lists: () => number; live: (subject: string) => void }

const matches = (filter: string, subject: string): boolean => {
  const f = filter.split('.'), s = subject.split('.');
  return f.every((t, i) => t === '>' ? s.length > i : i < s.length && (t === '*' || t === s[i])) && (f.at(-1) === '>' || f.length === s.length);
};

/** a broker with one stream of three subjects; `answer` decides on each request for the stream list (numbered from 1) */
async function withBroker(answer: (request: number) => Answer, run: (b: Broker) => Promise<void>): Promise<void> {
  const subs = new Map<Socket, Map<string, string>>();
  let lists = 0;
  const send = (subject: string, data: string, reply = ''): void => {
    for (const [s, own] of subs) for (const [sid, filter] of own) if (matches(filter, subject)) s.write(`MSG ${subject} ${sid} ${reply === '' ? '' : `${reply} `}${Buffer.byteLength(data)}\r\n${data}\r\n`);
  };
  const list = (s: Socket, subject: string, reply: string): void => {
    const a = answer(++lists);
    const type = 'io.nats.jetstream.api.v1.stream_list_response';
    if (a === 'cut') s.destroy();
    else if (a === 'refused') s.write(`-ERR 'Permissions Violation for Publish to "${subject}"'\r\n`);
    else if (a === 'not ready') send(reply, JSON.stringify({ type, error: { code: 503, err_code: 10008, description: 'JetStream system temporarily unavailable' } }));
    else if (a === 'no account') send(reply, JSON.stringify({ type, error: { code: 503, err_code: 10039, description: 'JetStream not enabled for account' } }));
    else if (a === 'empty') send(reply, JSON.stringify({ type, total: 0, offset: 0, limit: 256, streams: [] }));
    else if (a === 'list') send(reply, JSON.stringify({ type, total: 1, offset: 0, limit: 256, streams: [HELD_STREAM] }));
  };
  const request = (s: Socket, subject: string, reply: string, data: string): void => {
    const op = subject.replace('$JS.API.', '');
    if (op === 'INFO') send(reply, JSON.stringify({ type: 'io.nats.jetstream.api.v1.account_info_response', streams: 1, consumers: 0, limits: {}, api: {} }));
    else if (op === 'STREAM.LIST') list(s, subject, reply);
    else if (op === `STREAM.INFO.${STREAM}`) send(reply, JSON.stringify({ type: 'io.nats.jetstream.api.v1.stream_info_response', ...HELD_STREAM }));
    else if (op.startsWith('CONSUMER.CREATE.')) {
      const { config } = JSON.parse(data) as { config: { name?: string } };
      send(reply, JSON.stringify({ type: 'io.nats.jetstream.api.v1.consumer_create_response', stream_name: STREAM, name: config.name ?? op.split('.')[3], config, delivered: { consumer_seq: 0, stream_seq: 0 }, ack_floor: { consumer_seq: 0, stream_seq: 0 }, num_pending: HELD.length }));
    } else if (op.startsWith('CONSUMER.MSG.NEXT.')) {
      HELD.forEach((h, i) => {
        const own = [...subs.get(s)!].find(([, filter]) => matches(filter, reply))!;
        const ack = `$JS.ACK.${STREAM}.${op.split('.')[4]}.1.${i + 1}.${i + 1}.1700000000000000000.${HELD.length - 1 - i}`;
        s.write(`MSG ${h} ${own[0]} ${ack} 2\r\n{}\r\n`);
      });
    } else if (op.startsWith('CONSUMER.DELETE.')) send(reply, JSON.stringify({ type: 'io.nats.jetstream.api.v1.consumer_delete_response', success: true }));
  };
  const srv = createServer((s) => {
    subs.set(s, new Map());
    s.on('error', () => undefined);
    s.on('close', () => subs.delete(s));
    s.write(`INFO ${JSON.stringify({ server_id: 'x', version: '2.10.0', proto: 1, headers: true, jetstream: true, max_payload: 1048576 })}\r\n`);
    let buf = '';
    s.on('data', (d) => {
      buf += d.toString('latin1');
      for (let eol = buf.indexOf('\r\n'); eol >= 0; eol = buf.indexOf('\r\n')) {
        const [op, ...args] = buf.slice(0, eol).split(' ');
        let end = eol + 2;
        if (op === 'PUB') {
          const size = Number(args.at(-1));
          if (buf.length < end + size + 2) return;
          const data = buf.slice(end, end + size);
          end += size + 2;
          if (args.length === 3) request(s, args[0]!, args[1]!, data);
        } else if (op === 'SUB') subs.get(s)?.set(args.at(-1)!, args[0]!);
        else if (op === 'UNSUB' && args.length === 1) subs.get(s)?.delete(args[0]!);
        else if (op === 'PING') s.write('PONG\r\n');
        buf = buf.slice(end);
      }
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try {
    await run({ url: `nats://127.0.0.1:${(srv.address() as AddressInfo).port}`, lists: () => lists, live: (subject) => send(subject, '{}') });
  } finally { for (const s of subs.keys()) s.destroy(); srv.close(); }
}

/** connects and scans; the pause between two tries is short here */
async function scanned(b: Broker, run: (c: Connector, got: Message[]) => Promise<void> | void): Promise<void> {
  const c = createNatsConnector({ listRetryMs: 10 } as Parameters<typeof createNatsConnector>[0]);
  try {
    await c.connect({ url: b.url });
    const got: Message[] = [];
    await c.subscribeAll((m) => { got.push(m); });
    assert.equal(c.info().scan?.state, 'done');
    await run(c, got);
  } finally { await c.close(); }
}
const history = (got: Message[]): string[] => got.filter((m) => m.meta?.['history'] === 'true').map((m) => m.topic).sort();
const liveArrives = async (b: Broker, got: Message[]): Promise<void> => {
  b.live('plant.live');
  for (let i = 0; i < 100 && !got.some((m) => m.topic === 'plant.live'); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(got.some((m) => m.topic === 'plant.live'), 'live values arrive');
};

const FAILURES: [Answer, string][] = [['cut', 'the connection is cut'], ['silent', 'no answer in time'], ['not ready', 'the broker is not ready for a moment']];
for (const [failure, what] of FAILURES) {
  test(`the stream list fails once (${what}): it is asked for again and what the broker holds is read`, async () => {
    await withBroker((n) => (n === 1 ? failure : 'list'), async (b) => scanned(b, (c, got) => {
      assert.deepEqual(history(got), HELD, 'every subject the stream holds, once');
      assert.deepEqual(c.info().streams.map((s) => s.name), [STREAM]);
      assert.deepEqual(c.info().scan, { state: 'done', streams: 1, done: 1, read: HELD.length });
    }));
  });
}

test('TWIN: a list that answers is asked for once', async () => {
  await withBroker(() => 'list', async (b) => scanned(b, (_c, got) => {
    assert.deepEqual(history(got), HELD);
    assert.equal(b.lists(), 1);
  }));
});

test('TWIN: a broker that holds no streams is believed at once', async () => {
  await withBroker(() => 'empty', async (b) => scanned(b, async (c, got) => {
    assert.equal(b.lists(), 1);
    assert.deepEqual(c.info().streams, []);
    await liveArrives(b, got);
  }));
});

for (const [refusal, what] of [['refused', 'may not list the streams'], ['no account', 'has an account without JetStream']] as [Answer, string][]) {
  test(`TWIN: a login that ${what} is not asked again`, async () => {
    await withBroker(() => refusal, async (b) => scanned(b, async (_c, got) => {
      assert.equal(b.lists(), 1);
      await liveArrives(b, got);
    }));
  });
}

test('TWIN: a list that never comes ends the scan after a few tries, and the live values go on', async () => {
  await withBroker(() => 'not ready', async (b) => scanned(b, async (_c, got) => {
    assert.ok(b.lists() > 1 && b.lists() <= 5, `${b.lists()} requests`);
    await liveArrives(b, got);
  }));
});
