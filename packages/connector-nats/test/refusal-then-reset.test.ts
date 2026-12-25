// A server that refuses a login writes its reason and closes. When the close arrives as a reset, the reason must still reach the user: "the
// broker is full", not "read ECONNRESET". The server here is a plain TCP server, so the order (reason, then reset) is certain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { ConnectError } from '@uns-explorer/connector-api';
import { createNatsConnector } from '../src/index.ts';

const INFO = `INFO ${JSON.stringify({ server_id: 'x', version: '2.10.0', proto: 1, max_payload: 1048576 })}\r\n`;
/** a server that greets, then answers the login with `reply` (each connection gets its own number, from 1) */
async function withServer(reply: (s: Socket, connection: number) => void, run: (url: string, dials: () => number) => Promise<void>): Promise<void> {
  let dials = 0;
  const srv = createServer((s) => { const n = ++dials; s.on('error', () => undefined); s.write(INFO); s.once('data', () => reply(s, n)); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try { await run(`nats://127.0.0.1:${(srv.address() as AddressInfo).port}`, () => dials); } finally { srv.close(); }
}
// the reason first; the reset once the client has it
const refuse = (text: string) => (s: Socket): void => { s.write(`-ERR '${text}'\r\n`, () => setTimeout(() => s.resetAndDestroy(), 30)); };
const refused = async (url: string): Promise<ConnectError> => {
  try { await createNatsConnector().connect({ url, user: 'r', password: 'r' }); } catch (e) { assert.ok(e instanceof ConnectError, String(e)); return e; }
  throw new Error('connected');
};

test('refused at the cap, then reset: the reason is "full"', async () => {
  await withServer(refuse('maximum account active connections exceeded'), async (url) => {
    const e = await refused(url);
    assert.equal(e.reason, 'full', e.message);
    assert.match(e.message, /is full right now/);
  });
});

test('refused login, then reset: the reason is "auth"', async () => {
  await withServer(refuse('Authorization Violation'), async (url) => assert.equal((await refused(url)).reason, 'auth'));
});

test('TWIN: a reset without any reason is not called full, and the server is dialed only a few times', async () => {
  await withServer((s) => s.resetAndDestroy(), async (url, dials) => {
    const e = await refused(url);
    assert.equal(e.reason, 'other', e.message);
    assert.match(e.message, /ECONNRESET|connection closed/);
    assert.ok(dials() <= 5, `${dials()} dials`);
  });
});

test('TWIN: a refusal that closes in order is dialed once', async () => {
  await withServer((s) => { s.end("-ERR 'maximum account active connections exceeded'\r\n"); }, async (url, dials) => {
    assert.equal((await refused(url)).reason, 'full');
    assert.equal(dials(), 1);
  });
});
