// Desktop oracle 0.2.20-rc5 "the demo broker is full" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~13:30Z (via opt-81, lead): "wir können ja auch eine vernünftige grenze einbauen und sagen dass der broker zu ist."
//   D1 the connector refuses with reason 'full' at the demo URL → connect() answers { ok: false, reason: 'full', message:
//      "The demo broker is full right now — please try again later." } — plain words, no protocol text
//   D2 another broker full → its own message stays (it names that broker), reason 'full'
//   D3 the page shows a 'full' answer as its message alone (no "full:" prefix)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ConnectError } from '@uns-explorer/connector-api';
import type { Connector } from '@uns-explorer/connector-api';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';

const app = join(import.meta.dirname, '..');
const fullBroker = (kind: 'nats' | 'mqtt' | 'kafka'): Connector => ({
  kind,
  async connect(o) { throw new ConnectError('full', `The broker ${o.url} is full right now — please try again later.`); },
  async subscribeAll() { /* never */ },
  info: () => ({ kind, url: '', streams: [] }),
  async close() { /* closed */ },
});

test('D1 the demo full: plain words', async () => {
  const h = createHandlers({ connectorFor: fullBroker } as never) as unknown as { connect(r: unknown): Promise<{ ok: boolean; reason?: string; message?: string }> };
  const r = await h.connect({ kind: 'nats', url: DEFAULT_CONNECT.url, accessKey: 'k' });
  assert.deepEqual(r, { ok: false, reason: 'full', message: 'The demo broker is full right now — please try again later.' });
});

test('D2 another broker full: its own message', async () => {
  const h = createHandlers({ connectorFor: fullBroker } as never) as unknown as { connect(r: unknown): Promise<{ ok: boolean; reason?: string; message?: string }> };
  const r = await h.connect({ kind: 'nats', url: 'nats://broker.example:4222' });
  assert.equal(r.ok, false); assert.equal(r.reason, 'full');
  assert.match(r.message ?? '', /nats:\/\/broker\.example:4222 is full right now — please try again later\./);
});

test('D3 the page shows a full answer without the reason prefix', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const js = readdirSync(join(app, 'dist')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(app, 'dist', f), 'utf8')).join('\n');
  assert.ok(/reason\s*===\s*["']full["']\s*\?\s*\w+\.message/.test(js), 'a full answer shows r.message alone');
});
