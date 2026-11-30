// Desktop oracle 0.2.21 "Compare with Claude Desktop" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 (direct): "wir verwenden claude desktop. das haben die user zu 100 prozent" · "im explorer fügen wir nix ein … wir kopieren
// die frage und dann zwei fenster oder hintereinander. im claude desktop müsste nur ein toggle on/off sein" · "live ist nur mit claude code
// (steht dort oben dann auch klar) — doch der explorer muss dann die skills und alles automatisch installieren" → "so machen wir das".
//   D1 the extension carries the skill: the MCP server's instructions (every client, Claude Desktop included) hold the unsac-context skill
//      (SKILL.md without its front matter, and its references) — Claude Desktop needs no separate skill
//   D2 the stage offers three ways: two windows in Claude Desktop, one after the other in Claude Desktop, live (says it needs Claude Code);
//      a button copies the question; nothing is pasted back into the Explorer (no answer field)
//   D3 one after the other: step 1 switches the plant context off and copies the question, step 2 switches it on and copies it again
//   D4 "Set up in Claude Desktop": the extension is saved to a file and opened, so Claude Desktop asks to install it — one click
//   D5 the calls of Claude (Claude Desktop or any client) show live on the stage (#stage-feed)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-dmodes-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('D1 the server\'s instructions carry the skill', async () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claudeDir: join(app, 'dist', 'claude'), mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 } } as never) as unknown as H;
  let st: any;
  for (let i = 0; i < 50; i++) { st = await h['mcpStatus']!(); if (st.running) break; await wait(100); }
  assert.ok(st.running, JSON.stringify(st));
  const c = new Client({ name: 'any', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${st.port}/mcp`)));
  const ins = c.getInstructions() ?? '';
  await c.close();
  const skill = readFileSync(join(root, 'skills', 'unsac-context', 'SKILL.md'), 'utf8');
  const body = skill.replace(/^---[\s\S]*?\n---\n/, '');
  const firstHeading = /^# .+$/m.exec(body)![0];
  assert.ok(ins.includes(firstHeading), 'the skill\'s body');
  assert.ok(!ins.includes('description: Gives manufacturing work'), 'not its front matter');
  for (const f of ['output-format.md', 'relations.md', 'routes.md', 'unknowns.md']) {
    const ref = readFileSync(join(root, 'skills', 'unsac-context', 'references', f), 'utf8');
    const line = ref.split('\n').find((l) => l.trim().length > 30)!.trim();
    assert.ok(ins.includes(line), `reference ${f}`);
  }
});

test('D2 three ways, a copy button, no answer field', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const stage = html.slice(html.indexOf('id="compare-stage"'), html.indexOf('</section>', html.indexOf('id="compare-stage"')));
  for (const m of ['desktop-two', 'desktop-seq', 'live']) assert.ok(stage.includes(`data-mode="${m}"`), m);
  assert.match(stage, /data-mode="live"[^>]*>[^<]*Claude Code/);
  assert.ok(stage.includes('id="stage-copy"'));
  assert.ok(!/<textarea/i.test(stage), 'nothing pasted back');
});

test('D3 one after the other: off then on, each with the question copied', () => {
  const src = readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8');
  const s1 = /stage-step1[\s\S]{0,600}?setClaudeContext\(false\)[\s\S]{0,400}?copy/i.exec(src);
  const s2 = /stage-step2[\s\S]{0,600}?setClaudeContext\(true\)[\s\S]{0,400}?copy/i.exec(src);
  assert.ok(s1 && s2, 'step 1 switches off and copies, step 2 switches on and copies');
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(html.includes('id="stage-step1"') && html.includes('id="stage-step2"'));
});

test('D4 Set up in Claude Desktop: the extension is opened to install', async () => {
  const opened: string[] = [];
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claudeDir: join(app, 'dist', 'claude'), openFile: async (p: string) => { opened.push(p); return ''; }, tempDir: dir } as never) as unknown as H;
  const r = await h['claudeDesktopSetup']!();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(opened.length, 1);
  assert.ok(opened[0]!.endsWith('.mcpb') && existsSync(opened[0]!));
  assert.ok(readFileSync(opened[0]!).equals(readFileSync(join(app, 'dist', 'claude', 'uns-explorer.mcpb'))));
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(html.includes('id="claude-desktop-setup"'));
});

test('D5 the calls show live on the stage', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(html.includes('id="stage-feed"'));
  assert.match(readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8'), /mcpStatus\(\)[\s\S]{0,400}calls/);
});

// D6 (opt-81, 18.11.: the desktop picture still said "Two Claude Code sessions … at the same moment"): the stage's footer follows the way —
// the Desktop ways name Claude Desktop and never "Claude Code sessions"; live names the two Claude Code sessions; the CSS shows only the
// footer of the chosen way
test('D6 the footer follows the way', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const feet = [...html.matchAll(/<p class="stage-foot ([^"]+)">([\s\S]*?)<\/p>/g)].map((m) => ({ cls: m[1]!, text: m[2]! }));
  const desk = feet.find((f) => /desktop-only/.test(f.cls)), live = feet.find((f) => /live-only/.test(f.cls));
  assert.ok(desk && live && feet.length === 2, JSON.stringify(feet));
  assert.match(desk!.text, /Claude Desktop/);
  assert.ok(!/Claude Code sessions|same moment/.test(desk!.text), desk!.text);
  assert.match(live!.text, /Claude Code sessions/);
  const css = readFileSync(join(app, 'dist', 'style.css'), 'utf8');
  assert.match(css, /\.stage \.live-only, \.stage \.desktop-only[^{]*\{ display: none; \}/);
  assert.match(css, /\.stage\.mode-live \.live-only \{ display: revert; \}/);
  assert.match(css, /\.stage\.mode-desktop-two \.desktop-only, \.stage\.mode-desktop-seq \.desktop-only \{ display: revert; \}/);
});
