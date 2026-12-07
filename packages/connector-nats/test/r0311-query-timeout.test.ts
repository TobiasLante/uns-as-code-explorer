// 0.3.1 (QA review on fix/030-031-review 2a2a457, live demo broker): a work record UNS-as-Code did not answer within 125 s showed as "the
// work record query is not available on this broker (timeout) — it needs UNSaC with unsac.query.record" while UNS-as-Code was there, only
// busy. Written BEFORE the code; never edit it to make it pass.
//   T1 a query not answered in time after UNS-as-Code has answered on this connection: { unavailable: "no answer within N s", timedOut: true }
//   T2 a query not answered while UNS-as-Code never answered on this connection: { unavailable } without timedOut (no UNSaC is no busy one)
// Oracle fixed before green (LEAD, 01.12.2026): the first version took a missing responder for "no responder on <subject>". Measured: the
// connector subscribes to every subject on the same connection, so the broker always sees a subscriber and never answers 503; a broker
// without UNSaC times out like a busy one. Busy is therefore known only from an earlier answer of UNSaC on this connection.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect } from 'nats';
import { createNatsConnector } from '../src/index.ts';
import { QUERY_TIMEOUT_MS } from '../src/nats.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let id = '', url = '';
before(async () => {
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
  for (let i = 0; ; i++) { try { url = `127.0.0.1:${sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!}`; break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  for (let i = 0; i < 80 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
});
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } });

test('T1 T2 a busy UNS-as-Code is told apart from none', { timeout: 2 * QUERY_TIMEOUT_MS + 30_000 }, async () => {
  const c = createNatsConnector({});
  const svc = await connect({ servers: url });
  try {
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll(() => undefined);
    const none = await c.querySignals!({ element: 'werk1.sgm.line-a.sgm-04' }) as { unavailable?: string; timedOut?: boolean };
    assert.equal(typeof none.unavailable, 'string', JSON.stringify(none));
    assert.notEqual(none.timedOut, true, 'UNS-as-Code never answered here: not busy, missing');
    // UNS-as-Code answers once, then takes the request and never answers: the hub busy
    let n = 0;
    svc.subscribe('unsac.query.signals', { callback: (_e, m) => { if (n++ === 0) m.respond(new TextEncoder().encode(JSON.stringify({ signals: [], next: null }))); } });
    await svc.flush();
    assert.deepEqual(await c.querySignals!({ element: 'werk1.sgm.line-a.sgm-04' }), { signals: [], next: null });
    const busy = await c.querySignals!({ element: 'werk1.sgm.line-a.sgm-04' }) as { unavailable?: string; timedOut?: boolean };
    assert.equal(busy.timedOut, true, JSON.stringify(busy));
    assert.equal(busy.unavailable, `no answer within ${QUERY_TIMEOUT_MS / 1000} s`);
  } finally { await c.close(); await svc.close(); }
});
