// MCP oracle 0.2.19 F6 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Eval run 4 (18.11., case insert-change-unknown): asked for the insert change and the tool offset of cnc-002 the skill could only say "not
// checked" — no tool lists which sources of the model are bound to a machine and which signals they map, so "no source delivers it" was not
// provable. get_element names them (model sources/<kind>/*.json, instanceRef = the element's instance id):
//   E1 getElement(name).result.sources: one entry per source whose instanceRef is the element's instance — { sourceId, file, sourceType,
//      dataCategory, signals } with signals = the sorted smAttribute names of its nodeMappings / dataItemMappings / columnMappings;
//      sorted by sourceId. werk1 cnc-002: opcua-cnc-002-event (event, 6) and opcua-cnc-002-telemetry (telemetry, 10), nothing else
//   E2 a claim per source: relation "source instanceRef → element", file = the source file, basis model
//   E3 an element no source is bound to: sources [] (never undefined)
//   E4 the name of a source machine resolves like any name (CNC-02 → cnc-002), the sources are the same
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
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f6-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const ctx = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return createUnsContext(s, REF); };
type Src = { sourceId: string; file: string; sourceType: string; dataCategory: string; signals: string[] };

test('E1/E2 cnc-002: its two OPC UA sources with their signals, a claim per source', () => {
  const a = ctx().getElement('cnc-002');
  const src = (a.result as unknown as { sources: Src[] }).sources;
  assert.deepEqual(src, [
    { sourceId: 'opcua-cnc-002-event', file: 'sites/werk1/sources/opcua/opcua-cnc-002-event.json', sourceType: 'opcua', dataCategory: 'event',
      signals: ['Act_Amount_Alarm', 'Act_Amount_LifeTimeGood', 'Act_Amount_LifeTimeScrap', 'Act_Mode_Machine', 'Act_State_InCycle', 'Act_Status_Machine'] },
    { sourceId: 'opcua-cnc-002-telemetry', file: 'sites/werk1/sources/opcua/opcua-cnc-002-telemetry.json', sourceType: 'opcua', dataCategory: 'telemetry',
      signals: ['Act_Pct_SpindleLoad', 'Act_Pos_AxisX', 'Act_Pos_AxisY', 'Act_Pos_AxisZ', 'Act_Power_Machine', 'Act_Rate_CoolantFlow', 'Act_Rate_Feed', 'Act_Speed_Spindle', 'Act_Temp_Spindle', 'Act_Time_Cycle'] },
  ]);
  for (const s of src) assert.ok(a.claims.some((c) => c.file === s.file && c.relation === 'source instanceRef → element' && c.basis === 'model'), s.sourceId);
});

test('E3 an element without sources: []', () => {
  const r = ctx().getElement('werk1').result as unknown as { sources: Src[] } | undefined;
  assert.deepEqual(r?.sources, []);
});

test('E4 the machine name of the source resolves to the same sources', () => {
  const a = ctx().getElement('CNC-02').result as unknown as { elementId: string; sources: Src[] } | undefined;
  assert.equal(a?.elementId, 'factory.werk1.cnc.line-a.cnc-002');
  assert.deepEqual(a?.sources.map((s) => s.sourceId), ['opcua-cnc-002-event', 'opcua-cnc-002-telemetry']);
});
