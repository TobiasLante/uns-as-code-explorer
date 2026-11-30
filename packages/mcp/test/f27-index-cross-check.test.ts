// MCP oracle 0.2.22 F27 "the index read is checked against the stream" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make
// it pass. Own 8D run 3 (order …V4141300012-202611200652): order_context found 395 BdeConfirmation through the index, window_query with
// where production_order_no = the order found 1,133 in BUSINESS (opt-81: 550 records had no pointer at all — lost in two broker restarts).
// Nothing said incomplete. opt-81 20.11.: „Your cross-check via window_query is exactly right. Keep it.“
//   I1 countCheck(order) asks window_query once per class of the order's responses: count, where = { the field the records name the order
//      in: the order }, from = the order's earliest time minus one day, to = now
//   I2 the window count larger than the records held → an unknown "<label>: <held> of <count> … the index read is incomplete"; no unknown
//      when they agree; the window query not available → nothing claimed, an unknown that the count is unchecked
import { test } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { openRepo, loadModel } from '@uns-explorer/model-git';

const root = join(import.meta.dirname, '..', '..', '..');
type Opts = Parameters<typeof createUnsContext>[2];

test('I1 I2 the index read against the stream', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f27-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
    const model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core650-ac14f6a'))!);
    const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
    s.setModel(model, 'werk1');
    const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
    for (const l of lines) { const r = JSON.parse(l) as { subject: string; time: string; data: string }; s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) }); }
    const CO = 'CO-2026-11-07-022600-3200';
    const held = s.records()!.all().filter((r) => r.label === 'BdeConfirmation' && Object.values(r.data).includes(CO)).length;
    assert.ok(held > 0);
    const asked: Record<string, unknown>[] = [];
    const ctx = createUnsContext(s, { branch: 'x', commit: 'x', standard: '' }, { window: async (r: Record<string, unknown>) => { asked.push(r); return { class: r['class'], groups: [{ key: {}, count: r['class'] === 'BdeConfirmation' ? held + 7 : 1 }], complete: true, next: null }; } } as Opts);
    const u = await ctx.countCheck!(CO);
    const bde = asked.find((r) => r['class'] === 'BdeConfirmation');
    assert.ok(bde !== undefined, JSON.stringify(asked));
    assert.equal(bde!['count'], true);
    assert.deepEqual(Object.values(bde!['where'] as Record<string, unknown>), [CO]);
    assert.ok(Date.parse(String(bde!['from'])) < Date.now() && Math.abs(Date.parse(String(bde!['to'])) - Date.now()) < 60000);
    assert.ok(u.some((x) => x.reason.includes(`${held} of ${held + 7}`) && /incomplete/i.test(x.reason) && x.reason.includes('BdeConfirmation')), JSON.stringify(u));
    const none = await createUnsContext(s, { branch: 'x', commit: 'x', standard: '' }).countCheck!(CO);
    assert.ok(none.some((x) => /unchecked/i.test(x.reason)), JSON.stringify(none));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
