// 0.2.22 Q2 (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass. opt-81's signals query (unsac.query.signals,
// contract 20.11.): querySignals(req) on that fixed subject, parsed reply; no responder → { unavailable }, never a throw
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect } from 'nats';
import { createNatsConnector } from '../src/index.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let id = '', url = '';
before(async () => {
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
  for (let i = 0; ; i++) { try { url = `127.0.0.1:${sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!}`; break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  for (let i = 0; i < 80 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
});
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } });

test('Q2 the signals query on the broker', async () => {
  const c = createNatsConnector({});
  const svc = await connect({ servers: url });
  try {
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll(() => undefined);
    assert.equal(typeof ((await c.querySignals!({ element: 'sgm-04', from: 'a', to: 'b' })) as { unavailable?: string }).unavailable, 'string');
    let asked: unknown;
    svc.subscribe('unsac.query.signals', { callback: (_e, m) => { asked = JSON.parse(new TextDecoder().decode(m.data)); m.respond(new TextEncoder().encode(JSON.stringify({ element: 'e', signals: [], complete: true }))); } });
    await svc.flush();
    const r = await c.querySignals!({ element: 'sgm-04', from: 'a', to: 'b' }) as { complete: boolean };
    assert.deepEqual(asked, { element: 'sgm-04', from: 'a', to: 'b' });
    assert.equal(r.complete, true);
  } finally { await c.close(); await svc.close(); }
});
