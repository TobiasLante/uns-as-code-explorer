// Connector oracle 0.2.20-rc5 "nats.js v3" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~16:37Z (in session opt-81, verbatim): "nats v3 ja" — nats.js 2.x reports a CONNECT the server refuses at its account
// cap only as a TIMEOUT after 5 s; nats.js v3 (@nats-io/*) gives the server's text at once (measured: 4 ms).
//   V1 a real server at its account cap: the first connect fails within 2 s with reason 'full' (not after the 5 s timeout, not 'unreachable')
//   V2 the connector runs on nats.js v3: its source imports @nats-io/* only, its runtime dependencies hold no nats / nats.ws 2.x
//      (the tests may keep nats 2.x as their own client)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'nats';
import { ConnectError } from '@uns-explorer/connector-api';
import * as nats from '../src/index.ts';

const pkg = join(import.meta.dirname, '..');
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const conf = mkdtempSync(join(tmpdir(), 'ux-v3-'));
writeFileSync(join(conf, 'n.conf'), 'accounts: { DEMO: { users: [{user: r, password: r}], limits: { max_connections: 1 } } }\n');
chmodSync(conf, 0o755); chmodSync(join(conf, 'n.conf'), 0o644);
const ids: string[] = [];
after(() => { for (const id of ids) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } } rmSync(conf, { recursive: true, force: true }); });

async function freePort(): Promise<number> {
  return await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
}

test('V1 first connect at the cap: reason full within 2 s', async () => {
  const port = await freePort();
  const id = sh('docker', ['run', '-d', '-p', `127.0.0.1:${port}:4222`, '-v', `${conf}:/c:ro`, 'nats:2.10-alpine', '-c', '/c/n.conf']);
  ids.push(id);
  for (let i = 0; i < 100; i++) { if (/Server is ready/.test(execFileSync('docker', ['logs', id], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) + sh('docker', ['logs', id]))) break; await wait(100); }
  const holder = await connect({ servers: `127.0.0.1:${port}`, user: 'r', pass: 'r' });
  try {
    const t0 = Date.now();
    let err: unknown;
    try { await nats.createNatsConnector().connect({ url: `nats://127.0.0.1:${port}`, user: 'r', password: 'r' }); } catch (e) { err = e; }
    const ms = Date.now() - t0;
    assert.ok(err instanceof ConnectError, String(err));
    assert.equal(err.reason, 'full', err.message);
    assert.ok(ms < 2000, `refused after ${ms} ms`);
  } finally { await holder.close(); }
});

test('V2 the connector runs on nats.js v3', () => {
  const deps = (JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {};
  assert.ok(!('nats' in deps) && !('nats.ws' in deps), JSON.stringify(deps));
  assert.ok(Object.keys(deps).some((d) => d.startsWith('@nats-io/')), JSON.stringify(deps));
  for (const f of readdirSync(join(pkg, 'src')).filter((x) => x.endsWith('.ts'))) {
    const from = [...readFileSync(join(pkg, 'src', f), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    assert.deepEqual(from.filter((m) => m === 'nats' || m === 'nats.ws'), [], f);
  }
});
