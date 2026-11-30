// Desktop oracle 0.2.19 rc4 "Set up Claude" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 on Windows: `claude mcp add …` → "Die Benennung 'claude' wurde nicht … erkannt" · "aber dann passt die Anleitung nicht".
// The tab assumed Claude Code. Most users have Claude Desktop. The app carries what Claude needs and the tab says both ways:
//   C1 the build puts the Claude Desktop extension and the skill into the app: dist/claude/uns-explorer.mcpb (zip with manifest.json and
//      server/index.js from apps/claude-desktop) and dist/claude/unsac-context.zip (zip whose top folder is unsac-context/ with SKILL.md
//      and references/*.md from skills/unsac-context — nothing else: no oracle/, no evals, no results)
//   C2 handler claudeAsset(kind: 'extension' | 'skill', target: string) copies that file to target (the path the save dialog gave) →
//      { ok: true, path }; an unknown kind → { ok: false, message }; it never writes anywhere else
//   C3 the page (dist/index.html, tab MCP / Claude) has a section "Claude Desktop" BEFORE "Claude Code": buttons #claude-save-ext and
//      #claude-save-skill; the steps name "Settings → Extensions" and "Settings → Capabilities"; the Claude Code part says Claude Code must
//      be installed and shows the install commands for Windows (irm https://claude.ai/install.ps1 | iex) and macOS / Linux
//      (curl -fsSL https://claude.ai/install.sh | bash) before the `claude mcp add` line
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'ux-claude-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const list = (zip: string) => execFileSync('python3', ['-c', 'import sys,zipfile;print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))', zip]).toString().trim().split('\n').sort();

test('C1 the build carries the extension and the skill', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const ext = join(app, 'dist', 'claude', 'uns-explorer.mcpb'), skill = join(app, 'dist', 'claude', 'unsac-context.zip');
  assert.ok(existsSync(ext) && existsSync(skill));
  assert.deepEqual(list(ext), ['manifest.json', 'server/index.js']);
  const s = list(skill);
  assert.ok(s.includes('unsac-context/SKILL.md'), s.join(','));
  assert.ok(s.every((f) => f === 'unsac-context/SKILL.md' || /^unsac-context\/references\/[^/]+\.md$/.test(f) || f.endsWith('/')), `only SKILL.md and references: ${s.join(',')}`);
  assert.ok(s.some((f) => f.startsWith('unsac-context/references/')));
});

test('C2 claudeAsset copies the file the user asked for, nothing else', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as { claudeAsset(kind: string, target: string): Promise<{ ok: boolean; path?: string; message?: string }> };
  const t1 = join(tmp, 'a.mcpb'), t2 = join(tmp, 'b.zip');
  assert.deepEqual(await h.claudeAsset('extension', t1), { ok: true, path: t1 });
  assert.deepEqual(readFileSync(t1), readFileSync(join(app, 'dist', 'claude', 'uns-explorer.mcpb')));
  assert.deepEqual(await h.claudeAsset('skill', t2), { ok: true, path: t2 });
  const bad = await h.claudeAsset('other', join(tmp, 'c'));
  assert.equal(bad.ok, false);
  assert.ok(!existsSync(join(tmp, 'c')));
});

test('C3 the tab: Claude Desktop first, then Claude Code with its install', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const view = html.slice(html.indexOf('id="view-mcp"'));
  const desk = view.indexOf('Claude Desktop'), code = view.indexOf('Claude Code');
  assert.ok(desk > 0 && code > desk, 'Claude Desktop before Claude Code');
  for (const id of ['claude-save-ext', 'claude-save-skill']) assert.ok(view.includes(`id="${id}"`), id);
  assert.ok(/Settings\s*→\s*Extensions/.test(view) && /Settings\s*→\s*Capabilities/.test(view));
  assert.ok(view.includes('irm https://claude.ai/install.ps1 | iex') && view.includes('curl -fsSL https://claude.ai/install.sh | bash'));
  assert.ok(view.indexOf('install.ps1') < view.indexOf('id="mcp-add"'), 'the install before the claude mcp add line');
});
