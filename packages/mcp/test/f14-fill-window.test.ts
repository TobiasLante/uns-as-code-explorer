// MCP oracle 0.2.21 F14 "load by order or time window" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19.11.2026 (pasted list): „Laden: Datensätze nach Auftrag oder Zeitfenster abfragen, nicht ‚die neuesten 20.000'.“
//   F1 orderContext: the order is read by its key first; its sources are then read from the order's earliest time (a time field of its record)
//      minus one day — port.source(sourceId, { from })
//   F2 joinedRecords with a window: its sources from that window's start
//   F3 warm and a question with no time: as before (no from)
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f14-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
type Opts = Parameters<typeof createUnsContext>[2];
const O = 'CO-2026-11-07-022600-3200';
function setup() {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  const asked: { sourceId: string; from?: number }[] = [];
  const port: FillPort = {
    record: async (sourceId, id) => {
      if (id === O) s.ingest({ topic: `business.factory.werk1.ProductionOrder.${sourceId}.created.${O}`, receivedAt: Date.now(),
        payload: new TextEncoder().encode(JSON.stringify({ id: O, entity: 'ProductionOrder', eventType: 'created', data: { production_order_no: O, planned_start_time: '2026-11-07T02:26:00.000Z', planned_end_time: '2026-11-12T01:17:00.000Z', status: 'Running' } })) });
      return 1;
    },
    source: async (sourceId, o) => { asked.push({ sourceId, ...(o?.from !== undefined ? { from: o.from } : {}) }); return { subjects: 1, read: 1 }; },
  };
  return { ctx: createUnsContext(s, REF, { fill: port, fillBudgetMs: 2000 } as Opts), asked };
}

test('F1 the order\'s sources from its time on', async () => {
  const { ctx, asked } = setup();
  await ctx.fill!('orderContext', { order: O });
  assert.ok(asked.length > 0);
  const want = Date.parse('2026-11-07T02:26:00.000Z') - 24 * 3600e3;
  assert.ok(asked.every((a) => a.from === want), JSON.stringify(asked));
});

test('F2 joinedRecords from its window', async () => {
  const { ctx, asked } = setup();
  const from = Date.parse('2026-11-10T00:00:00Z');
  await ctx.fill!('joinedRecords', { element: 'sgm-005', from });
  assert.ok(asked.length > 0 && asked.every((a) => a.from === from), JSON.stringify(asked));
});

test('F3 warm and no time: as before', async () => {
  const { ctx, asked } = setup();
  await ctx.fill!('joinedRecords', { element: 'sgm-005' });
  await ctx.warm!();
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(asked.length > 0 && asked.every((a) => a.from === undefined), JSON.stringify(asked));
});
