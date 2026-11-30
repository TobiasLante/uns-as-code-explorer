// Desktop oracle 0.2.19 rc4 "Claude for Manufacturing" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "die links und das einfach installieren kommt in den explorer und wir testen die mal gegen unseren unsac-context" ·
// "ja, mach das in einer neuen version rc4 fertig". Anthropic's plugin (Apache-2.0, anthropics/claude-plugins-official,
// plugins/claude-for-manufacturing, 17 skills: 8D/CAPA, NCR, breakdowns, morning report, quotes) works best with the plant context of
// unsac-context. The tab "MCP / Claude" tells how to get it — links and copyable install lines; the app installs nothing itself.
//   M1 dist/index.html, view-mcp: a section headed "Claude for Manufacturing" with
//      - the link https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-for-manufacturing
//      - the link https://claude.com/blog/claude-for-manufacturing
//      - Claude Code: the lines "/plugin marketplace add anthropics/claude-plugins-official" and
//        "/plugin install claude-for-manufacturing@claude-plugins-official", each with a copy button (class mcp-copy, as #mcp-add)
//      - Claude Desktop / Cowork: the link https://claude.com/plugins and the note that Anthropic offers it on Team and Enterprise plans
//      - a sentence that unsac-context gives its skills the plant context (the joins over element_id) — so both are installed
//   M2 the links are https and open outside the app (externalUrl accepts each of them)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const LINKS = ['https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-for-manufacturing', 'https://claude.com/blog/claude-for-manufacturing', 'https://claude.com/plugins'];

test('M1 the tab tells how to get Claude for Manufacturing', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const view = html.slice(html.indexOf('id="view-mcp"'));
  const at = view.indexOf('Claude for Manufacturing');
  assert.ok(at > 0, 'a section Claude for Manufacturing');
  const sec = view.slice(at);
  for (const l of LINKS) assert.ok(sec.includes(`href="${l}"`), l);
  for (const line of ['/plugin marketplace add anthropics/claude-plugins-official', '/plugin install claude-for-manufacturing@claude-plugins-official']) {
    assert.ok(sec.includes(line), line);
  }
  assert.ok((sec.match(/class="[^"]*mcp-copy/g) ?? []).length >= 2, 'copy buttons for the two lines');
  assert.ok(/Team/.test(sec) && /Enterprise/.test(sec), 'the plan note');
  assert.ok(/unsac-context/.test(sec) && /element_id/.test(sec), 'why both');
});

test('M2 the links open outside the app', async () => {
  const ext = (await import('../src/main/guard.ts')).externalUrl as ((u: string) => boolean) | undefined;
  assert.equal(typeof ext, 'function', 'externalUrl');
  for (const l of LINKS) assert.equal(ext!(l), true, l);
});
