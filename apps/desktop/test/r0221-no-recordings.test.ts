// Desktop oracle 0.2.21 "no recordings at all" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~20:50Z UTC (direct): "und du schmeisst die videos zu 100%% raus" — Compare never records, replays or ships a run.
//   R1 the page has no replay button; the API has no compareReplay; the app carries no recordings folder
//   R2 a Compare run writes nothing besides its two session folders (no runs/ folder, no .json of the run)
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-norec-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('R1 no replay anywhere', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(!/stage-replay|Replay last run/i.test(html));
  for (const f of ['api.ts', 'preload.ts', 'handlers.ts']) assert.ok(!/compareReplay/.test(readFileSync(join(app, 'src', 'main', f), 'utf8')), f);
  assert.ok(!/compareReplay|Replay/.test(readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8')), 'stage.ts');
  assert.ok(!existsSync(join(app, 'dist', 'claude', 'recordings')) && !existsSync(join(app, 'recordings')));
});

test('R2 a run writes nothing but its two session folders', async () => {
  const fake = join(dir, 'claude');
  writeFileSync(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>{process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:5,result:'ok'})+'\\n')});\n`);
  chmodSync(fake, 0o755);
  const work = join(dir, 'work');
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => fake, spawn, workDir: work } } as never) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  await h['setClaudeContext']!(true);
  assert.equal((await h['compareStart']!('q')).ok, true);
  for (let i = 0; i < 50; i++) { const st = await h['compareState']!(); if (st && Object.values(st.lanes).every((l: any) => l.status === 'done')) break; await wait(100); }
  await wait(300);
  assert.deepEqual(readdirSync(work).sort(), ['lanes']);
});
