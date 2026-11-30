// Desktop oracle 0.2.20 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 after installing extension, skill and Claude for Manufacturing in Claude Desktop: "was mir nicht klar ist, wie es weiter
// geht. was muss ich im chat von claude desktop machen? da ist auch nirgendwo ein beispiel" → "die anleitung baust du in 0.2.20 ein".
// Measured 18.11. (CfM without 0.41 → with unsac 0.85): per run Claude uses ONE skill; when Anthropic's skill runs, our tools are not used
// → the server itself tells every client to use the plant tools, and the exports can carry the joins (the bridge).
//   A1 the page: a card "Ask Claude" in view-mcp (#ask-claude) right after "Set up Claude": it says there is no command — open a new chat
//      with the extension on and ask in plain words; it lists questions built from the loaded data (#ask-questions, same source as the
//      compare questions) with a copy button each and what to look for; and how to see it works (tool calls in the chat, "Calls from Claude")
//   A2 the MCP server's instructions (initialize result, any client): name resolve_name, order_context and follow, and say to use them BEFORE
//      joining plant exports or records by machine name, order or lot — for any skill; and that the tools only read
//   A3 linked exports (the bridge): exportsFor(dir, { linked: true }) writes the same raw files as P1 plus, in every file of a source with
//      an equipment field, the columns element_id and element_how (element | edge | resolved | unresolved) next to the raw columns (raw
//      values untouched); a file _provenance.csv (one row per added column: source, column, relation, basis, model file, model commit) and
//      _README.txt (what the added columns mean, the model branch and commit, that raw names are kept)
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startMcpHost } from '../src/main/mcp-host.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-0220-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;

async function loaded(): Promise<H> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  return h;
}
const csv = (t: string) => t.trim().split('\n').map((l) => l.split(','));

test('A1 the card Ask Claude', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const view = html.slice(html.indexOf('id="view-mcp"'));
  const setup = view.indexOf('Set up Claude'), ask = view.indexOf('id="ask-claude"');
  assert.ok(setup > 0 && ask > setup, 'Ask Claude after Set up Claude');
  const card = view.slice(ask, ask + 5000);
  assert.ok(card.includes('id="ask-questions"'));
  assert.ok(/no command/i.test(card) && /new chat/i.test(card), 'how to start');
  assert.ok(/Calls from Claude/.test(card), 'how to see it works');
});

test('A2 the server tells every client to use the plant tools before joining', async () => {
  const h = await startMcpHost({ context: () => undefined, port: 0, version: 't' });
  try {
    const c = new Client({ name: 'any', version: '0' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${h.port}/mcp`)));
    const ins = c.getInstructions() ?? '';
    for (const t of ['resolve_name', 'order_context', 'follow']) assert.ok(ins.includes(t), t);
    assert.ok(/before/i.test(ins) && /export/i.test(ins) && /(join|match)/i.test(ins), ins);
    assert.ok(/read[- ]only|only read/i.test(ins));
    await c.close();
  } finally { await h.close(); }
});

test('A3 linked exports: raw kept, element_id and how added, provenance and README', async () => {
  const h = await loaded();
  const out = join(dir, 'linked');
  const r = await h['exportsFor']!(out, { linked: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  const files = readdirSync(out);
  for (const f of ['erp-segment-responses.csv', '_provenance.csv', '_README.txt']) assert.ok(files.includes(f), f);
  const rows = csv(readFileSync(join(out, 'erp-segment-responses.csv'), 'utf8'));
  const head = rows[0]!;
  const iq = head.indexOf('equipment_ref'), ie = head.indexOf('element_id'), ih = head.indexOf('element_how');
  assert.ok(iq >= 0 && ie >= 0 && ih >= 0, head.join(','));
  const r05 = rows.find((x) => x[iq] === 'sgm-05');
  assert.ok(r05, 'the raw ERP name sgm-05 is kept');
  assert.equal(r05![ie], 'factory.werk1.sgm.line-a.sgm-005');
  assert.ok(['edge', 'element', 'resolved'].includes(r05![ih]!), r05![ih]);
  const prov = readFileSync(join(out, '_provenance.csv'), 'utf8');
  assert.ok(/erp-segment-responses/.test(prov) && /element_id/.test(prov) && /ACTUAL_EQUIPMENT/.test(prov) && /66e00d7/.test(prov), prov.slice(0, 500));
  const readme = readFileSync(join(out, '_README.txt'), 'utf8');
  assert.ok(/element_id/.test(readme) && /66e00d7/.test(readme) && /raw/i.test(readme));
});
