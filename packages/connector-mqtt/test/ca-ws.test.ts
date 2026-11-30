// SEC-17 oracle (audit 0.2.14 #17): with a CA file the connection must be TLS — mqtt:// is made mqtts://, but MQTT over ws:// went out
// in clear text with the CA file unused (user, password, access key readable on the way). A CA file with ws:// is now refused, saying
// so; wss:// goes on as before. No broker: nothing listens on the ports dialled.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectError } from '@uns-explorer/connector-api';
import { createMqttConnector } from '../src/index.ts';

let dir = '', ca = '';
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ux-sec17-mqtt-'));
  ca = join(dir, 'ca.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'ca.key'), '-out', ca, '-days', '2', '-subj', '/CN=ux-sec17-ca'], { stdio: 'ignore' });
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('a CA file with ws:// is refused before anything is sent: "a CA file needs wss://"', async () => {
  for (const url of ['ws://127.0.0.1:1', 'WS://127.0.0.1:1/mqtt']) {
    await assert.rejects(createMqttConnector().connect({ url, caFile: ca, user: 'reader', password: 's3cret' }),
      (e: unknown) => e instanceof ConnectError && e.reason === 'tls' && e.message === 'a CA file needs wss://', url);
  }
});

test('wss:// with a CA file and ws:// without one are not refused for it', async () => {
  for (const o of [{ url: 'wss://127.0.0.1:1', caFile: ca }, { url: 'ws://127.0.0.1:1' }]) {
    await assert.rejects(createMqttConnector().connect(o),
      (e: unknown) => e instanceof ConnectError && e.message !== 'a CA file needs wss://', JSON.stringify(o));
  }
});
