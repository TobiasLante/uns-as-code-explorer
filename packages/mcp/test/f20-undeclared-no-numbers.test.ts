// MCP oracle 0.2.22 F20 "an undeclared recipe value carries no numbers to compare" (opt-b3, 20.11.2026) — written BEFORE the code; never edit
// it to make it pass. Run 5 (six-run5/breakdown-diagnosis.md): „Out of band, where the band is not declared: regrind 20 % (0–15); dryer …
// 80 °C (90–110); shot volume 65.5 cm³ (259–287)“ — the skill's rule 15 said not to, but active_limits handed the numbers of every recipe
// value, declared or not. opt-81 20.11.: „compare only bands the class declares, never undeclared monitored values.“ Owner 19.11.: „Schuss-
// volumen 65,5 gegen ein Band von 950–1050“. Root cause: the tool gives what may not be compared.
//   U1 active_limits: a recipe value no rule of the class names (declared false) has no value — its ref and declared:false only; a declared
//      band keeps its value
//   U2 a claim names the undeclared refs: carried in the recipe, no limit of the class, not compared
//   U3 limits_at (the version then, from git history) does the same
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
const check = (r: { result?: { bands: { ref: string; owner: string; value: unknown; declared?: boolean }[] }; claims: { statement: string }[] }) => {
  const bands = r.result!.bands.filter((b) => b.owner === 'recipe');
  const un = bands.filter((b) => b.declared === false), de = bands.filter((b) => b.declared === true);
  assert.ok(un.length > 0 && de.length > 0, JSON.stringify(bands.map((b) => [b.ref, b.declared])));
  for (const b of un) assert.equal(b.value, undefined, `${b.ref}: numbers of an undeclared value`);
  for (const b of de) assert.notEqual(b.value, undefined, `${b.ref}: a declared band keeps its value`);
  const c = r.claims.find((x) => /no limit of the class/i.test(x.statement) && /not compared/i.test(x.statement));
  assert.ok(c !== undefined, JSON.stringify(r.claims.map((x) => x.statement)));
  for (const b of un) assert.ok(c!.statement.includes(b.ref.replace(/^recipe:/, '')), `${b.ref} named`);
};

test('U1 U2 active_limits', () => check(ctx(false).activeLimits('sgm-08', { article: '_V4_14-0204-004' }) as never));
test('U3 limits_at', async () => check(await ctx(true).limitsAt!('sgm-08', { article: '_V4_14-0204-004', at: Date.now() }) as never));
