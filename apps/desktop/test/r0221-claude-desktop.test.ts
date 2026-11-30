// Desktop oracle 0.2.21 "Claude Code from Claude Desktop, live — never a video" (opt-b3, 18.11.2026) — written BEFORE the code; never edit
// it to make it pass. Owner 18.11.2026 (direct, on the Windows demo laptop with only Claude Desktop): "ich will claude code im desktop und
// kein video" · "es ist das verschissene kack video" (rc3 found no Claude Code there and showed the shipped recording).
//   K1 no recording travels with the app; without an own run, "Replay last run" has nothing (undefined)
//   K2 the stage never shows a recording by itself: compareReplay is called from the Replay button only
//   K3 Windows: the Claude Code of Claude Desktop is found wherever Desktop keeps it — any folder named claude-code (any case) up to a few
//      levels below %APPDATA%\Claude, %LOCALAPPDATA%\AnthropicClaude, %LOCALAPPDATA%\Claude, %LOCALAPPDATA%\Programs: its newest version's
//      claude.exe, or a claude.exe in it; the Desktop app's own Claude.exe (outside a claude-code folder) is never taken, nothing is run to
//      find out; a PATH entry under WindowsApps (Desktop's alias) is skipped
//   K4 one click installs Claude Code: claudeInstall() opens a visible window with Anthropic's official installer and then "claude" to sign
//      in — Windows: PowerShell with irm https://claude.ai/install.ps1 | iex; macOS/Linux: a terminal with curl -fsSL https://claude.ai/install.sh
//      | bash; the command is fixed (nothing from the page goes into it)
//   K5 the page: Set-up has #cc-install and #cc-recheck
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-ccd-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const run = await import('../src/main/compare-run.ts');
type H = Record<string, (...a: unknown[]) => Promise<any>>;

// SPEC CHANGE (owner 18.11.2026 ~20:50Z UTC: "und du schmeisst die videos zu 100% raus"): K1/K2 withdrawn — there is no replay at all (r0221-no-recordings)
test.skip('K1 no recording ships; Replay has nothing without an own run (withdrawn)', async () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  assert.ok(!existsSync(join(app, 'dist', 'claude', 'recordings')), 'no recordings in the app');
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => undefined, spawn: (() => { throw new Error('no'); }) as never, workDir: join(dir, 'w1') } } as never) as unknown as H;
  assert.equal(await h['compareReplay']!(), undefined);
});

test.skip('K2 a recording only from the Replay button (withdrawn)', () => {
  const src = readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8');
  const calls = src.split('compareReplay(').length - 1;
  assert.equal(calls, 1, 'one call');
  assert.match(src, /stage-replay[^\n]*compareReplay\(/);
});

// SPEC CHANGE (owner 19.11.2026 ~07:10Z UTC on the demo laptop: "das mit dem login geht null"; measured there 18./19.11.: Claude Desktop's own
// Claude Code hangs when started from outside, even --version, and does not take a sign-in): its copy is never used — withdrawn, see
// r0221-standalone-only
test.skip('K3 Windows: Desktop\'s Claude Code wherever it keeps it, never the Desktop app (withdrawn)', () => {
  const W = 'C:\\Users\\u\\AppData';
  const tree: Record<string, string[]> = {
    [`${W}\\Roaming\\Claude`]: ['Cache', 'Claude Code', 'config.json'],
    [`${W}\\Roaming\\Claude\\Claude Code`]: ['bin'],
    [`${W}\\Roaming\\Claude\\Claude Code\\bin`]: ['claude-code'],
    [`${W}\\Roaming\\Claude\\Claude Code\\bin\\claude-code`]: ['2.1.300', '2.1.331'],
    [`${W}\\Local\\AnthropicClaude`]: ['app-1.0.9', 'Claude.exe'],
    [`${W}\\Local\\AnthropicClaude\\app-1.0.9`]: ['Claude.exe', 'resources'],
  };
  const files = new Set([`${W}\\Roaming\\Claude\\Claude Code\\bin\\claude-code\\2.1.331\\claude.exe`, `${W}\\Roaming\\Claude\\Claude Code\\bin\\claude-code\\2.1.300\\claude.exe`,
    `${W}\\Local\\AnthropicClaude\\Claude.exe`, `${W}\\Local\\AnthropicClaude\\app-1.0.9\\Claude.exe`, 'C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps\\claude.exe']);
  const env = { PATH: 'C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps', USERPROFILE: 'C:\\Users\\u', APPDATA: `${W}\\Roaming`, LOCALAPPDATA: `${W}\\Local` };
  const p = run.findClaude(env, 'win32', (f: string) => files.has(f), (d: string) => tree[d] ?? []);
  assert.equal(p, `${W}\\Roaming\\Claude\\Claude Code\\bin\\claude-code\\2.1.331\\claude.exe`);
  // only the Desktop app: nothing
  files.delete(`${W}\\Roaming\\Claude\\Claude Code\\bin\\claude-code\\2.1.331\\claude.exe`); files.delete(`${W}\\Roaming\\Claude\\Claude Code\\bin\\claude-code\\2.1.300\\claude.exe`);
  assert.equal(run.findClaude(env, 'win32', (f: string) => files.has(f), (d: string) => tree[d] ?? []), undefined);
});

// SPEC CHANGE (measured on the owner's demo laptop 19.11.2026 ~08:25Z UTC, owner: "es geht kein fenster auf"): started from the app, the
// window inherited "hidden" and the command's quotes were mangled — the command now goes encoded (-EncodedCommand) with -WindowStyle Normal;
// the readable-text check is withdrawn, r0221-visible-window checks the decoded commands
test.skip('K4 one click installs Claude Code, with a fixed command (withdrawn)', async () => {
  const calls: { cmd: string; args: string[] }[] = [];
  const spawn = ((cmd: string, args: string[]) => { calls.push({ cmd, args }); return { on: () => undefined, unref: () => undefined }; }) as never;
  for (const [platform, re] of [['win32', /powershell[\s\S]*irm https:\/\/claude\.ai\/install\.ps1 \| iex[\s\S]*claude/i], ['darwin', /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash[\s\S]*claude/], ['linux', /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash[\s\S]*claude/]] as const) {
    calls.length = 0;
    const r = run.installClaudeCode(spawn, platform);
    assert.equal(r.ok, true, platform);
    assert.ok(calls.length === 1 && re.test([calls[0]!.cmd, ...calls[0]!.args].join(' ')), `${platform}: ${JSON.stringify(calls)}`);
  }
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => undefined, spawn, workDir: join(dir, 'w4') } } as never) as unknown as H;
  calls.length = 0;
  assert.equal((await h['claudeInstall']!('anything; rm -rf /')).ok, true);
  assert.ok(!JSON.stringify(calls).includes('rm -rf'), 'nothing from the page');
});

test('K5 the page has the buttons', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(/id="cc-install"/.test(html) && /id="cc-recheck"/.test(html));
});

// K6 (measured on the owner's demo laptop 18.11.2026 ~20:30Z UTC, Claude Desktop with its Code tab): Desktop keeps Claude Code at
// %APPDATA%\Claude\claude-code\<version>\<build hash>\claude.exe — one folder deeper than reported; next to it claude-code-sessions and
// claude-code-vm (not Claude Code itself)
// SPEC CHANGE (owner 19.11.2026 ~07:10Z UTC on the demo laptop: "das mit dem login geht null"; measured there 18./19.11.: Claude Desktop's own
// Claude Code hangs when started from outside, even --version, and does not take a sign-in): its copy is never used — withdrawn, see
// r0221-standalone-only
test.skip('K6 the layout on the demo laptop: <version>\\<hash>\\claude.exe (withdrawn)', () => {
  const R = 'C:\\Users\\u\\AppData\\Roaming';
  const tree: Record<string, string[]> = {
    [`${R}\\Claude`]: ['claude-code', 'claude-code-sessions', 'claude-code-vm', 'logs'],
    [`${R}\\Claude\\claude-code`]: ['2.1.326'],
    [`${R}\\Claude\\claude-code\\2.1.326`]: ['d31a4581af92'],
    [`${R}\\Claude\\claude-code\\2.1.326\\d31a4581af92`]: ['claude.exe'],
  };
  const files = new Set([`${R}\\Claude\\claude-code\\2.1.326\\d31a4581af92\\claude.exe`]);
  const p = run.findClaude({ PATH: '', USERPROFILE: 'C:\\Users\\u', APPDATA: R, LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'win32', (f: string) => files.has(f), (d: string) => tree[d] ?? []);
  assert.equal(p, `${R}\\Claude\\claude-code\\2.1.326\\d31a4581af92\\claude.exe`);
});
