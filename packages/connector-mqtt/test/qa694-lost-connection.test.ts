// A connection the broker or the network ends after the connect must show in info().link: the connector does not reconnect, so without
// it the Explorer goes on showing a live connection on which nothing arrives any more.
// The broker here is a plain TCP server in this process that answers CONNECT and SUBSCRIBE: the test needs to end the socket in a
// chosen way (closed in order, reset), and it runs without Docker.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { createMqttConnector } from '../src/index.ts';

const CONNECT = 1, SUBSCRIBE = 8;
let server: Server;
let url = '';
let socket: Socket | undefined;
async function until(cond: () => boolean, ms = 5000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 10)); }

before(async () => {
  server = createServer((s) => {
    socket = s;
    s.on('error', () => { /* the client may be gone first */ });
    s.on('data', (d) => {
      const type = d[0]! >> 4;
      if (type === CONNECT) s.write(Uint8Array.of(0x20, 2, 0, 0));
      // the packet id is bytes 2 and 3: the subscription is short, its length is one byte
      if (type === SUBSCRIBE) s.write(Uint8Array.of(0x90, 3, d[2]!, d[3]!, 2));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { socket?.destroy(); server.close(); });

async function connected() {
  const c = createMqttConnector();
  await c.connect({ url });
  await c.subscribeAll(() => { /* no message is sent */ });
  assert.notEqual(c.info().link?.state, 'closed', 'not closed while the connection is up');
  return c;
}

test('the broker closes the connection: link is closed and says why', async () => {
  const c = await connected();
  socket!.end();
  await until(() => c.info().link !== undefined);
  assert.deepEqual(c.info().link, { state: 'closed', reason: 'the broker closed the connection' });
  await c.close();
});

test('the connection breaks with an error: link is closed and the reason is that error', async () => {
  const c = await connected();
  socket!.resetAndDestroy();
  await until(() => c.info().link !== undefined);
  assert.equal(c.info().link?.state, 'closed');
  assert.match(c.info().link?.reason ?? '', /ECONNRESET/);
  await c.close();
});

test('close() by the user is closed without a reason, and a new connect starts clean', async () => {
  const c = await connected();
  await c.close();
  assert.deepEqual(c.info().link, { state: 'closed' });
  await c.connect({ url });
  assert.notEqual(c.info().link?.state, 'closed', 'the state of the connection before is gone');
  await c.close();
});
