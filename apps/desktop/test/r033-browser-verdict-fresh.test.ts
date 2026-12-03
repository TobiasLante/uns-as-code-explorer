// 0.3.2 hotfix — owner 03.12.2026: "ich hatte es aber schon zwei mal heute, ich vermute immer, wenn ich nach mehr als 2 stunden den
// Explorer aufrufe erscheint das" ("beim ersten Aufruf kommt die Fehlermeldung — egal was man macht. beim zweiten Start des Programms geht
// es"). After 2 hours the demo key ends; the reconnect runs in the same process. 0.3.1 took the browser's verdict only for the one server
// certificate Chromium had validated at the first connection, never asked again, and lost the verdict altogether once the system named a
// proxy (Node's setGlobalProxyFromEnv replaces the global dispatcher). Written BEFORE the code; the case runs in the app's runtime
// (browser-verdict-case.ts):
//   V1 the inspection hands out another certificate for the host (same company chain): the reconnect opens
//   V2 the remembered verdict is of another network (home ↔ office): the app asks the browser again and opens
//   V3 with the system's proxy the browser's verdict still decides (through the proxy)
//   N1–N3 never more than a browser takes: another CA's certificate, an expired one, one for another host stay refused
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const electron = join(app, '..', '..', 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron');

test('V1–V3, N1–N3 the browser\'s verdict is asked afresh: a new certificate of the company chain, a changed network and a proxy open; nothing a browser refuses does', { timeout: 120_000 }, () => {
  assert.ok(existsSync(electron), `the app's runtime is missing (${electron}) — npm ci installs Electron`);
  const raw = execFileSync(electron, ['--import', 'tsx', join(app, 'test', 'browser-verdict-case.ts')], { cwd: app, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 110_000 });
  const cases = raw.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as { case: string; ok: boolean });
  for (const want of ['first', 'V1-rotated', 'V2-network-changed', 'N1-other-ca', 'N2-expired', 'N3-other-host', 'V3-proxy']) assert.ok(cases.some((c) => c.case === want), `case ${want} did not run:\n${raw}`);
  assert.deepEqual(cases.filter((c) => !c.ok), [], JSON.stringify(cases, null, 1));
});
