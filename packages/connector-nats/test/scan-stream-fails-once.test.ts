// After the stream list the scan reads each stream. A request of that part that fails once (the connection is cut, the broker answers too
// late or is not ready for a moment) says nothing about the stream: given up at once, the scan ended as done without the stream, and a full
// plant showed little more than its live values. The server here is a plain TCP server that speaks as much NATS as the scan needs, so which
// request fails, and how, is certain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import type { ConnectorInfo } from '@uns-explorer/connector-api';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

// the limit makes SMALL a stream read in one go and BIG one that is sampled and read kind by kind: the newest two of each of its three kinds
const LIMIT = 6, SHARE = 2;
const HELD: Record<string, string[]> = {
  SMALL: ['small.a', 'small.b', 'small.c'],
  BIG: ['order', 'lot', 'quant'].flatMap((kind) => [1, 2, 3].map((i) => `big.${kind}.${i}`)),
};
const OF_BIG = HELD['BIG']!.filter((x) => !x.endsWith('.1')).sort();

/** how a request fails; 'cut midway' (a read only): the first message is delivered, then the connection is cut */
type Failure = 'cut' | 'silent' | 'not ready' | 'refused' | 'cut midway';
type Op = 'create' | 'read' | 'get';
/** one request of the scan: what it asks, of which stream, under which filter, and the how-manieth of its kind (op + stream) it is */
interface Request { op: Op; stream: string; filter: string; nth: number }

const matches = (filter: string, subject: string): boolean => {
  const f = filter.split('.'), s = subject.split('.');
  return f.every((t, i) => t === '>' ? s.length > i : i < s.length && (t === '*' || t === s[i])) && (f.at(-1) === '>' || f.length === s.length);
};
const streamInfo = (name: string) => ({
  config: { name, subjects: [`${name.toLowerCase()}.>`], allow_direct: true },
  state: { messages: HELD[name]!.length, bytes: 1, first_seq: 1, last_seq: HELD[name]!.length, num_subjects: HELD[name]!.length, consumer_count: 0 },
});

interface Scanned { read: string[]; info: ConnectorInfo; requests: Request[] }
/** scans a broker with the two streams; `failure` decides on each request whether and how it fails */
async function scan(failure: (r: Request) => Failure | undefined): Promise<Scanned> {
  const subs = new Map<Socket, Map<string, string>>();
  const consumers = new Map<string, { due: { seq: number; subject: string }[]; filter: string; delivered: number }>();
  const requests: Request[] = [];
  const sidOf = (s: Socket, subject: string): string | undefined => [...subs.get(s) ?? []].find(([, filter]) => filter !== '>' && matches(filter, subject))?.[0];
  const answer = (s: Socket, reply: string, data: object): void => {
    const text = JSON.stringify(data);
    s.write(`MSG ${reply} ${sidOf(s, reply)} ${Buffer.byteLength(text)}\r\n${text}\r\n`);
  };
  const withHeaders = (s: Socket, reply: string, head: string, body: string): void => {
    s.write(`HMSG ${reply} ${sidOf(s, reply)} ${head.length} ${head.length + body.length}\r\n${head}${body}\r\n`);
  };
  /** notes the request; true when it failed */
  const fails = (s: Socket, subject: string, reply: string, op: Op, stream: string, filter: string): boolean => {
    const r: Request = { op, stream, filter, nth: 1 + requests.filter((x) => x.op === op && x.stream === stream).length };
    requests.push(r);
    const f = failure(r);
    if (f === 'cut') s.destroy();
    else if (f === 'refused') s.write(`-ERR 'Permissions Violation for Publish to "${subject}"'\r\n`);
    else if (f === 'not ready' && op === 'get') withHeaders(s, reply, 'NATS/1.0 503 JetStream system temporarily unavailable\r\n\r\n', '');
    else if (f === 'not ready') answer(s, reply, { type: 'io.nats.jetstream.api.v1.consumer_create_response', error: { code: 503, err_code: 10008, description: 'JetStream system temporarily unavailable' } });
    return f !== undefined && f !== 'cut midway';
  };
  const request = (s: Socket, subject: string, reply: string, data: string): void => {
    const op = subject.replace('$JS.API.', ''), part = op.split('.');
    if (op === 'INFO') answer(s, reply, { type: 'io.nats.jetstream.api.v1.account_info_response', streams: 2, consumers: 0, limits: {}, api: {} });
    else if (op === 'STREAM.LIST') answer(s, reply, { type: 'io.nats.jetstream.api.v1.stream_list_response', total: 2, offset: 0, limit: 256, streams: Object.keys(HELD).map(streamInfo) });
    else if (op.startsWith('STREAM.INFO.')) answer(s, reply, { type: 'io.nats.jetstream.api.v1.stream_info_response', ...streamInfo(part[2]!) });
    else if (op.startsWith('DIRECT.GET.')) {
      const stream = part[2]!, { seq } = JSON.parse(data) as { seq: number };
      if (fails(s, subject, reply, 'get', stream, '')) return;
      const held = HELD[stream]![seq - 1];
      if (held === undefined) withHeaders(s, reply, 'NATS/1.0 404 Message Not Found\r\n\r\n', '');
      else withHeaders(s, reply, `NATS/1.0\r\nNats-Stream: ${stream}\r\nNats-Subject: ${held}\r\nNats-Sequence: ${seq}\r\nNats-Time-Stamp: 2026-01-01T00:00:00Z\r\n\r\n`, '{}');
    } else if (op.startsWith('CONSUMER.CREATE.')) {
      const stream = part[2]!;
      const { config } = JSON.parse(data) as { config: { name?: string; filter_subject?: string; filter_subjects?: string[]; opt_start_seq?: number } };
      const filter = config.filter_subject ?? config.filter_subjects?.[0] ?? '>';
      if (fails(s, subject, reply, 'create', stream, filter)) return;
      const name = config.name ?? part[3]!;
      // every subject holds one message, so the last of each subject and all messages are the same
      const due = HELD[stream]!.map((x, i) => ({ seq: i + 1, subject: x })).filter((x) => matches(filter, x.subject) && x.seq >= (config.opt_start_seq ?? 1));
      consumers.set(name, { due, filter, delivered: 0 });
      answer(s, reply, { type: 'io.nats.jetstream.api.v1.consumer_create_response', stream_name: stream, name, config: { ...config, name }, delivered: { consumer_seq: 0, stream_seq: 0 }, ack_floor: { consumer_seq: 0, stream_seq: 0 }, num_pending: due.length });
    } else if (op.startsWith('CONSUMER.MSG.NEXT.')) {
      const stream = part[3]!, name = part[4]!, c = consumers.get(name)!;
      const { batch } = JSON.parse(data) as { batch: number };
      if (c.delivered >= c.due.length) return;
      if (fails(s, subject, reply, 'read', stream, c.filter)) return;
      const midway = failure(requests.at(-1)!) === 'cut midway';
      for (let i = 0; i < batch && c.delivered < c.due.length; i++) {
        const { seq, subject: held } = c.due[c.delivered++]!;
        const line = `MSG ${held} ${sidOf(s, reply)} $JS.ACK.${stream}.${name}.1.${seq}.${c.delivered}.1700000000000000000.${c.due.length - c.delivered} 2\r\n{}\r\n`;
        if (midway) { s.end(line); return; }
        s.write(line);
      }
    } else if (op.startsWith('CONSUMER.DELETE.')) answer(s, reply, { type: 'io.nats.jetstream.api.v1.consumer_delete_response', success: true });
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
  // the pause between two tries is short here; the scan's own deadline keeps a read that never ends from holding the test
  const c = createNatsConnector({ historyLimit: LIMIT, listRetryMs: 10, scanMs: 20000 });
  try {
    await c.connect({ url: `nats://127.0.0.1:${(srv.address() as AddressInfo).port}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => { got.push(m); });
    const info = c.info();
    assert.equal(info.scan?.state, 'done');
    return { read: got.filter((m) => m.meta?.['history'] === 'true').map((m) => m.topic).sort(), info, requests };
  } finally {
    await c.close();
    for (const s of subs.keys()) s.destroy();
    srv.close();
  }
}
const whole = (r: Scanned): void => {
  assert.deepEqual(r.read, [...OF_BIG, ...HELD['SMALL']!], 'the small stream whole and the share of each kind of the big one, each subject once');
  assert.deepEqual(r.info.scan, { state: 'done', streams: 2, done: 2, read: r.read.length });
  assert.deepEqual(r.info.partial, ['big.order', 'big.lot', 'big.quant'].map((kind) => ({ stream: 'BIG', kind, read: SHARE, subjects: 3 })));
};

for (const [failure, what] of [['cut', 'the connection is cut'], ['silent', 'no answer in time'], ['not ready', 'the broker is not ready for a moment']] as [Failure, string][]) {
  test(`the read of a stream fails once (${what}): it is asked for again and what the stream holds is read`, async () => {
    whole(await scan((r) => (r.op === 'create' && r.stream === 'SMALL' && r.nth === 1 ? failure : undefined)));
  });
}

// the first read of the big stream counts the subjects of its first kind, the second delivers its share
for (const [stream, nth] of [['SMALL', 1], ['BIG', 2]] as const) {
  test(`the connection is cut while ${stream} is delivered: the read goes on after the last message it got`, async () => {
    whole(await scan((r) => (r.op === 'read' && r.stream === stream && r.nth === nth ? 'cut midway' : undefined)));
  });
}

test('one kind of a big stream fails once: this kind and those after it are read', async () => {
  whole(await scan((r) => (r.op === 'create' && r.stream === 'BIG' && r.nth === 1 ? 'not ready' : undefined)));
});

test('the broker is not ready while a big stream is sampled: the sample is taken again and its kinds are read', async () => {
  whole(await scan((r) => (r.op === 'get' && r.nth <= HELD['BIG']!.length ? 'not ready' : undefined)));
});

test('TWIN: streams that answer are asked once', async () => {
  const r = await scan(() => undefined);
  whole(r);
  assert.equal(r.requests.filter((x) => x.op === 'create' && x.stream === 'SMALL').length, 1);
  assert.equal(r.requests.filter((x) => x.op === 'get').length, HELD['BIG']!.length);
});

test('TWIN: a stream the login may not read is not asked again, the others are read', async () => {
  const r = await scan((x) => (x.op === 'create' && x.stream === 'SMALL' ? 'refused' : undefined));
  assert.equal(r.requests.filter((x) => x.op === 'create' && x.stream === 'SMALL').length, 1);
  assert.deepEqual(r.read, OF_BIG);
});

test('a stream that never answers is given up after a few tries and noted as not read, the others are read', async () => {
  const r = await scan((x) => (x.op === 'create' && x.stream === 'SMALL' ? 'not ready' : undefined));
  const tries = r.requests.filter((x) => x.op === 'create' && x.stream === 'SMALL').length;
  assert.ok(tries > 1 && tries <= 5, `${tries} requests`);
  assert.deepEqual(r.read, OF_BIG);
  assert.deepEqual(r.info.partial?.filter((p) => p.stream === 'SMALL'), [{ stream: 'SMALL', kind: '>', read: 0, subjects: HELD['SMALL']!.length }]);
});

test('a big stream whose sample never comes is noted as not read', async () => {
  const r = await scan((x) => (x.op === 'get' ? 'not ready' : undefined));
  assert.deepEqual(r.read, HELD['SMALL']);
  assert.deepEqual(r.info.partial, [{ stream: 'BIG', kind: '>', read: 0, subjects: HELD['BIG']!.length }]);
});
