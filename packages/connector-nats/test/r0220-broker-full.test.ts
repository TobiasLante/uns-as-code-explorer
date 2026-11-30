// Connector oracle 0.2.20-rc5 "the broker is full" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~13:30Z (via opt-81, lead): "wir können ja auch eine vernünftige grenze einbauen und sagen dass der broker zu ist." The
// public demo account is capped (70 connections); at the cap the server refuses the CONNECT with "maximum account active connections
// exceeded" (a server-wide cap: "maximum connections exceeded"). The Explorer says so plainly and does not hammer the broker.
//   B1 connectErrorReason: an error whose message carries either text → 'full', whatever its code
//   B2 a real server at its cap (an account with max_connections 1, Docker nats:2.10-alpine): connect → ConnectError reason 'full', its message plain:
//      "… is full right now — please try again later." (no "-ERR", no protocol words)
//   B3 the live connection refused at the cap while reconnecting: info().link.reason is the same plain message, and the next try waits
//      the full-broker pause (fullBackoffMs; default FULL_BACKOFF_MS ≥ 60 s) — no try every 2 s; once a slot is free it comes back
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { createServer, connect as netConnect } from 'node:net';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'nats';
import { ConnectError } from '@uns-explorer/connector-api';
import * as nats from '../src/index.ts';

const IMAGE = 'nats:2.10-alpine';
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const conf = mkdtempSync(join(tmpdir(), 'ux-full-'));
// oracle fix before green (opt-b3): the demo's cap is an ACCOUNT cap — the server refuses after CONNECT with the account text; a
// server-wide max_connections refuses before CONNECT and nats.js reports only a TIMEOUT, so the real case is an account with a cap
writeFileSync(join(conf, 'n.conf'), 'debug: true\naccounts: { DEMO: { users: [{user: r, password: r}], limits: { max_connections: 1 } } }\n');
chmodSync(conf, 0o755); chmodSync(join(conf, 'n.conf'), 0o644);
const ids: string[] = [];
after(() => { for (const id of ids) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } } rmSync(conf, { recursive: true, force: true }); });
const PLAIN = /is full right now — please try again later\./;
const refusals = (id: string) => (sh('docker', ['logs', id]) + '\n' + execFileSync('docker', ['logs', id], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] })).match(/maximum (?:account active )?connections exceeded/gi)?.length ?? 0;

async function freePort(): Promise<number> {
  return await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
}
async function ready(id: string) { for (let i = 0; i < 100; i++) { const l = execFileSync('docker', ['logs', id], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); if (/Server is ready|Listening for client/.test(l)) return; await wait(100); } }
async function capped(port: number): Promise<string> {
  const id = sh('docker', ['run', '-d', '-p', `127.0.0.1:${port}:4222`, '-v', `${conf}:/c:ro`, IMAGE, '-c', '/c/n.conf']);
  ids.push(id);
  await ready(id);
  return id;
}

test('B1 the two cap texts are "full", whatever the code', () => {
  const e = (message: string, code?: string) => Object.assign(new Error(message), code ? { code } : {});
  assert.equal(nats.connectErrorReason(e("'maximum account active connections exceeded'", 'AUTHORIZATION_VIOLATION')), 'full');
  assert.equal(nats.connectErrorReason(e('maximum account active connections exceeded')), 'full');
  assert.equal(nats.connectErrorReason(e("'maximum connections exceeded'", 'SOME_CODE')), 'full');
  assert.equal(nats.connectErrorReason(e('Authorization Violation', 'AUTHORIZATION_VIOLATION')), 'auth');
  assert.ok(typeof (nats as { FULL_BACKOFF_MS?: number }).FULL_BACKOFF_MS === 'number' && (nats as { FULL_BACKOFF_MS: number }).FULL_BACKOFF_MS >= 60_000, 'FULL_BACKOFF_MS ≥ 60 s');
});

test('B2 connect at the cap: reason full, a plain message', async () => {
  const port = await freePort();
  await capped(port);
  const holder = await connect({ servers: `127.0.0.1:${port}`, user: 'r', pass: 'r' });
  try {
    const c = nats.createNatsConnector();
    await assert.rejects(c.connect({ url: `nats://127.0.0.1:${port}`, user: 'r', password: 'r' }), (e: unknown) => {
      assert.ok(e instanceof ConnectError, String(e));
      assert.equal(e.reason, 'full');
      assert.ok(PLAIN.test(e.message), e.message);
      assert.ok(!/-ERR|PROTOCOL/i.test(e.message), e.message);
      return true;
    });
  } finally { await holder.close(); }
});

test('B3 refused while reconnecting: the plain message, no try every 2 s, back once a slot is free', async () => {
  // oracle fix before green (opt-b3): a docker restart raced the connector against the other client for the one slot; a gate in front
  // of the connector (a TCP proxy) makes the order certain: cut the connector, let the other client take the slot, then open the gate
  const port = await freePort();
  const id = await capped(port);
  let open = true;
  const waiting: (() => void)[] = [];
  const live = new Set<Socket>();
  const proxy = createServer((inbound) => {
    live.add(inbound); inbound.on('close', () => live.delete(inbound));
    const go = () => { const up = netConnect(port, '127.0.0.1'); live.add(up); up.on('close', () => live.delete(up)); inbound.pipe(up).pipe(inbound); up.on('error', () => inbound.destroy()); inbound.on('error', () => up.destroy()); };
    if (open) go(); else waiting.push(go);
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', () => r()));
  const via = (proxy.address() as { port: number }).port;
  const c = (nats.createNatsConnector as (o: Record<string, unknown>) => ReturnType<typeof nats.createNatsConnector>)({ fullBackoffMs: 12000 });
  await c.connect({ url: `nats://127.0.0.1:${via}`, user: 'r', password: 'r' });
  open = false;
  for (const s of [...live]) s.destroy();
  await wait(300);
  const holder = await connect({ servers: `127.0.0.1:${port}`, user: 'r', pass: 'r', reconnect: false });
  open = true;
  for (const go of waiting.splice(0)) go();
  const t0 = Date.now();
  let reason = '';
  while (Date.now() - t0 < 8000) { reason = c.info().link?.reason ?? ''; if (PLAIN.test(reason)) break; await wait(100); }
  assert.ok(PLAIN.test(reason), `link reason: ${JSON.stringify(c.info().link)}`);
  const n0 = refusals(id);
  await wait(10000); // with the 2 s pause (after the 5 s connect timeout) there would be a new refusal here
  assert.ok(refusals(id) - n0 <= 0, `no new try within the pause (${refusals(id) - n0} more)`);
  await holder.close();
  const t1 = Date.now();
  while (Date.now() - t1 < 20000 && c.info().link?.state !== 'open') await wait(200);
  assert.equal(c.info().link?.state, 'open', 'back once the slot is free');
  await c.close();
  proxy.close();
});
