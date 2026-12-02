// 0.3.2 (owner's Windows laptop, 02.12.2026, 0.3.1: "The key service cannot be reached right now"): the same computer reaches the key
// service in PowerShell — DNS answers, "(400) Bad Request" (= reached), no proxy set. So the app went out another way than Windows does:
// the activation used Node's fetch in the main process, with its own TLS and network stack. Electron has the browser's own (net.fetch:
// the network stack of Chrome/Edge — the Windows certificate store, the proxy with its sign-in, what the browser reaches). And the
// message said "cannot be reached" without the reason, so nobody could tell what failed.
// A1 the main process hands Electron's net.fetch to the handlers (activation and update check go the browser's way)
// A2 an activation that fails at the network names the reason (the error's code and text), not only "cannot be reached"
// A3 an activation that reaches the key service still works as before (the key is kept)
// Written BEFORE the code; never edit it to make it pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers } from '../src/main/handlers.ts';

const main = readFileSync(join(import.meta.dirname, '..', 'src', 'main', 'main.ts'), 'utf8');

test('A1 the main process hands Electron\'s net.fetch to the handlers', () => {
  assert.match(main, /import \{[^}]*\bnet\b[^}]*\} from 'electron'/, 'main.ts imports net from electron');
  assert.match(main, /fetcher:\s*[^,\n]*net\.fetch/, 'createHandlers gets fetcher: … net.fetch …');
});

function profile(): { dir: string; settingsFile: string; defaultsFile: string } {
  const dir = mkdtempSync(join(tmpdir(), 'ux-r032-'));
  const defaultsFile = join(dir, 'explorer-defaults.json');
  writeFileSync(defaultsFile, JSON.stringify({ activation: { code: 'ACT-1', endpoints: ['https://keys.example.test/v1/activate', 'https://keys2.example.test/v1/activate'] } }));
  return { dir, settingsFile: join(dir, 'settings.json'), defaultsFile };
}

test('A2 an activation that fails at the network names the reason', async () => {
  const p = profile();
  try {
    const fetcher = (async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('unable to get local issuer certificate'), { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }) }); }) as unknown as typeof fetch;
    const h = createHandlers({ ...p, appVersion: '0.3.2', fetcher }) as unknown as { activate(o: object): Promise<{ ok: boolean; message?: string }> };
    const r = await h.activate({});
    assert.equal(r.ok, false);
    assert.match(String(r.message), /UNABLE_TO_GET_ISSUER_CERT_LOCALLY|unable to get local issuer certificate/, String(r.message));
    // Electron's net.fetch fails with the Chromium error name in the message
    const fetcher2 = (async () => { throw new Error('net::ERR_CERT_AUTHORITY_INVALID'); }) as unknown as typeof fetch;
    const h2 = createHandlers({ ...p, appVersion: '0.3.2', fetcher: fetcher2 }) as unknown as typeof h;
    assert.match(String((await h2.activate({})).message), /ERR_CERT_AUTHORITY_INVALID/);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('A3 an activation that reaches the key service still keeps its key', async () => {
  const p = profile();
  try {
    const fetcher = (async () => new Response(JSON.stringify({ key: 'eyJh.eyJi.sig', until: '2099-01-01T00:00:00Z' }), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const h = createHandlers({ ...p, appVersion: '0.3.2', fetcher }) as unknown as { activate(o: object): Promise<{ ok: boolean; until?: string }> };
    const r = await h.activate({});
    assert.equal(r.ok, true);
    assert.equal(r.until, '2099-01-01T00:00:00Z');
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('A4 the browser trust bridge adds the CA certificates of a chain the browser validated, once per host, never the leaf', async () => {
  const { createBrowserTrust, caOfChain } = await import('../src/main/net-route.ts');
  const leaf = '-----BEGIN CERTIFICATE-----\nLEAF\n-----END CERTIFICATE-----', root = '-----BEGIN CERTIFICATE-----\nROOT\n-----END CERTIFICATE-----';
  assert.deepEqual(caOfChain([leaf, root]), [root]);
  const probed: string[] = [], trusted: string[][] = [];
  const bridge = createBrowserTrust(async (u) => { probed.push(u); }, (h) => (h === 'nats-demo.uns-as-code.com' ? [leaf, root] : undefined), (p) => { trusted.push(p); return p.length; });
  assert.equal(await bridge('wss://nats-demo.uns-as-code.com'), 1);
  assert.equal(await bridge('wss://nats-demo.uns-as-code.com/'), 0, 'once per host');
  assert.equal(await bridge('nats://broker.plant:4222'), 0, 'raw TCP is not asked');
  assert.equal(await bridge('https://unknown.example/'), 0, 'a chain the browser did not validate adds nothing');
  assert.deepEqual(probed, ['https://nats-demo.uns-as-code.com/', 'https://unknown.example/']);
  assert.deepEqual(trusted, [[root]]);
});
