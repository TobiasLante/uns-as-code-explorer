// MCP oracle 0.2.22 F26 "a band carries its unit and the signal it bands" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to
// make it pass. Own 8D run eightd-2: „hold pressure 403.4 bar against a band of 500–900 … the recipe gives these bands without a pressure
// unit … this may not be a real violation“. opt-81 20.11.: the model HAS them — each recipe parameter { param, soll, tolerance, unit,
// smAttribute, valueFrom: "recipe:<band>" }; active_limits/limits_at read only `values` and lost unit and signal.
//   U1 a declared band carries unit, signal (smAttribute) and setpoint (soll) of the parameter whose valueFrom is the band
//   U2 limits_at (the version then) does the same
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

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core650-ac14f6a';
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f20-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
type Opts = Parameters<typeof createUnsContext>[2];
const ctx = (history: boolean) => {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  return createUnsContext(s, { branch: BR, commit: 'ac14f6a', standard: '' }, (history ? { modelHistory: (path: string, max: number) => openRepo(dir).history!(BR, path, max) } : undefined) as Opts);
};
const want = (bands: { ref: string; owner: string; unit?: string; signal?: string; setpoint?: unknown }[]) => {
  const hp = bands.find((b) => b.owner === 'recipe' && b.ref.replace(/^recipe:/, '') === 'hold_pressure_band');
  assert.ok(hp !== undefined, bands.map((b) => b.ref).join(' '));
  assert.equal(hp!.unit, 'BAR');
  assert.equal(hp!.signal, 'Act_Pressure_Hold');
  assert.equal(hp!.setpoint, 700);
};
test('U1 active_limits', () => want(ctx(false).activeLimits('sgm-005', { article: '_V4_14-1300-008' }).result!.bands as never));
test('U2 limits_at', async () => want((await ctx(true).limitsAt!('sgm-005', { article: '_V4_14-1300-008', at: Date.now() })).result!.bands as never));
