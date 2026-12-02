// Owner 02.12.2026 ("kann es sein, dass der port in firmennetzwerken gesperrt ist?" — "jetzt", "bugfix"): 265 activations of the demo since
// 19.11., every one from our own network, while the public repo had 25 visitors in 14 days and ~65 downloads. The port is 443 everywhere;
// what a company network adds is a proxy (nothing goes out directly) and TLS inspection (its own root certificate in the system store).
// The main process went out through Node's own fetch/WebSocket, which take neither the system's proxy nor its certificate store — the
// activation failed before it reached the key service, so it was never counted. Proven in a docker network with a TLS-inspecting proxy:
// "activate: FAILED EAI_AGAIN", websocket failed; with the system's proxy and certificates: the key service reached, the websocket open.
// C1–C5 run in the app's own runtime (Electron's Node, corp-network-case.ts); P1–P3 are the route's rules. Written BEFORE the code.
//   C1 the system's certificate store is trusted (the company's root)       C2 activation goes through the system's proxy and gets its key
//   C3 the update check goes through the proxy                              C4 the broker's websocket goes through the proxy
//   C5 a host the system sends direct (the plant's own broker) never goes to the proxy
//   P1 Chromium's proxy answers → the proxy URL   P2 a direct host goes into NO_PROXY, the proxy stays for the others   P3 no proxy → nothing set
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const electron = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron');

test('C1–C5 in a company network (proxy only, TLS inspection) the app reaches the key service, the update check and the broker; a direct host stays direct', { timeout: 120_000 }, () => {
  assert.ok(existsSync(electron), `the app's runtime is missing (${electron}) — npm ci installs Electron`);
  const raw = execFileSync(electron, ['--import', 'tsx', join(app, 'test', 'corp-network-case.ts')], { cwd: app, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 110_000 });
  const cases = raw.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as { case: string; ok: boolean });
  const bad = cases.filter((c) => !c.ok);
  for (const want of ['trust', 'activate', 'update', 'broker', 'direct']) assert.ok(cases.some((c) => c.case === want), `case ${want} did not run:\n${raw}`);
  assert.deepEqual(bad, [], JSON.stringify(bad, null, 1));
});

test('P1 Chromium\'s proxy answer gives the proxy URL Node takes (PROXY, HTTPS; DIRECT and SOCKS give none)', async () => {
  const { proxyUrlOf } = await import('../src/main/net-route.ts');
  assert.equal(proxyUrlOf('PROXY proxy.corp:8080; DIRECT'), 'http://proxy.corp:8080');
  assert.equal(proxyUrlOf('HTTPS proxy.corp:443'), 'https://proxy.corp:443');
  assert.equal(proxyUrlOf('DIRECT'), undefined);
  assert.equal(proxyUrlOf(''), undefined);
  // Node's proxy support does not speak SOCKS: the next entry of the list counts
  assert.equal(proxyUrlOf('SOCKS5 s.corp:1080; PROXY p.corp:3128'), 'http://p.corp:3128');
  assert.equal(proxyUrlOf('SOCKS5 s.corp:1080'), undefined);
});

test('P2 a host the system sends direct goes into NO_PROXY; the proxy stays for the others; P3 without any proxy nothing is set', async () => {
  const { createNetRoute } = await import('../src/main/net-route.ts');
  const set: Record<string, string>[] = [];
  const route = createNetRoute(async (u) => (new URL(u).hostname.endsWith('.plant') ? 'DIRECT' : 'PROXY p.corp:3128'), (e) => { set.push(e); });
  await route('https://keys.uns-as-code.com/v1/activate');
  await route('wss://broker.plant:443');
  const last = set.at(-1)!;
  assert.equal(last['HTTPS_PROXY'], 'http://p.corp:3128');
  assert.ok(last['NO_PROXY']!.split(',').includes('broker.plant'), last['NO_PROXY']);
  assert.ok(last['NO_PROXY']!.split(',').includes('localhost'), last['NO_PROXY']);
  // P3: a network without any proxy (home, most plants)
  const route2 = createNetRoute(async () => 'DIRECT', (e) => { set.push(e); });
  const before = set.length;
  await route2('https://keys.uns-as-code.com/v1/activate');
  assert.equal(set.length, before, 'no proxy anywhere: Node keeps going direct, nothing is set');
  // a raw TCP broker (nats://, mqtt://) cannot go through a web proxy: not asked, nothing set
  const asked: string[] = [];
  await createNetRoute(async (u) => { asked.push(u); return 'PROXY p.corp:3128'; }, () => {})('nats://broker.plant:4222');
  assert.deepEqual(asked, []);
});
