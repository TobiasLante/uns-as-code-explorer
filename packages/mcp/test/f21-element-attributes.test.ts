// MCP oracle 0.2.22 F21 "an element gives every field its instance carries" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it
// to make it pass. opt-81 20.11.: the owner told the sim shift times are Berlin wall clock; the model gets the site's IANA zone on the Site
// instance (grammar 4.18.0 timeZone, werk1 "Europe/Berlin"). Skill rule 11 reads it with get_element of the site — but get_element returned
// a fixed set of fields (id, code, class, equipmentLevel, partOf), so a field the instance carries never reached Claude. Generic, no field
// names in the code:
//   A1 get_element returns the instance's other fields (all but the structural ones it already gives) as attributes, as the file has them
//   A2 an instance with no other field has attributes {}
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
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f21-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core650-ac14f6a.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core650-ac14f6a'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('A1 A2 the instance\'s own fields', () => {
  const site = model.sites.find((x) => x.name === 'werk1')!;
  const inst = site.instances.find((i) => i['equipmentLevel'] === 'Site')! as unknown as Record<string, unknown>;
  // as grammar 4.18.0 will let the Site instance carry it (opt-81 0.7.6)
  inst['timeZone'] = 'Europe/Berlin';
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  const ctx = createUnsContext(s, { branch: 'x', commit: 'x', standard: '' });
  const e = ctx.getElement(String(inst['id']));
  assert.equal((e.result as { attributes?: Record<string, unknown> } | undefined)?.attributes?.['timeZone'], 'Europe/Berlin', JSON.stringify(e.result));
  delete inst['timeZone'];
  const plainId = site.instances.find((i) => Object.keys(i).every((k) => ['id', 'code', 'class', 'equipmentLevel', 'partOf', 'file'].includes(k)))?.id;
  if (plainId !== undefined) assert.deepEqual((ctx.getElement(plainId).result as { attributes?: unknown }).attributes, {});
});
