// Desktop oracle 0.2.21 "Claude for Manufacturing's own scripts, one answer frame, the stage calm, Compare first" (opt-b3, 19.11.2026) —
// written BEFORE the code; never edit it to make it pass. Owner 19.11.2026 ~08:15Z UTC (direct, after a live run on the demo laptop):
// "die skills blinken die ganze zeit" · "No code execution here, so the compute engine can't run" · "der output ist nicht vergleichbar" ·
// → "ja bitte" (incl. letting the plugin's own Python scripts run) "und dann als 4. tausch noch live, das soll links stehen, als erster tab".
// Measured with claude 2.1.327 (dontAsk): a rule Bash(<interpreter> <script>:*) runs that script with any arguments, while a chained command
// that does something (&& touch, ; touch) and $(…) are refused; a rule ending in a bare * also let "&& echo …" through — so prefix rules only.
//   P1 both lanes may run exactly the plugin's three scripts (shared/scripts/plant_setup.py, skills/morning-plant-pulse/scripts/pulse_compute.py,
//      …/render_short.py), by relative path from the lane, with python3 -I / python -I / py -3 -I, as Bash(… :*) and PowerShell(… :*) rules —
//      no other Bash or PowerShell rule, no bare *; the plant lane also its MCP tools; dontAsk stays
//   P2 the one prompt (identical for both lanes) names how to run them and gives one answer frame: short answer, facts (fact · source · how
//      linked), what cannot be answered and why
//   P3 a lane shows its answer, not its narration: text written before a tool call is dropped when the call comes
//   P4 the tool list: newest first, at most six, the rest counted; drawn again only when it changed
//   P5 MCP / Claude: Compare is the first sub-tab and open by default
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const run = await import('../src/main/compare-run.ts');
const SCRIPTS = ['shared/scripts/plant_setup.py', 'skills/morning-plant-pulse/scripts/pulse_compute.py', 'skills/morning-plant-pulse/scripts/render_short.py'];

test('P1 exactly the plugin\'s scripts, by prefix rules', () => {
  for (const lane of ['plain', 'plant'] as const) {
    const a = run.laneArgs(lane, '/w/' + lane) as string[];
    const tools = a[a.indexOf('--tools') + 1]!.split(',');
    assert.ok(tools.includes('Bash') && tools.includes('PowerShell'), tools.join(','));
    assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk');
    const i = a.indexOf('--allowedTools');
    assert.ok(i > 0, lane);
    const rules = a.slice(i + 1).filter((x) => !x.startsWith('--'));
    const shell = rules.filter((r) => /^(Bash|PowerShell)\(/.test(r));
    // PIN MOVED 0.2.22 K (opt-b3, 20.11.2026; owner's 8D list „Vergleiche innerhalb eines Datensatzes … immer rechnen“, own run eightd-1:
    // Bash refused): + exactly ONE script of the Explorer, .claude-lane/scripts/compare_columns.py (read-only, standard library) — nothing else
    for (const r of shell) {
      if (/^(Bash|PowerShell)\((python3 -I|python -I|py -3 -I) \.claude-lane[\\/]scripts[\\/]compare_columns\.py:\*\)$/.test(r)) continue;
      assert.match(r, /^(Bash|PowerShell)\((python3 -I|python -I|py -3 -I) \.claude-lane[\\/]claude-for-manufacturing[\\/][^ *]+\.py:\*\)$/, r);
      assert.ok(SCRIPTS.some((s) => r.replace(/\\/g, '/').includes('.claude-lane/claude-for-manufacturing/' + s + ':*')), r);
    }
    for (const s of SCRIPTS) for (const t of ['Bash', 'PowerShell']) assert.ok(shell.some((r) => r === `${t}(python3 -I .claude-lane/claude-for-manufacturing/${s}:*)`), `${t} ${s}`);
    assert.ok(!rules.some((r) => /^(Bash|PowerShell)$/.test(r)), 'no generic shell rule');
    const mcp = rules.filter((r) => r.startsWith('mcp__'));
    if (lane === 'plant') assert.deepEqual(mcp, ['mcp__uns-explorer']); else assert.deepEqual(mcp, []);
  }
});

test('P2 one prompt: how to run the scripts, one answer frame', () => {
  const p = run.promptFor('Write the morning report for site werk1') as string;
  assert.match(p, /python3 -I \.claude-lane\/claude-for-manufacturing\/shared\/scripts\/plant_setup\.py/);
  assert.match(p, /Short answer/i);
  assert.match(p, /Facts/i);
  assert.match(p, /source/i);
  assert.match(p, /how (it is )?linked/i);
  assert.match(p, /cannot be answered/i);
});

test('P3 the answer, not the narration', () => {
  let st = run.newLane('plant');
  const delta = (t: string) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } });
  st = run.applyLine(st, delta('Still working: counting the confirmations.'));
  st = run.applyLine(st, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Grep', input: { pattern: 'x' } }] } }));
  st = run.applyLine(st, delta('## Morning report\nAll fine.'));
  assert.ok(!/Still working/.test(st.text), st.text);
  assert.match(st.text, /Morning report/);
});

test('P4 the tool list: newest first, calm', async () => {
  const { toolsHtml } = await import('../src/renderer/stage.ts');
  const esc = (t: string) => t;
  const tools = Array.from({ length: 9 }, (_, i) => ({ name: `T${i}`, detail: '', plant: false }));
  const h = toolsHtml(tools, esc) as string;
  const names = [...h.matchAll(/>(T\d)</g)].map((m) => m[1]);
  assert.deepEqual(names, ['T8', 'T7', 'T6', 'T5', 'T4', 'T3']);
  assert.match(h, /\+3/);
  const src = readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8');
  assert.match(src, /if \(f\('tools'\)\.innerHTML !== /, 'drawn again only when changed');
});

test('P5 Compare is the first sub-tab, open by default', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const nav = /id="mcp-subtabs"[\s\S]*?<\/nav>/.exec(html)![0];
  const subs = [...nav.matchAll(/<button[^>]*data-sub="([^"]+)"[^>]*>/g)];
  // SPEC CHANGE (owner 19.11.2026 ~10:20Z UTC: "vielleicht ein separaten reiter readiness — macht das sinn?" → yes): Compare | Readiness | Set-up
  assert.deepEqual(subs.map((m) => m[1]), ['compare', 'readiness', 'setup']);
  assert.match(subs[0]![0], /class="on"/);
  assert.match(html, /class="sub on" id="mcp-compare"|id="mcp-compare" class="sub on"/);
  assert.ok(!/class="mcp-grid sub on" id="mcp-setup"/.test(html), 'Set-up not open by default');
});
