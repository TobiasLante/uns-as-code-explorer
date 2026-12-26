// Security audit 0.2.14 (~/explorer-notes/SECURITY-AUDIT-0.2.14.md), the tablet and CI findings — oracle first (Captain D):
//   4  the tablet's secrets sealed with a key in the Android Keystore, nothing of the app in a backup or a device transfer
//   7  CI: the build runs without a write token, the token only where the files go to the release; actions pinned; the tag is built
//  11  a SHA-256 file next to each release file
//  16  the tablet page may not open ws:// (wss:// only)
//  19  no source map in the APK, keystore files ignored by git, FileProvider narrowed, the Gradle wrapper checks its download
// The real Keystore is proved on an emulator by smoke/keystore-emulator.ts; here the bridge logic runs against a fake plugin.
//   node --import tsx --test apps/mobile/test/*.test.ts
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const mobile = join(import.meta.dirname, '..');
const repo = join(mobile, '..', '..');
const android = join(mobile, 'android');
const res = join(android, 'app', 'src', 'main', 'res');
const read = (f: string) => readFileSync(f, 'utf8');
const noComments = (xml: string) => xml.replace(/<!--[\s\S]*?-->/g, '');
const manifest = () => noComments(read(join(android, 'app', 'src', 'main', 'AndroidManifest.xml')));
const application = () => manifest().match(/<application\b([^>]*)>/)?.[1] ?? '';
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\bandroid:${name}="([^"]*)"`))?.[1];
/** the res/xml file an attribute of <application> points to (android:x="@xml/name") */
const xmlRes = (name: string): string => {
  const v = attr(application(), name);
  assert.ok(v !== undefined, `<application> has no android:${name}`);
  const m = v.match(/^@xml\/(\w+)$/);
  assert.ok(m, `android:${name}="${v}" is no @xml/ resource`);
  const f = join(res, 'xml', `${m[1]}.xml`);
  assert.ok(existsSync(f), `res/xml/${m[1]}.xml is missing`);
  return noComments(read(f));
};
// the tablet page is built once (apps/mobile/build.mjs → dist/, what Capacitor copies into the APK)
before(() => { execFileSync(process.execPath, ['build.mjs'], { cwd: mobile, stdio: 'pipe' }); });
const ALL_DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];
const excluded = (xml: string) => new Set([...xml.matchAll(/<exclude\b[^>]*\bdomain="([^"]+)"/g)].map((m) => m[1]!));
const section = (xml: string, tag: string) => xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`))?.[1];

// ---- 4: no backup, no device transfer, no clear text --------------------------------------------------------------------------

test('4 the app is not backed up (android:allowBackup="false")', () => {
  assert.equal(attr(application(), 'allowBackup'), 'false');
});

test('4 Android 12+: data extraction rules exclude every domain from the cloud backup AND the device transfer', () => {
  const xml = xmlRes('dataExtractionRules');
  assert.match(xml, /<data-extraction-rules\b/);
  assert.doesNotMatch(xml, /<include\b/, 'nothing is included');
  for (const part of ['cloud-backup', 'device-transfer']) {
    const s = section(xml, part);
    assert.ok(s !== undefined, `<${part}> is missing`);
    const ex = excluded(s);
    for (const d of ALL_DOMAINS) assert.ok(ex.has(d), `<${part}> does not exclude domain ${d}`);
  }
});

test('4 Android ≤ 11: the full backup content excludes every domain', () => {
  const xml = xmlRes('fullBackupContent');
  assert.match(xml, /<full-backup-content\b/);
  assert.doesNotMatch(xml, /<include\b/, 'nothing is included');
  const ex = excluded(xml);
  for (const d of ALL_DOMAINS) assert.ok(ex.has(d), `domain ${d} is not excluded`);
});

test('4 no clear text: a network security config with cleartextTrafficPermitted="false"', () => {
  assert.notEqual(attr(application(), 'usesCleartextTraffic'), 'true');
  const xml = xmlRes('networkSecurityConfig');
  assert.match(xml, /<base-config\b[^>]*\bcleartextTrafficPermitted="false"/);
  assert.doesNotMatch(xml, /cleartextTrafficPermitted="true"/);
});

test('4 the Keystore plugin: registered in MainActivity before super.onCreate, AES-256-GCM with a key in the Android Keystore', () => {
  const javaDir = join(android, 'app', 'src', 'main', 'java', 'com', 'unsascode', 'explorer');
  const activity = read(join(javaDir, 'MainActivity.java'));
  const reg = activity.match(/registerPlugin\((\w+)\.class\)/);
  assert.ok(reg, 'MainActivity registers no plugin');
  assert.ok(activity.indexOf(reg[0]) < activity.indexOf('super.onCreate('), 'registerPlugin must come before super.onCreate');
  const plugin = read(join(javaDir, `${reg[1]}.java`));
  assert.match(plugin, /@CapacitorPlugin\(\s*name\s*=\s*"ExplorerSecrets"\s*\)/);
  for (const m of ['available', 'encrypt', 'decrypt']) assert.match(plugin, new RegExp(`@PluginMethod\\s+public void ${m}\\(PluginCall`), `method ${m}`);
  assert.match(plugin, /"AndroidKeyStore"/);
  assert.match(plugin, /"AES\/GCM\/NoPadding"/);
  assert.match(plugin, /setKeySize\(256\)/);
  assert.match(plugin, /"uns-explorer-secrets"/);
  assert.doesNotMatch(plugin, /setUserAuthenticationRequired\(true\)/);
  assert.doesNotMatch(plugin, /Log\.[a-z]\(/, 'the plugin logs nothing (no secret in logcat)');
});

// ---- 19: keystore files, FileProvider, Gradle wrapper -------------------------------------------------------------------------

test('19 keystore files are ignored by git under apps/mobile/android', () => {
  const lines = read(join(android, '.gitignore')).split('\n').map((l) => l.trim());
  assert.ok(lines.includes('*.jks') && lines.includes('*.keystore'), 'the *.jks / *.keystore lines are commented out');
  for (const f of ['apps/mobile/android/app/upload.jks', 'apps/mobile/android/release.keystore']) {
    assert.doesNotThrow(() => execFileSync('git', ['-C', repo, 'check-ignore', '-q', f]), `${f} is not ignored`);
  }
});

test('19 the FileProvider shares no broad path (no external-path / root-path, no ".")', () => {
  const xml = noComments(read(join(res, 'xml', 'file_paths.xml')));
  assert.doesNotMatch(xml, /<(external-path|root-path)\b/);
  for (const m of xml.matchAll(/\bpath="([^"]*)"/g)) assert.ok(!['', '.', '/', './'].includes(m[1]!), `path="${m[1]}" shares a whole folder`);
});

// the official checksums from services.gradle.org (…/gradle-9.8.2-all.zip.sha256, …/gradle-9.8.2-wrapper.jar.sha256), read
// 12.11.2026 — a Gradle update must bring the new ones
const GRADLE_SHA256: Record<string, string> = { 'gradle-9.8.2-all.zip': 'a1bb7e9651ef09e4cd9a62d471564e0ee23b5757e5f21fd7358d7cfc21018fdf' };
const WRAPPER_JAR_SHA256: Record<string, string> = { '9.8.2': '3b8a25775a69158b5ad2b1d17a80a88dc7b40a352a73eb27d06c612a7ce68e98' };
test('19 the Gradle wrapper checks the distribution it downloads (distributionSha256Sum = the official checksum)', () => {
  const props = Object.fromEntries(read(join(android, 'gradle', 'wrapper', 'gradle-wrapper.properties')).split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/\\:/g, ':')]));
  const file = String(props['distributionUrl']).split('/').at(-1)!;
  assert.ok(GRADLE_SHA256[file], `no official checksum known for ${file}`);
  assert.equal(props['distributionSha256Sum'], GRADLE_SHA256[file]);
  // and the wrapper jar in the repo is Gradle's own for that version
  const jar = createHash('sha256').update(readFileSync(join(android, 'gradle', 'wrapper', 'gradle-wrapper.jar'))).digest('hex');
  assert.equal(jar, WRAPPER_JAR_SHA256[file.match(/^gradle-([\d.]+)-/)![1]!]);
});

// ---- 16 + 19: the built tablet page --------------------------------------------------------------------------------------------

const dist = join(mobile, 'dist');
const filesIn = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? filesIn(join(d, n)) : [join(d, n)]));
const csp = () => {
  const html = read(join(dist, 'index.html'));
  const metas = [...html.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/g)];
  assert.equal(metas.length, 1, 'one CSP');
  return metas[0]![1]!.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0] !== '');
};

test('16 the tablet CSP lets the page connect over https: and wss: only — no ws:, no http:', () => {
  const dirs = csp();
  const connect = dirs.filter((d) => d[0] === 'connect-src');
  assert.equal(connect.length, 1, 'exactly one connect-src');
  const src = connect[0]!.slice(1);
  for (const s of ["'self'", 'https:', 'wss:']) assert.ok(src.includes(s), `connect-src lacks ${s}`);
  for (const d of dirs) for (const s of d.slice(1)) assert.ok(!['ws:', 'http:', '*'].includes(s) && !/^(ws|http):\/\//.test(s), `${d[0]} allows ${s}`);
  assert.deepEqual(dirs.find((d) => d[0] === 'script-src')?.slice(1), ["'self'"], "script-src stays 'self'");
});

test('19 no source map goes into the APK (dist/ is what Capacitor copies)', () => {
  const files = filesIn(dist);
  assert.deepEqual(files.filter((f) => f.endsWith('.map')).map((f) => f.slice(dist.length + 1)), []);
  for (const f of files.filter((x) => x.endsWith('.js'))) assert.ok(!/sourceMappingURL=/.test(read(f)), `${f.slice(dist.length + 1)} points to a source map`);
});

test('4 the built bridge seals secrets with the Keystore plugin (ExplorerSecrets), not the plain pass-through', () => {
  const bridge = read(join(dist, 'bridge.js'));
  assert.ok(bridge.includes('ExplorerSecrets'), 'bridge.js does not use the plugin ExplorerSecrets');
  assert.ok(!/available:\s*\(\)\s*=>\s*true/.test(bridge), 'bridge.js still says the keychain is always there');
});

// ---- 4: the bridge's Crypt over the plugin (a fake plugin with the plugin's format: base64(iv 12 | ciphertext | tag 16)) -------

type Plugin = { available(): Promise<{ ok: boolean }>; encrypt(o: { plain: string }): Promise<{ data: string }>; decrypt(o: { data: string }): Promise<{ plain: string }> };
type Crypt = { available(): Promise<boolean>; encrypt(plain: string): Promise<Buffer>; decrypt(data: Buffer): Promise<string> };
const fakeKeystore = (): Plugin & { calls: string[] } => {
  const key = randomBytes(32);
  const calls: string[] = [];
  return {
    calls,
    available: async () => { calls.push('available'); return { ok: true }; },
    encrypt: async ({ plain }) => {
      calls.push('encrypt');
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      return { data: Buffer.concat([iv, c.update(plain, 'utf8'), c.final(), c.getAuthTag()]).toString('base64') };
    },
    decrypt: async ({ data }) => {
      calls.push('decrypt');
      const b = Buffer.from(data, 'base64');
      if (b.length < 28) throw Object.assign(new Error('decrypt failed'), { code: 'DECRYPT_FAILED' });
      const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(b.length - 16));
      try { return { plain: Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8') }; } catch { throw Object.assign(new Error('decrypt failed'), { code: 'DECRYPT_FAILED' }); }
    },
  };
};
const keystoreCrypt = async (p: Plugin | undefined): Promise<Crypt> => ((await import('../src/secrets.ts')) as { keystoreCrypt(p: Plugin | undefined): Crypt }).keystoreCrypt(p);
const SECRET = 'eyJhbGciOiJFZDI1NTE5In0.test-access-key-Ü-42';

test('4 bridge: without the plugin (a desktop Chromium) the keychain is not available and nothing passes through in plain', async () => {
  const c = await keystoreCrypt(undefined);
  assert.equal(await c.available(), false);
  await assert.rejects(c.encrypt(SECRET));
  await assert.rejects(c.decrypt(Buffer.from(SECRET, 'utf8')));
});

test('4 bridge: available() is true only when the plugin says the key works', async () => {
  assert.equal(await (await keystoreCrypt(fakeKeystore())).available(), true);
  assert.equal(await (await keystoreCrypt({ ...fakeKeystore(), available: async () => ({ ok: false }) })).available(), false);
  assert.equal(await (await keystoreCrypt({ ...fakeKeystore(), available: async () => { throw new Error('KeyStoreException'); } })).available(), false);
});

test('4 bridge: encrypt gives the sealed bytes (never the secret, never its base64), decrypt gives it back', async () => {
  const p = fakeKeystore();
  const c = await keystoreCrypt(p);
  const a = await c.encrypt(SECRET);
  const b = await c.encrypt(SECRET);
  assert.ok(Buffer.isBuffer(a));
  assert.equal(a.length, 12 + Buffer.byteLength(SECRET) + 16, 'iv | ciphertext | tag');
  assert.ok(!a.includes(Buffer.from(SECRET)), 'the secret is in the sealed bytes');
  assert.ok(!a.toString('base64').includes(Buffer.from(SECRET).toString('base64').slice(0, 16)), 'the stored text holds the base64 of the secret');
  assert.ok(!a.equals(b), 'a fresh IV for every seal');
  assert.equal(await c.decrypt(a), SECRET);
  assert.ok(p.calls.includes('encrypt') && p.calls.includes('decrypt'));
});

test('4 bridge: a value stored in plain by 0.2.12–0.2.14 (base64 of the text) is refused, not handed out (dropped: the key is entered once more)', async () => {
  const c = await keystoreCrypt(fakeKeystore());
  await assert.rejects(c.decrypt(Buffer.from(SECRET, 'utf8')));
  await assert.rejects(c.decrypt(Buffer.from('short', 'utf8')));
});

test('4 bridge: a plugin answer without data is an error, not an empty secret', async () => {
  const c = await keystoreCrypt({ ...fakeKeystore(), encrypt: async () => ({}) as { data: string }, decrypt: async () => ({}) as { plain: string } });
  await assert.rejects(c.encrypt(SECRET));
  await assert.rejects(c.decrypt(randomBytes(40)));
});

// what 0.2.12–0.2.14 left in the tablet's settings file: the secrets in plain (base64 of the text). They are removed from the file
// once, before the page reads it (the person enters the key once more) — sealed values stay as they are, also when they cannot be
// opened (the settings code keeps what it cannot read); without the Keystore (Chromium) nothing is judged or changed.
const dropPlain = async (text: string, c: Crypt): Promise<string | undefined> => ((await import('../src/secrets.ts')) as { dropPlainSecrets(t: string, c: Crypt): Promise<string | undefined> }).dropPlainSecrets(text, c);
const legacy = (s: string) => Buffer.from(s, 'utf8').toString('base64');

test('4 bridge: plain secrets left by 0.2.12–0.2.14 are removed from the settings file once; sealed ones stay', async () => {
  const c = await keystoreCrypt(fakeKeystore());
  const sealed = (await c.encrypt('sealed-key-1')).toString('base64');
  const foreign = randomBytes(60).toString('base64');   // sealed, but not by this key: kept (never plain)
  const file = {
    connect: { kind: 'nats', url: 'wss://a.example', accessKeyEnc: legacy('old-plain-access-key') },
    connections: [
      { name: 'Hub', connect: { kind: 'nats', url: 'wss://hub.example', user: 'reader', passwordEnc: legacy('old-pw-Ü'), accessKeyEnc: sealed } },
      { name: 'Other', connect: { kind: 'mqtt', url: 'wss://m.example/mqtt', passwordEnc: foreign } },
    ],
    demoAccessKeyEnc: legacy('eyJold.demo.key'),
    whatsNewSeen: '0.2.14',
    model: { source: 'https://github.com/x/y', ref: 'next', tokenEnc: legacy('ghp_oldPlainToken') },
  };
  const out = await dropPlain(JSON.stringify(file), c);
  assert.ok(out !== undefined, 'the file is rewritten');
  const j = JSON.parse(out);
  assert.equal(j.connect.accessKeyEnc, undefined);
  assert.equal(j.connections[0].connect.passwordEnc, undefined);
  assert.equal(j.connections[0].connect.accessKeyEnc, sealed, 'a sealed value stays');
  assert.equal(j.connections[1].connect.passwordEnc, foreign, 'what is not plain text stays (the settings code keeps what it cannot read)');
  assert.equal(j.demoAccessKeyEnc, undefined);
  assert.equal(j.model.tokenEnc, undefined);
  assert.deepEqual([j.connections[0].connect.user, j.whatsNewSeen, j.model.ref], ['reader', '0.2.14', 'next'], 'nothing else changes');
  for (const old of ['old-plain-access-key', 'old-pw-Ü', 'eyJold.demo.key', 'ghp_oldPlainToken']) {
    assert.ok(!out.includes(legacy(old)) && !out.includes(old), 'a plain secret is left in the file');
  }
  assert.equal(await dropPlain(out, c), undefined, 'a clean file is not written again');
});

test('4 bridge: without the Keystore the settings file is not touched', async () => {
  const text = JSON.stringify({ demoAccessKeyEnc: legacy('eyJold.demo.key') });
  assert.equal(await dropPlain(text, await keystoreCrypt(undefined)), undefined);
  assert.equal(await dropPlain('not json', await keystoreCrypt(fakeKeystore())), undefined);
});

// ---- 16: the tablet refuses ws:// itself, with a clear message ------------------------------------------------------------------

type Req = { kind: 'nats' | 'mqtt' | 'kafka'; url: string; credsFile?: string; caFile?: string };
const refuses = async (r: Req): Promise<string | undefined> => ((await import('../src/refuse.ts')) as { tabletRefuses(r: Req): string | undefined }).tabletRefuses(r);

test('16 the tablet connects over wss:// only — ws:// is refused with a clear message', async () => {
  for (const url of ['ws://broker.local:8080', 'WS://broker.local:9001/mqtt', ' ws://192.0.2.5:443 ']) {
    const why = await refuses({ kind: 'nats', url });
    assert.ok(why !== undefined, `${url} is not refused`);
    assert.match(why, /wss:\/\//);
    assert.match(why, /clear text|unencrypted|not encrypted/i);
  }
  assert.ok(await refuses({ kind: 'mqtt', url: 'ws://broker.local:9001/mqtt' }));
  assert.ok(await refuses({ kind: 'nats', url: 'wss://a.example:443,ws://b.example:80' }), 'a ws:// server in a list');
  assert.equal(await refuses({ kind: 'nats', url: 'wss://nats-demo.uns-as-code.com' }), undefined);
  assert.equal(await refuses({ kind: 'mqtt', url: ' WSS://broker.example/mqtt ' }), undefined);
  assert.equal(await refuses({ kind: 'nats', url: 'wss://a.example:443,wss://b.example:443' }), undefined);
});

test('16 what the tablet cannot dial stays refused (Kafka, TCP URLs, creds and CA files)', async () => {
  assert.match((await refuses({ kind: 'kafka', url: 'wss://x.example' }))!, /Kafka/);
  assert.match((await refuses({ kind: 'nats', url: 'nats://x.example:4222' }))!, /desktop/);
  assert.match((await refuses({ kind: 'nats', url: 'wss://x.example', credsFile: '/u.creds' }))!, /creds/);
  assert.match((await refuses({ kind: 'nats', url: 'wss://x.example', caFile: '/ca.pem' }))!, /CA/);
});

// ---- 7 + 11: the release workflows ----------------------------------------------------------------------------------------------

const yaml = createRequire(join(repo, 'package.json'))('js-yaml') as { load(s: string): unknown };
type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, unknown> };
type Job = { permissions?: Record<string, string> | string; env?: Record<string, unknown>; steps: Step[]; needs?: string | string[] };
type Workflow = { permissions?: Record<string, string> | string; env?: Record<string, unknown>; jobs: Record<string, Job> };
const workflows = ['android.yml', 'windows.yml'].map((f) => {
  const text = read(join(repo, '.github', 'workflows', f));
  return { f, text, wf: yaml.load(text) as Workflow };
});
const runsUntrusted = (j: Job) => j.steps.some((s) => /\b(npm|npx|gradlew)\b/.test(s.run ?? '') || /^actions\/(checkout|setup-node)@/.test(s.uses ?? ''));
const writes = (p: Job['permissions'] | undefined) => p === 'write-all' || (typeof p === 'object' && Object.values(p).some((v) => v === 'write'));
const mentionsToken = (o: unknown) => /github\.token|secrets\.GITHUB_TOKEN|GH_TOKEN|GITHUB_TOKEN/.test(JSON.stringify(o ?? {}));

for (const { f, text, wf } of workflows) {
  test(`7 ${f}: every action is pinned to a full commit SHA, with its version in a comment`, () => {
    const uses = [...text.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)];
    assert.ok(uses.length > 0);
    for (const m of uses) {
      assert.match(m[1]!, /^[\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}$/, `${m[1]} is not pinned to a commit`);
      assert.match(m[2]!, /#\s*v\d+\.\d+\.\d+/, `${m[1]}: the version comment is missing`);
    }
  });

  // PIN MOVED 24.12.2026: the tablet build needs Node 24 (Capacitor 9's cli: engines >=24); the Windows build stays on 22
  const node = f === 'android.yml' ? '24' : '22';
  test(`7 ${f}: Node ${node} for the build`, () => {
    const nodes = Object.values(wf.jobs).flatMap((j) => j.steps).filter((s) => /^actions\/setup-node@/.test(s.uses ?? ''));
    assert.ok(nodes.length > 0);
    for (const s of nodes) assert.equal(String(s.with?.['node-version']), node);
  });

  test(`7 ${f}: the build runs with contents: read, no token in git config, no token or secret in reach`, () => {
    assert.ok(!writes(wf.permissions), 'no write permission for the whole workflow');
    assert.ok(!mentionsToken(wf.env) && !/secrets\./.test(JSON.stringify(wf.env ?? {})), 'no token in the workflow env');
    const builds = Object.entries(wf.jobs).filter(([, j]) => runsUntrusted(j));
    assert.ok(builds.length > 0);
    for (const [name, j] of builds) {
      assert.deepEqual(j.permissions, { contents: 'read' }, `${name}: permissions`);
      assert.ok(!mentionsToken(j.env) && !j.steps.some((s) => mentionsToken(s.env) || mentionsToken(s.with)), `${name}: a token in the build job`);
      // owner 26.11.2026: the one exception is the demo's activation code (EXPLORER_ACTIVATION_CODE) — it is in every public download (the
      // zip's explorer-defaults.json), so it is no secret against the build; it only stays out of the repo. Signing keys and tokens stay out.
      assert.doesNotMatch(JSON.stringify(j).replace(/secrets\.EXPLORER_ACTIVATION_CODE\b/g, ''), /secrets\./, `${name}: a secret (signing key) where npm install scripts run`);
      for (const s of j.steps.filter((x) => /^actions\/checkout@/.test(x.uses ?? ''))) assert.equal(s.with?.['persist-credentials'], false, `${name}: checkout keeps the token in .git/config`);
      for (const s of j.steps.filter((x) => /^actions\/upload-artifact@/.test(x.uses ?? ''))) assert.equal(String(s.with?.['retention-days']), '1', `${name}: the hand-over artifact lives one day at most`);
    }
  });

  test(`7 ${f}: the write token only in the job that uploads — which builds nothing — and there only in the steps that call gh`, () => {
    const writers = Object.entries(wf.jobs).filter(([, j]) => writes(j.permissions));
    assert.equal(writers.length, 1, 'one job may write');
    const [name, j] = writers[0]!;
    assert.ok(!runsUntrusted(j), `${name} checks out or builds`);
    assert.ok(j.needs !== undefined, `${name} waits for the build`);
    assert.ok(!mentionsToken(j.env), `${name}: the token in the job env`);
    for (const s of j.steps) if (mentionsToken(s.env)) assert.match(s.run ?? '', /\bgh\b/, `${name}: a token for a step that does not call gh`);
    assert.ok(j.steps.some((s) => mentionsToken(s.env)), `${name}: no step gets the token`);
  });

  test(`11 ${f}: a SHA-256 file goes to the release next to each file`, () => {
    const up = Object.values(wf.jobs).filter((j) => writes(j.permissions)).flatMap((j) => j.steps).map((s) => s.run ?? '').join('\n');
    assert.match(up, /sha256sum/);
    assert.match(up, /gh release upload[^\n]*\.sha256/);
  });
}

test('7 android.yml builds the tag it attaches to (also when started by hand)', () => {
  const wf = workflows.find((w) => w.f === 'android.yml')!.wf;
  const co = Object.values(wf.jobs).flatMap((j) => j.steps).filter((s) => /^actions\/checkout@/.test(s.uses ?? ''));
  assert.ok(co.length > 0);
  for (const s of co) assert.equal(s.with?.['ref'], '${{ inputs.tag || github.ref_name }}');
});

test('7 android.yml: the signing secrets only in the job that uploads (never where npm install scripts run)', () => {
  const wf = workflows.find((w) => w.f === 'android.yml')!.wf;
  for (const [name, j] of Object.entries(wf.jobs)) {
    if (/ANDROID_KEYSTORE/.test(JSON.stringify(j))) assert.ok(!runsUntrusted(j) && writes(j.permissions), `${name} holds the signing key`);
  }
  assert.ok(Object.values(wf.jobs).some((j) => /secrets\.ANDROID_KEYSTORE_B64/.test(JSON.stringify(j))), 'signing with the secrets when they exist stays');
});
