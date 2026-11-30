// Desktop oracle 0.2.21 "the installer and the sign-in open a visible window" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it.
// Owner 19.11.2026 ~08:20Z UTC (demo laptop): "es geht kein fenster auf". Measured there: the PowerShell started hidden (as the app starts it)
// handed "hidden" on to the window it opened, and the quotes inside -Command were mangled; with -EncodedCommand and -WindowStyle Normal the
// window opened (the installer ran in it).
//   W1 Windows install: powershell -NoProfile -EncodedCommand <outer>; outer (decoded) = Start-Process powershell -WindowStyle Normal with
//      -NoExit, -ExecutionPolicy Bypass, -EncodedCommand <inner>; inner (decoded) runs irm https://claude.ai/install.ps1 | iex, then the
//      installed %USERPROFILE%\.local\bin\claude.exe
//   W2 Windows sign-in: the same shape; the inner runs & '<the found path>' (a quote in the path doubled once)
//   W3 nothing from the page: claudeInstall/claudeSignIn take no argument into the command
import { test } from 'node:test';
import assert from 'node:assert/strict';

const run = await import('../src/main/compare-run.ts');
const dec = (b64: string) => Buffer.from(b64, 'base64').toString('utf16le');
function capture(f: (spawn: never) => { ok: boolean }): string[] {
  const calls: string[][] = [];
  const spawn = ((cmd: string, args: string[]) => { calls.push([cmd, ...args]); return { on: () => undefined, unref: () => undefined }; }) as never;
  assert.equal(f(spawn).ok, true);
  assert.equal(calls.length, 1);
  return calls[0]!;
}
function layers(call: string[]): { outer: string; inner: string } {
  assert.match(call[0]!, /powershell/i);
  const i = call.indexOf('-EncodedCommand');
  assert.ok(i > 0, call.join(' '));
  const outer = dec(call[i + 1]!);
  assert.match(outer, /^Start-Process powershell -WindowStyle Normal -ArgumentList '-NoExit','-ExecutionPolicy','Bypass','-EncodedCommand','[A-Za-z0-9+\/=]+'$/);
  const inner = dec(/'-EncodedCommand','([A-Za-z0-9+\/=]+)'/.exec(outer)![1]!);
  return { outer, inner };
}

test('W1 Windows install: encoded, visible', () => {
  const { inner } = layers(capture((s) => run.installClaudeCode(s, 'win32')));
  assert.match(inner, /irm https:\/\/claude\.ai\/install\.ps1 \| iex/);
  assert.match(inner, /\$env:USERPROFILE\\\.local\\bin\\claude\.exe/);
});

test('W2 Windows sign-in: encoded, visible, the path quoted once', () => {
  const p = "C:\\Users\\o'neil\\.local\\bin\\claude.exe";
  const { inner } = layers(capture((s) => run.signInClaudeCode(s, 'win32', p)));
  assert.ok(inner.includes("& 'C:\\Users\\o''neil\\.local\\bin\\claude.exe'"), inner);
});

test('W3 nothing from the page', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const calls: string[][] = [];
  const spawn = ((cmd: string, args: string[]) => { calls.push([cmd, ...args]); return { on: () => undefined, unref: () => undefined }; }) as never;
  const h = createHandlers({ claude: { find: () => '/opt/x/claude', spawn, workDir: '/tmp/none' } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<{ ok: boolean }>>;
  await h['claudeInstall']!('evil; rm -rf /');
  await h['claudeSignIn']!('evil; rm -rf /');
  const all = calls.map((c) => c.map((x) => (/^[A-Za-z0-9+\/=]{40,}$/.test(x) ? dec(x) : x)).join(' ')).join('\n');
  assert.ok(!all.includes('rm -rf'), all);
});
