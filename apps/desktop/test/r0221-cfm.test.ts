// Desktop oracle 0.2.21 "Compare runs Claude for Manufacturing in both sessions" (opt-b3, 18.11.2026) — written BEFORE the code; never
// edit it to make it pass. Owner 18.11.2026 ~20:35Z (direct): "du must die claude for manufacturing plug-ins verwenden!!!!" — the
// comparison is Anthropic's Claude for Manufacturing (Apache-2.0) without and with the plant context, as measured on 18.11. (0.41 → 0.85).
// Measured with claude 2.1.327: --plugin-dir loads the plugin for one session (its 17 skills, used by Claude: root-cause-capa for an 8D);
// under dontAsk its files must lie inside the session's folder.
//   C1 both lanes' command lines load the plugin from inside their own folder (--plugin-dir <lane>/…/claude-for-manufacturing)
//   C2 prepareLanes puts the same plugin into both lanes (plugin.json and every skill, byte-equal to the source)
//   C3 the app carries the plugin (dist/claude/claude-for-manufacturing after build.mjs) — unmodified from the vendored copy, with its
//      LICENSE; NOTICE names it (Anthropic, Apache-2.0, the source and commit)
//   C4 the stage names it on both lanes: Claude for Manufacturing on the raw exports | Claude for Manufacturing + the plant context
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-cfm-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const run = await import('../src/main/compare-run.ts');
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)).map((x) => join(f, x)) : [f]));

test('C1 both lanes load the plugin from their own folder', () => {
  for (const lane of ['plain', 'plant'] as const) {
    const d = join(dir, 'c1-' + lane);
    const a = run.laneArgs(lane, d) as string[];
    const i = a.indexOf('--plugin-dir');
    assert.ok(i >= 0, lane);
    const p = a[i + 1]!;
    assert.ok(p.startsWith(d) && p.endsWith('claude-for-manufacturing'), p);
  }
});

test('C2 the same plugin in both lanes', async () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const src = join(app, 'dist', 'claude', 'claude-for-manufacturing');
  const l = await run.prepareLanes(join(dir, 'lanes'), [{ name: 'erp-orders.csv', rows: 1, text: 'order\nO-1\n' }], join(root, 'skills', 'unsac-context'), 'http://127.0.0.1:1/mcp', src) as { plain: string; plant: string };
  const want = files(src).sort();
  assert.ok(want.includes(join('.claude-plugin', 'plugin.json')) && want.filter((f) => f.endsWith('SKILL.md')).length >= 17, want.join(' '));
  for (const lane of [l.plain, l.plant]) {
    const a = run.laneArgs(lane === l.plain ? 'plain' : 'plant', lane) as string[];
    const p = a[a.indexOf('--plugin-dir') + 1]!;
    assert.deepEqual(files(p).sort(), want, relative(dir, p));
    for (const f of want) assert.ok(readFileSync(join(p, f)).equals(readFileSync(join(src, f))), f);
  }
});

test('C3 the app carries it unmodified, with its licence', () => {
  const vendored = join(root, 'vendor', 'claude-for-manufacturing');
  const built = join(app, 'dist', 'claude', 'claude-for-manufacturing');
  assert.ok(existsSync(join(vendored, 'LICENSE')) && /Apache License/.test(readFileSync(join(vendored, 'LICENSE'), 'utf8')));
  for (const f of files(vendored).filter((x) => !x.startsWith('VENDORED'))) assert.ok(readFileSync(join(built, f)).equals(readFileSync(join(vendored, f))), f);
  const notice = readFileSync(join(root, 'public', 'NOTICE'), 'utf8');
  assert.match(notice, /Claude for Manufacturing/);
  assert.match(notice, /Anthropic/);
  assert.match(notice, /Apache/);
  assert.match(notice, /claude-plugins-official/);
  assert.match(notice, /[0-9a-f]{7}/);
});

test('C4 the stage names it on both lanes', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const lane = (id: string) => { const i = html.indexOf(`id="${id}"`); return html.slice(i, html.indexOf('</header>', i)); };
  assert.match(lane('lane-plain'), /Claude for Manufacturing/);
  assert.match(lane('lane-plant'), /Claude for Manufacturing/);
  assert.match(lane('lane-plant'), /UNS-as-Code|plant context/);
});

// C5 (opt-81, 18.11.: "Apache-2.0 needs the plugin's LICENSE + NOTICE shipped next to it and named in the app's third-party notices"; the
// vendored plugin has no NOTICE file): every package puts LICENSE and NOTICE next to the app, and the plugin's LICENSE under licenses/
test('C5 the packages carry LICENSE, NOTICE and the plugin\'s LICENSE', async () => {
  const { pathToFileURL } = await import('node:url');
  const { builderConfig } = await import(pathToFileURL(join(app, 'builder-config.mjs')).href) as { builderConfig: (o: { here: string; linux: boolean; electronVersion: string }) => { extraFiles?: { from: string; to: string }[]; linux?: { extraFiles?: { from: string; to: string }[] } } };
  for (const linux of [false, true]) {
    const c = builderConfig({ here: app, linux, electronVersion: '0' });
    const all = [...(c.extraFiles ?? []), ...(linux ? c.linux?.extraFiles ?? [] : [])];
    for (const [to, from] of [['LICENSE', join('public', 'LICENSE')], ['NOTICE', join('public', 'NOTICE')], [join('licenses', 'claude-for-manufacturing-LICENSE'), join('vendor', 'claude-for-manufacturing', 'LICENSE')]] as const) {
      const e = all.find((x) => x.to === to);
      assert.ok(e && e.from.endsWith(from) && existsSync(e.from), `${linux ? 'linux' : 'win'}: ${to}`);
    }
  }
});

// C6 (live run 18.11. ~20:50Z: the plugin loaded in both lanes, but Claude used none of its skills unasked): the one prompt both lanes get
// asks for the Claude for Manufacturing skills
test('C6 the prompt asks for the Claude for Manufacturing skills', () => {
  const p = run.promptFor('Write an 8D for order X') as string;
  assert.match(p, /Claude for Manufacturing skills/);
  assert.match(p, /Write an 8D for order X/);
});

// C7 (owner 18.11.2026: "haben die kunden claude code?????" — mostly not): the app carries real recorded runs (made with Claude for
// Manufacturing on the demo broker); without an own recording, "Replay last run" shows the newest of them — marked as a recording
// SPEC CHANGE (owner 18.11.2026 ~20:05Z UTC on the demo laptop: "es ist das verschissene kack video!!!" · "ich will claude code im desktop und kein
// video"): C7 is withdrawn — no recording ships, none is shown by itself (r0221-claude-desktop K1/K2 say what holds now)
test.skip('C7 a shipped recording is replayed when there is no own one (withdrawn, see above)', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => undefined, spawn: (() => { throw new Error('no'); }) as never, workDir: join(dir, 'empty-work') } } as never) as unknown as Record<string, (...a: unknown[]) => Promise<any>>;
  const r = await h['compareReplay']!();
  assert.ok(r !== undefined, 'a shipped recording');
  assert.equal(r.live, false);
  assert.ok(r.lanes.plain.status === 'done' && r.lanes.plant.status === 'done');
  assert.ok(r.lanes.plain.tools.some((t: { detail: string }) => /claude-for-manufacturing:/.test(t.detail)), 'made with Claude for Manufacturing');
  const shipped = readdirSync(join(app, 'dist', 'claude', 'recordings'));
  assert.ok(shipped.length > 0 && shipped.every((f) => f.endsWith('.json')));
  for (const f of shipped) assert.ok(!/\/tmp\/|\/home\/|192\.168\./.test(readFileSync(join(app, 'dist', 'claude', 'recordings', f), 'utf8')), `${f}: no path or address`);
});
