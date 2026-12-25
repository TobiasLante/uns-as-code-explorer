// A PAC script or proxy auto-detection that never answers must not block every outgoing connection: the route gives up after a short time
// and the connection goes on (direct, as when the system's answer cannot be read).
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('a proxy resolution that never settles does not block the route', async () => {
  const { createNetRoute } = await import('../src/main/net-route.ts');
  const set: Record<string, string>[] = [];
  const route = createNetRoute(() => new Promise<string>(() => {}), (e) => { set.push(e); });
  let guard: NodeJS.Timeout | undefined;
  const outcome = await Promise.race([
    route('https://example.test/').then(() => 'settled'),
    new Promise<string>((ok) => { guard = setTimeout(() => ok('blocked'), 8000); }),
  ]);
  clearTimeout(guard);
  assert.equal(outcome, 'settled');
  assert.deepEqual(set, []);
});
