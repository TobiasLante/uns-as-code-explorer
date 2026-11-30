// MCP oracle 0.2.22 F19 "only the bands the class declares are limits" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it
// pass. Owner's test round 19.11.: „Schussvolumen 65,5 gegen ein Band von 950–1050“ — opt-81 20.11.: the recipe carries 7 values the machine
// class does not check by any rule (shot_volume_cm3, …, monitored:true); „Compare only bands the class declares (constraint recipe:*), never
// undeclared values.“
//   B1 active_limits: every recipe band says whether the machine's class checks it by a rule (declared); a value no rule of the class names
//      is declared false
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
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f19-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core640-9bc9622'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('B1 declared or not, from the class\'s rules', () => {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  const a = createUnsContext(s, { branch: 'x', commit: 'x', standard: '' }).activeLimits('sgm-08', { article: '_V4_14-0204-004' });
  const bands = a.result!.bands.filter((b) => b.owner === 'recipe');
  assert.ok(bands.length > 0);
  assert.ok(bands.every((b) => typeof b.declared === 'boolean'), JSON.stringify(bands.slice(0, 2)));
  const cls = model.profiles.find((p) => p.profileId === 'SMProfile-InjectionMoldingMachine')!;
  const rules = JSON.stringify([...cls.constraints, ...(model.profiles.find((p) => p.profileId === 'SMProfile-Machine')?.constraints ?? [])]);
  // oracle fix (opt-b3, 20.11.2026, found against core 6.5.0 where the recipe keys carry the prefix „recipe:“): the ref compared without it
  for (const b of bands) assert.equal(b.declared, rules.includes(`recipe:${b.ref.replace(/^recipe:/, '')}`), b.ref);
});

// B2 core 6.5.0 (osf-schemas PR #84 @ac14f6a, fixture osf-schemas-core650-ac14f6a.bundle): the recipe keys carry the prefix „recipe:“ —
// a band the class's rules name is declared (mould temperature), one no rule names is not (shot volume)
test('B2 core 6.5.0: prefixed keys', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ux-mcp-f19b-'));
  try {
    execFileSync('git', ['init', '-q', d]);
    execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
    const m = await loadModel(openRepo(d), (await openRepo(d).branch('fixture-core650-ac14f6a'))!);
    const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
    s.setModel(m, 'werk1');
    const bands = createUnsContext(s, { branch: 'x', commit: 'x', standard: '' }).activeLimits('sgm-08', { article: '_V4_14-0204-004' }).result!.bands.filter((b) => b.owner === 'recipe');
    const by = (k: string) => bands.find((b) => b.ref.replace(/^recipe:/, '') === k);
    assert.equal(by('mould_temp_band')?.declared, true, JSON.stringify(by('mould_temp_band')));
    assert.equal(by('shot_volume_cm3_band')?.declared, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
