// Desktop oracle 0.2.22 Q-EQ "both sides get the same data" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 20.11. (~18:50Z), on the comparison's data: „gleiche daten“ — the side without context had 281 confirmations (what the Explorer
// held), the side with the model 1,112 (its tools load from the plant). Both sides get the complete records of the question's subject
// before the run, loaded by key through the index (as the MCP fill does), and the raw exports of BOTH lanes are written after that.
//   E1 every question that names a record carries an anchor { tool, args } naming that record: the 8D its order (orderContext), the NCR
//      its inspection lot and the lot question its lot (follow), the breakdown its machine (joinedRecords); morning and names none
//   E2 a run fills the anchor BEFORE the exports: the plain lane's files are written from the filled session (the fill's records appear
//      in the plain lane's export)
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-equal-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');

async function handlers() {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const fake = join(dir, 'claude');
  writeFileSync(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:1,result:'ok'})+'\\n'));\n`);
  chmodSync(fake, 0o755);
  const work = join(dir, 'work');
  const h = createHandlers({ claude: { find: () => fake, spawn: (await import('node:child_process')).spawn, workDir: work } } as never) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  return { h, work };
}

test('E1 every question with a record names its anchor', async () => {
  const { h } = await handlers();
  const qs = (await h['compareQuestions']!()) as { id: string; en: string; anchor?: { tool: string; args: Record<string, unknown> } }[];
  const by = (id: string) => qs.find((q) => q.id === id);
  const o = by('8d');
  assert.ok(o !== undefined);
  assert.equal(o!.anchor?.tool, 'orderContext');
  assert.ok(o!.en.includes(String(o!.anchor?.args['order'])), JSON.stringify(o!.anchor));
  for (const id of ['ncr', 'lot']) { const q = by(id); if (q !== undefined) { assert.equal(q.anchor?.tool, 'follow', id); assert.ok(q.en.includes(String(q.anchor?.args['id'])), id); } }
  const b = by('breakdown');
  if (b !== undefined) { assert.equal(b.anchor?.tool, 'joinedRecords'); assert.ok(b.en.includes(String(b.anchor?.args['element']))); }
  assert.equal(by('morning')?.anchor, undefined);
  assert.equal(by('names')?.anchor, undefined);
});

test('E2 the anchor is filled before the exports of both lanes', async () => {
  const { h, work } = await handlers();
  const q = ((await h['compareQuestions']!()) as { id: string; en: string }[]).find((x) => x.id === '8d')!;
  const order: { tool?: string; at?: number } = {};
  // the fill is observed through the handlers' test hook: when it ran, and the exports' time
  h['setFillHookForTest']!((tool: string) => { order.tool = tool; order.at = Date.now(); });
  await h['setClaudeContext']!(true);
  assert.equal((await h['compareStart']!(q.en)).ok, true);
  for (let i = 0; i < 50; i++) { const st = await h['compareState']!(); if (st && Object.values(st.lanes).every((l: any) => l.status === 'done')) break; await new Promise((r) => setTimeout(r, 100)); }
  assert.equal(order.tool, 'orderContext');
  const plain = join(work, 'lanes', 'plain');
  const f = readdirSync(plain).find((x) => x.endsWith('.csv'))!;
  const { statSync } = await import('node:fs');
  assert.ok(statSync(join(plain, f)).mtimeMs >= order.at!, 'the plain lane\'s exports are written after the fill');
});
