import { test } from 'node:test';
import assert from 'node:assert/strict';

test('a leading DIRECT entry wins over a later PROXY entry', async () => {
  const { proxyUrlOf } = await import('../src/main/net-route.ts');
  assert.equal(proxyUrlOf('DIRECT; PROXY fallback.corp:8080'), undefined);
  assert.equal(proxyUrlOf('SOCKS5 s.corp:1080; DIRECT; PROXY p.corp:3128'), undefined);
  assert.equal(proxyUrlOf('SOCKS5 s.corp:1080; PROXY p.corp:3128'), 'http://p.corp:3128');
});
