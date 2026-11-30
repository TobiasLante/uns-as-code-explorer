// Desktop oracle 0.2.19 rc5 "Compare: with and without plant context" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it.
// Owner 18.11.2026: "bereite alles plug&play (so weit wie möglich) vor, dass der user sehr einfach an den Vergleich ran kommt". The user runs
// the same question with Anthropic's Claude for Manufacturing skills twice — plant context off (the skills work on the systems' exports, as
// in a plant today) and on (unsac-context with the model and the joins). The app prepares everything it can:
//   P1 handler exportsFor(target dir) writes the raw records the broker holds, per IT source of the site, as CSV: one file per source
//      "<sourceId>.csv" with a header of the record's own field names (the data part as the system sent it, names like sgm-04 untouched),
//      one row per record (its newest version), plus "machine-signals.csv" (machine topic, signal, last value, received) — never a joined or
//      resolved column (no element_id column added, no model name); → { ok: true, dir, files: [{ name, rows }] }. Nothing loaded → ok false
//      with a message. It writes only into the target directory.
//   P2 handler compareQuestions() → questions built from what is loaded: an order key (a ProductionOrder record the session holds) and a lot key
//      (a MaterialLot record), each question { id, de, en, check: string[] } — at least: an 8D for that order, the lot backwards, a
//      breakdown of a machine named as the ERP names it (a name the model maps by alias, taken from the model's machine-identity
//      mapping), the morning report of the site; no hardcoded key, machine or site (they come from the session and the model)
//   P3 the page: a card "Compare: with and without plant context" in view-mcp with #compare-exports (button "Save system exports…"),
//      a list #compare-questions, and the three steps naming the header switch "Plant context for Claude": off → ask → on → ask again
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-cmp-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;

async function loaded(): Promise<H> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  // oracle fix before green (opt-b3): a fresh model folder per call — the second call fetched into a checked-out branch
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  // the V2 recording into the session, as the MCP replay does
  const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
  const recs = lines.map((l) => JSON.parse(l) as { stream?: string; subject: string; time: string; data: string });
  assert.equal(typeof h['ingestForTest'], 'function', 'a test entry to feed recorded messages into the session (ingestForTest(messages))');
  await h['ingestForTest']!(recs.map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  return h;
}

test('P1 the raw exports: per source, own field names, raw names untouched, no joined column', async () => {
  const h = await loaded();
  const out = join(dir, 'exports');
  const r = await h['exportsFor']!(out);
  assert.equal(r.ok, true, JSON.stringify(r));
  const files = readdirSync(out).sort();
  for (const f of ['erp-segment-responses.csv', 'erp-job-orders.csv', 'erp-material-lots.csv', 'sim-v5-qms-inspections.csv', 'machine-signals.csv']) assert.ok(files.includes(f), f);
  const sr = readFileSync(join(out, 'erp-segment-responses.csv'), 'utf8').trim().split('\n');
  const head = sr[0]!.split(',');
  assert.ok(head.includes('equipment_ref') && head.includes('production_order_ref'), head.join(','));
  assert.ok(!head.includes('element_id') && !head.some((x) => /elementId|element_path/.test(x)), 'no joined column');
  assert.ok(sr.some((l) => l.includes(',sgm-05,') || l.includes(',sgm-05\r') || l.endsWith(',sgm-05') || l.includes('"sgm-05"') || /,sgm-05,/.test(l)), 'the ERP name sgm-05 as the system sent it');
  assert.equal(sr.length - 1, 18, '18 confirmations in the recording (newest version each)');
  assert.ok(r.files.some((f: { name: string; rows: number }) => f.name === 'erp-segment-responses.csv' && f.rows === 18));
});

test('P2 the questions come from the session and the model, nothing hardcoded', async () => {
  const h = await loaded();
  const q = await h['compareQuestions']!() as { id: string; de: string; en: string; check: string[] }[];
  assert.ok(q.length >= 4, JSON.stringify(q));
  const all = q.map((x) => x.de + ' ' + x.en).join(' ');
  assert.ok(/CO-\d{4}-\d{2}-\d{2}-/.test(all), 'an order key from the session');
  assert.ok(/CH-[\w-]+/.test(all), 'a lot key from the session');
  assert.ok(/sgm-0\d\b/.test(all), 'a machine as the ERP names it (an alias of the model)');
  assert.ok(/werk1/.test(all), 'the site of the model');
  for (const x of q) assert.ok(x.check.length > 0 && x.de.length > 10 && x.en.length > 10, x.id);
});

test('P3 the card', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const view = html.slice(html.indexOf('id="view-mcp"'));
  const at = view.indexOf('Compare: with and without plant context');
  assert.ok(at > 0);
  const card = view.slice(at, at + 6000);
  assert.ok(card.includes('id="compare-exports"') && /Save system exports/.test(card));
  assert.ok(card.includes('id="compare-questions"'));
  // PIN MOVED (owner 22.11.2026: no plant-context switch anywhere): the card says to switch the extension off and on in Claude Desktop
  assert.ok(!/Plant context for Claude/.test(card) && /extension<\/?b?>?[^<]*?<b>off<\/b>|extension <b>off<\/b>/.test(card) && /extension <b>on<\/b>/.test(card), card.slice(0, 600));
});
