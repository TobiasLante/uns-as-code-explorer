// Finding 5 oracle (security audit 0.2.14, owner 12.11.2026: "Electron 45 now"): Electron 44.7.0 is affected by GHSA-jr5w-w6x2-84p9;
// Electron 45 deprecates the synchronous safeStorage calls (46 removes them). The keychain of the app (src/main/keychain.ts) uses
// only the asynchronous ones — and what 0.2.x wrote with the synchronous encryptString (the owner's profile) still decrypts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keychainFrom } from '../src/main/keychain.ts';
import { loadSettings, saveSettings } from '../src/main/settings.ts';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'ux-keychain-')); });
after(() => rmSync(dir, { recursive: true, force: true }));

// a fake of Electron 45's safeStorage: the old synchronous calls (0.2.x wrote with encryptString: "v10…") and the asynchronous ones
// ("v20…"); decryptStringAsync reads both, as Electron documents ("Data encrypted with safeStorage.encryptString can be decrypted with
// safeStorage.decryptStringAsync")
function fakeSafeStorage(o: { available?: boolean; backend?: string } = {}) {
  const deprecatedCalls: string[] = [];
  const seal = (prefix: string, t: string) => Buffer.concat([Buffer.from(prefix), Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0x5a))]);
  const open = (b: Buffer) => {
    const p = b.subarray(0, 3).toString();
    if (p !== 'v10' && p !== 'v20') throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.');
    return Buffer.from([...b.subarray(3)].map((x) => x ^ 0x5a)).toString('utf8');
  };
  return {
    deprecatedCalls,
    isEncryptionAvailable: () => { deprecatedCalls.push('isEncryptionAvailable'); return o.available ?? true; },
    encryptString: (t: string) => { deprecatedCalls.push('encryptString'); return seal('v10', t); },
    decryptString: (b: Buffer) => { deprecatedCalls.push('decryptString'); return open(b); },
    isAsyncEncryptionAvailable: async () => o.available ?? true,
    encryptStringAsync: async (t: string) => seal('v20', t),
    decryptStringAsync: async (b: Buffer) => ({ shouldReEncrypt: b.subarray(0, 3).toString() === 'v10', result: open(b) }),
    getSelectedStorageBackend: () => o.backend ?? 'gnome_libsecret',
  };
}

test('Electron is pinned to 45.3.1 exactly (44.7.0: GHSA-jr5w-w6x2-84p9, fixed from 44.9.1), in package.json and the lockfile', () => {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
  assert.equal(pkg.devDependencies['electron'], '45.3.1');
  const lock = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string }> };
  assert.equal(lock.packages['node_modules/electron']?.version, '45.3.1');
});

test('the owner\'s profile: what 0.2.14 wrote with the synchronous encryptString decrypts through the async keychain; no deprecated call', async () => {
  const ss = fakeSafeStorage();
  const enc = (t: string) => ss.encryptString(t).toString('base64');
  const f = join(dir, 'owner-0214.json');
  // the file exactly as 0.2.14 wrote it (settings.ts, saveSettings with safeStorage.encryptString)
  writeFileSync(f, JSON.stringify({
    connect: { kind: 'nats', url: 'tls://hub:4222', user: 'reader', passwordEnc: enc('pw-Ü-1') },
    connections: [{ name: 'Hub', connect: { kind: 'nats', url: 'tls://hub:4222', passwordEnc: enc('pw-2'), accessKeyEnc: enc('eyJKEY.2') } }],
    demoAccessKeyEnc: enc('eyJDEMO.KEY'),
    whatsNewSeen: '0.2.14',
    model: { source: 'https://github.com/TobiasLante/osf-schemas/tree/next', ref: 'next', site: 'werk1', tokenEnc: enc('ghp_ownerToken') },
  }, null, 2));
  ss.deprecatedCalls.length = 0;
  const s = await loadSettings(f, keychainFrom(ss, 'linux'));
  assert.equal(s.connect?.password, 'pw-Ü-1');
  assert.equal(s.connections?.[0]?.connect.password, 'pw-2');
  assert.equal(s.connections?.[0]?.connect.accessKey, 'eyJKEY.2');
  assert.equal(s.demoAccessKey, 'eyJDEMO.KEY');
  assert.equal(s.model?.token, 'ghp_ownerToken');
  assert.deepEqual(ss.deprecatedCalls, [], 'only isAsyncEncryptionAvailable / encryptStringAsync / decryptStringAsync');
});

test('new secrets are written with encryptStringAsync and come back; the file never holds them as text', async () => {
  const ss = fakeSafeStorage();
  const kc = keychainFrom(ss, 'win32');
  const f = join(dir, 'new.json');
  assert.deepEqual(await saveSettings(f, { connections: [{ name: 'Hub', connect: { kind: 'mqtt', url: 'mqtts://h:8883', user: 'u', password: 'pw-new' } }], demoAccessKey: 'eyJNEW' }, kc), { saved: true, secretsStored: true });
  const json = JSON.parse(readFileSync(f, 'utf8')) as { connections: { connect: { passwordEnc: string } }[]; demoAccessKeyEnc: string };
  assert.equal(Buffer.from(json.connections[0]!.connect.passwordEnc, 'base64').subarray(0, 3).toString(), 'v20', 'the asynchronous encryptor');
  assert.doesNotMatch(readFileSync(f, 'utf8'), /pw-new|eyJNEW/);
  const s = await loadSettings(f, kc);
  assert.equal(s.connections?.[0]?.connect.password, 'pw-new');
  assert.equal(s.demoAccessKey, 'eyJNEW');
  assert.deepEqual(ss.deprecatedCalls, []);
});

test('available(): the async encryptor is there — on Linux never with the plain-text backend (basic_text) or before it is known', async () => {
  assert.equal(await keychainFrom(fakeSafeStorage(), 'linux').available(), true, 'gnome_libsecret');
  assert.equal(await keychainFrom(fakeSafeStorage({ backend: 'kwallet6' }), 'linux').available(), true);
  assert.equal(await keychainFrom(fakeSafeStorage({ backend: 'basic_text' }), 'linux').available(), false, 'a key every Chromium knows');
  assert.equal(await keychainFrom(fakeSafeStorage({ backend: 'unknown' }), 'linux').available(), false, 'before ready: unknown');
  assert.equal(await keychainFrom(fakeSafeStorage({ available: false }), 'linux').available(), false);
  assert.equal(await keychainFrom(fakeSafeStorage({ available: false }), 'win32').available(), false);
  assert.equal(await keychainFrom(fakeSafeStorage({ backend: 'basic_text' }), 'win32').available(), true, 'the Linux backend is no question on Windows');
});

test('decrypt gives the text (the result), also when Electron asks to re-encrypt; a foreign ciphertext rejects', async () => {
  const ss = fakeSafeStorage();
  const kc = keychainFrom(ss, 'darwin');
  assert.equal(await kc.decrypt(ss.encryptString('old-format')), 'old-format');
  assert.equal(await kc.decrypt(await kc.encrypt('new-format')), 'new-format');
  await assert.rejects(kc.decrypt(Buffer.from('garbage')));
});
