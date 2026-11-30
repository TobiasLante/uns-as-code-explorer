// Finding 12 oracle (security audit 0.2.14): linux/install-desktop-entry.sh — the desktop entry started the app with --no-sandbox
// (no OS sandbox). Now the script asks ONCE for sudo to make chrome-sandbox root-owned with mode 4755; then the entry starts the app
// WITHOUT --no-sandbox. Declined, failed, a nosuid mount or no helper: the entry keeps --no-sandbox and the script warns clearly.
// The script runs for real; sudo, stat, findmnt and id are stubs on PATH (no root needed), the entry goes to a temporary XDG_DATA_HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dirname, '..', 'linux', 'install-desktop-entry.sh');
const linuxOnly = { skip: process.platform !== 'linux' ? 'the script is for Linux' : false };

function run(o: { sandbox?: 'user' | 'root4755' | 'missing'; sudo?: 'ok' | 'fail'; mount?: string }) {
  const root = mkdtempSync(join(tmpdir(), 'ux-entry-'));
  const app = join(root, 'UNS-as-Code-Explorer-linux'), bin = join(root, 'bin'), state = join(root, 'state');
  for (const d of [app, bin, state]) mkdirSync(d, { recursive: true });
  copyFileSync(SCRIPT, join(app, 'install-desktop-entry.sh'));
  writeFileSync(join(app, 'uns-as-code-explorer'), '#!/bin/sh\n'); chmodSync(join(app, 'uns-as-code-explorer'), 0o755);
  writeFileSync(join(app, 'icon.png'), '');
  if (o.sandbox !== 'missing') writeFileSync(join(app, 'chrome-sandbox'), '');
  writeFileSync(join(state, 'owner-mode'), o.sandbox === 'root4755' ? '0 4755' : '1000 755');
  const stub = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  // stat -c '%u %a' <file>: the owner and mode the stub state says; sudo: logged, then it "works" (root, 4755) or fails
  stub('stat', `cat "${state}/owner-mode"`);
  stub('sudo', `echo "$*" >> "${state}/sudo.log"\n${o.sudo === 'ok' ? `printf '0 4755' > "${state}/owner-mode"; exit 0` : 'exit 1'}`);
  stub('findmnt', `echo "${o.mount ?? 'rw,relatime'}"`);
  stub('id', 'echo 1000');
  stub('update-desktop-database', 'exit 0');
  const r = spawnSync('sh', [join(app, 'install-desktop-entry.sh')], {
    encoding: 'utf8', input: '',
    env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? '/usr/bin:/bin'}`, HOME: join(root, 'home'), XDG_DATA_HOME: join(root, 'data') },
  });
  const entryFile = join(root, 'data', 'applications', 'uns-as-code-explorer.desktop');
  const entry = existsSync(entryFile) ? readFileSync(entryFile, 'utf8') : '';
  const sudoCalls = existsSync(join(state, 'sudo.log')) ? readFileSync(join(state, 'sudo.log'), 'utf8').trim().split('\n').filter(Boolean) : [];
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? ''), stderr: r.stderr ?? '', exec: /^Exec=(.*)$/m.exec(entry)?.[1] ?? '', sudoCalls, app };
}

test('sudo works: asked once, chrome-sandbox root-owned 4755, the entry starts WITHOUT --no-sandbox', linuxOnly, () => {
  const r = run({ sandbox: 'user', sudo: 'ok' });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.sudoCalls.length, 1, 'sudo is asked once');
  assert.match(r.sudoCalls[0]!, /chown root:root/);
  assert.match(r.sudoCalls[0]!, /chmod 4755/);
  assert.ok(r.sudoCalls[0]!.includes(join(r.app, 'chrome-sandbox')), r.sudoCalls[0]);
  assert.equal(r.exec, `"${join(r.app, 'uns-as-code-explorer')}" %U`);
  assert.doesNotMatch(r.out, /WARNING/);
});

test('sudo declined or failed: the entry keeps --no-sandbox, and a clear warning says so and how to fix it', linuxOnly, () => {
  const r = run({ sandbox: 'user', sudo: 'fail' });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.sudoCalls.length, 1, 'asked once, not again');
  assert.equal(r.exec, `"${join(r.app, 'uns-as-code-explorer')}" --no-sandbox %U`);
  assert.match(r.stderr, /WARNING.*--no-sandbox/);
  assert.match(r.stderr, /chown root:root/, 'the warning gives the commands to turn the sandbox on later');
});

test('chrome-sandbox already root-owned with 4755: no sudo, no --no-sandbox', linuxOnly, () => {
  const r = run({ sandbox: 'root4755' });
  assert.deepEqual(r.sudoCalls, []);
  assert.equal(r.exec, `"${join(r.app, 'uns-as-code-explorer')}" %U`);
});

test('a nosuid mount (the setuid bit would do nothing) or no chrome-sandbox: no sudo, --no-sandbox with a warning', linuxOnly, () => {
  const nosuid = run({ sandbox: 'user', sudo: 'ok', mount: 'rw,nosuid,nodev,relatime' });
  assert.deepEqual(nosuid.sudoCalls, []);
  assert.match(nosuid.exec, / --no-sandbox %U$/);
  assert.match(nosuid.stderr, /nosuid/);
  const missing = run({ sandbox: 'missing', sudo: 'ok' });
  assert.deepEqual(missing.sudoCalls, []);
  assert.match(missing.exec, / --no-sandbox %U$/);
  assert.match(missing.stderr, /WARNING/);
});
