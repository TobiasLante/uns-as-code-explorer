// Desktop oracle 0.2.21 "only a standalone Claude Code" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19.11.2026 ~07:10Z UTC (direct, demo laptop): "das mit dem login geht null". Measured on the laptop: the Claude Code Claude Desktop keeps
// (%APPDATA%\Claude\claude-code\<version>\<hash>\claude.exe) hangs when started from outside and takes no sign-in; Anthropic documents the
// standalone install (and its sign-in on first start) as the way to use Claude Code outside Desktop.
//   T1 findClaude never returns Claude Desktop's copy (Windows %APPDATA%\Claude\claude-code\…, macOS ~/Library/Application Support/Claude/
//      claude-code/…), also when it is the only one — then nothing is found and Set-up offers "Install Claude Code…"
//   T2 a standalone install is found: %USERPROFILE%\.local\bin\claude.exe (Windows), ~/.local/bin/claude (macOS, Linux), the PATH
//   T3 Set-up says how: Install Claude Code… (Anthropic's installer, then the sign-in in the browser on first start) — the page names the
//      browser sign-in; the "Sign in" button stays for a standalone install
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const run = await import('../src/main/compare-run.ts');

test('T1 Claude Desktop\'s copy is never taken', () => {
  const R = 'C:\\Users\\u\\AppData\\Roaming';
  const tree: Record<string, string[]> = { [`${R}\\Claude`]: ['claude-code'], [`${R}\\Claude\\claude-code`]: ['2.1.326'], [`${R}\\Claude\\claude-code\\2.1.326`]: ['d31a4581af92'] };
  const files = new Set([`${R}\\Claude\\claude-code\\2.1.326\\d31a4581af92\\claude.exe`, `${R}\\Claude\\claude-code\\2.1.326\\claude.exe`]);
  assert.equal(run.findClaude({ PATH: '', USERPROFILE: 'C:\\Users\\u', APPDATA: R, LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'win32', (f: string) => files.has(f), (d: string) => tree[d] ?? []), undefined);
  const mac = '/Users/u/Library/Application Support/Claude/claude-code/2.1.327/claude';
  assert.equal(run.findClaude({ PATH: '', HOME: '/Users/u' }, 'darwin', (f: string) => f === mac, (d: string) => (d.endsWith('claude-code') ? ['2.1.327'] : [])), undefined);
});

test('T2 a standalone install is found', () => {
  const w = 'C:\\Users\\u\\.local\\bin\\claude.exe';
  assert.equal(run.findClaude({ PATH: '', USERPROFILE: 'C:\\Users\\u', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', (f: string) => f === w, () => []), w);
  assert.equal(run.findClaude({ PATH: '', HOME: '/home/u' }, 'linux', (f: string) => f === '/home/u/.local/bin/claude', () => []), '/home/u/.local/bin/claude');
  assert.equal(run.findClaude({ PATH: 'C:\\tools', USERPROFILE: 'C:\\Users\\u' }, 'win32', (f: string) => f === 'C:\\tools\\claude.exe', () => []), 'C:\\tools\\claude.exe');
});

test('T3 Set-up says how', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const setup = html.slice(html.indexOf('id="mcp-setup"'), html.indexOf('id="mcp-compare"'));
  assert.ok(setup.includes('id="cc-install"') && setup.includes('id="cc-signin"'));
  assert.match(setup, /browser/i);
  assert.ok(!/Claude Desktop brings/.test(setup), 'no hint at Desktop\'s own copy');
});
