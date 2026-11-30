// SEC-17 oracle (audit 0.2.14 #17): with a CA file the connection must be TLS — nats:// with a CA file goes over TLS, but ws:// went
// out over a clear websocket with the CA file unused (user, password, access key readable on the way). A CA file with ws:// is now
// refused, saying so; wss:// goes on as before. No broker: nothing listens on the ports dialled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket as WsShim } from 'ws';
import { ConnectError } from '@uns-explorer/connector-api';
import { createNatsConnector } from '../src/index.ts';

// Node 20 has no global WebSocket; Electron, where the app runs, has one
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;

test('a CA file with ws:// is refused before anything is sent: "a CA file needs wss://"', async () => {
  for (const url of ['ws://127.0.0.1:1', 'WS://127.0.0.1:1', 'wss://127.0.0.1:1,ws://127.0.0.1:2']) {
    await assert.rejects(createNatsConnector().connect({ url, caFile: '/no/such/ca.pem', user: 'reader', password: 's3cret' }),
      (e: unknown) => e instanceof ConnectError && e.reason === 'tls' && e.message === 'a CA file needs wss://', url);
  }
});

test('wss:// with a CA file and ws:// without one are not refused for it', async () => {
  for (const o of [{ url: 'wss://127.0.0.1:1', caFile: '/no/such/ca.pem' }, { url: 'ws://127.0.0.1:1' }]) {
    await assert.rejects(createNatsConnector().connect(o),
      (e: unknown) => e instanceof ConnectError && e.message !== 'a CA file needs wss://', JSON.stringify(o));
  }
});
