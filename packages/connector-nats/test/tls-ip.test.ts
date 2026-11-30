// UX-P13D oracle: TLS to a server addressed by its IP (tls://<ip>:<port>) checks the certificate against that IP — on the hub,
// tls://192.0.2.99:38110 with a certificate for IP:192.0.2.99 was refused as "Host: localhost. is not in the cert's
// altnames", because nats.js upgrades its socket without a host name. Real NATS with TLS in Docker; certificates WITHOUT localhost.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectError } from '@uns-explorer/connector-api';
import { createNatsConnector } from '../src/index.ts';

const IMAGE = 'nats:2.10-alpine';
const containers: string[] = [];
let certs = '';
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function server(cert: string): Promise<string> {
  const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', '-v', `${certs}:/c:ro`, IMAGE, '--tls', '--tlscert', `/c/${cert}.pem`, '--tlskey', `/c/${cert}.key`]);
  containers.push(id);
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
  return port;
}
let ipOnly = '', otherIp = '', nameOnly = '';
before(async () => {
  certs = mkdtempSync(join(tmpdir(), 'ux-nats-tlsip-'));
  const o = (args: string[]) => sh('openssl', args);
  o(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, 'ca.key'), '-out', join(certs, 'ca.pem'), '-days', '2', '-subj', '/CN=ux-tlsip-ca']);
  // like the hub's certificate: an IP and a DNS name, but not localhost
  const leaf = (name: string, san: string) => {
    o(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certs, `${name}.key`), '-out', join(certs, `${name}.csr`), '-subj', `/CN=${name}`]);
    writeFileSync(join(certs, `${name}.cnf`), `subjectAltName=${san}\n`);
    o(['x509', '-req', '-in', join(certs, `${name}.csr`), '-CA', join(certs, 'ca.pem'), '-CAkey', join(certs, 'ca.key'), '-CAcreateserial', '-out', join(certs, `${name}.pem`), '-days', '2', '-extfile', join(certs, `${name}.cnf`)]);
  };
  leaf('iponly', 'IP:127.0.0.1,DNS:unsac-hub-nats');
  leaf('otherip', 'IP:10.9.8.7,DNS:unsac-hub-nats');
  leaf('nameonly', 'DNS:localhost');
  for (const f of readdirSync(certs)) chmodSync(join(certs, f), 0o644);
  [ipOnly, otherIp, nameOnly] = await Promise.all([server('iponly'), server('otherip'), server('nameonly')]);
});
after(() => {
  for (const id of containers) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } }
  rmSync(certs, { recursive: true, force: true });
});

test('TLS by IP: a certificate for that IP connects (no localhost in it); one for another IP is "tls"', async () => {
  const ok = createNatsConnector();
  await ok.connect({ url: `tls://127.0.0.1:${ipOnly}`, caFile: join(certs, 'ca.pem') });
  assert.equal(ok.info().url, `tls://127.0.0.1:${ipOnly}`);
  await ok.close();
  await assert.rejects(createNatsConnector().connect({ url: `tls://127.0.0.1:${otherIp}`, caFile: join(certs, 'ca.pem') }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'tls', 'the certificate names another IP');
});

test('TLS by name is checked as before: localhost connects to a localhost certificate; the IP of a name-only certificate is "tls"', async () => {
  const ok = createNatsConnector();
  await ok.connect({ url: `tls://localhost:${nameOnly}`, caFile: join(certs, 'ca.pem') });
  await ok.close();
  await assert.rejects(createNatsConnector().connect({ url: `tls://127.0.0.1:${nameOnly}`, caFile: join(certs, 'ca.pem') }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'tls', 'a certificate without that IP');
  await assert.rejects(createNatsConnector().connect({ url: `tls://127.0.0.1:${ipOnly}` }),
    (e: unknown) => e instanceof ConnectError && e.reason === 'tls', 'no CA: the test CA is not trusted');
});
