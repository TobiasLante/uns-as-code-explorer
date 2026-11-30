// 0.2.22 Q (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass. Owner 20.11. ~14:00Z: „ich will kein workaroud
// sondern etwas robustes finktioerendes für alle frage die da kommen kömnen“ + decision: window questions are summed in UNSaC central
// where the data is (opt-81 0.7.7, contract 20.11.: request/reply on unsac.query.window), the Explorer fetches results only.
//   Q1 queryWindow(req) sends the request as JSON on unsac.query.window and returns the parsed reply
//   Q2 no responder (a broker without UNSaC 0.7.7): { unavailable: <reason> }, never a throw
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

test('Q1 Q2 the window query on the broker', async () => {
  const c = createNatsConnector({});
  const svc = await connect({ servers: url });
  try {
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll(() => undefined);
    const none = await c.queryWindow!({ class: 'BdeConfirmation', from: '2026-11-20T00:00:00Z', to: '2026-11-20T12:00:00Z', sum: ['good_qty'] }) as { unavailable?: string };
    assert.equal(typeof none.unavailable, 'string', JSON.stringify(none));
    let asked: unknown;
    svc.subscribe('unsac.query.window', { callback: (_e, m) => { asked = JSON.parse(new TextDecoder().decode(m.data)); m.respond(new TextEncoder().encode(JSON.stringify({ class: 'BdeConfirmation', groups: [{ key: {}, count: 2, sums: { good_qty: { value: 7, unit: 'C62' } } }], complete: true, scanned: 2, ms: 3 }))); } });
    await svc.flush();
    const r = await c.queryWindow!({ class: 'BdeConfirmation', from: '2026-11-20T00:00:00Z', to: '2026-11-20T12:00:00Z', sum: ['good_qty'] }) as { groups: { sums: { good_qty: { value: number } } }[]; complete: boolean };
    assert.deepEqual(asked, { class: 'BdeConfirmation', from: '2026-11-20T00:00:00Z', to: '2026-11-20T12:00:00Z', sum: ['good_qty'] });
    assert.equal(r.groups[0]!.sums.good_qty.value, 7);
    assert.equal(r.complete, true);
  } finally { await c.close(); await svc.close(); }
});
