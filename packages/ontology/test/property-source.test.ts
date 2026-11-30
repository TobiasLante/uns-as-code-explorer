// UX-P20A oracle: propertySource (packages/ontology/src/property-source.ts) — a property's definition in the model git: its file,
// its line, its JSON and the rules that read it. The real model at unsac/10.3.0 (the file text read from the git) and hand-made cases.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, ModelRepo, JsonObject } from '@uns-explorer/model-git';
import { propertySource } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
let repo: ModelRepo;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-psrc-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const reads = (c: JsonObject, name: string): boolean => {
  const walk = (v: unknown): boolean => {
    if (Array.isArray(v)) return v.some(walk);
    if (v === null || typeof v !== 'object') return false;
    return Object.entries(v).some(([k, x]) => (k === 'attr' && x === name) || (k === 'attrs' && Array.isArray(x) && x.includes(name)) || walk(x));
  };
  return walk(c['require']) || walk(c['when']);
};

test('real: every property of the injection moulding machine — file, line of its name, JSON, the rules that read it', async () => {
  const p = model.profiles.find((x) => x.profileId === 'SMProfile-InjectionMoldingMachine')!;
  const text = (await repo.read('unsac/10.3.0', p.path))!;
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.includes('"properties"'));
  let withRules = 0;
  for (const prop of p.properties) {
    const s = propertySource(model, p.profileId, prop.name, text)!;
    assert.equal(s.path, p.path);
    assert.deepEqual([s.profileId, s.name, s.json], [p.profileId, prop.name, JSON.stringify(prop, null, 2)], prop.name);
    assert.ok(s.line !== undefined && s.line > start + 1, prop.name);
    assert.match(lines[s.line! - 1]!, new RegExp(`"name"\\s*:\\s*"${prop.name}"`), prop.name);
    const want = p.constraints.filter((c) => reads(c, prop.name)).map((c) => ({ name: c.name, json: JSON.stringify(c, null, 2) }));
    assert.deepEqual(s.rules, want, prop.name);
    if (want.length > 0) withRules++;
  }
  assert.ok(withRules >= 5, `properties with rules: ${withRules}`);
  assert.deepEqual(propertySource(model, p.profileId, 'hotrunnerTempC', text)!.rules.map((r) => r.name).includes('recipe_hotrunner_temp_band'), true);
  assert.equal(propertySource(model, p.profileId, 'machine_type')!.line, undefined, 'no file text: no line');
  assert.equal(propertySource(model, p.profileId, 'no_such_property', text), undefined);
  assert.equal(propertySource(model, 'SMProfile-Nope', 'x', text), undefined);
});

test('hand-made: the line after "properties" (a constraint naming the same text before it does not count), attrs lists, when, no match', () => {
  const prof = { path: 'standard/profiles/x/p.json', profileId: 'P', json: { profileId: 'P' },
    properties: [{ name: 'temp', unit: 'CEL' }, { name: 'speed' }, { name: 'idle' }],
    constraints: [
      { name: 'c1', require: { attr: 'temp', op: 'between' } },
      { name: 'c2', require: { attrs: ['speed', 'temp'] } },
      { name: 'c3', when: { all: [{ attr: 'speed' }] }, require: { op: 'eq' } },
      { name: 'c4', require: { valueFrom: 'temp' }, note: { attr: 'temp' } },
    ] } as unknown as Model['profiles'][number];
  const m = { tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' }, profiles: [prof], sites: [], payloads: [], problems: [] } as Model;
  const text = ['{', '  "profileId": "P",', '  "doc": { "name": "temp" },', '  "properties": [', '    {', '      "name": "temp",', '      "unit": "CEL"', '    },', '    { "name":"speed" }', '  ]', '}'].join('\n');
  const t = propertySource(m, 'P', 'temp', text)!;
  assert.deepEqual([t.line, t.rules.map((r) => r.name)], [6, ['c1', 'c2']], 'the "name": "temp" on line 3 is before "properties"; c4 reads no attr under require/when');
  const s = propertySource(m, 'P', 'speed', text)!;
  assert.deepEqual([s.line, s.rules.map((r) => r.name)], [9, ['c2', 'c3']], 'no space after the colon; a when clause');
  const i = propertySource(m, 'P', 'idle', text)!;
  assert.deepEqual([i.line, i.rules], [undefined, []], 'not in the text: no line; no rule');
  assert.equal(i.json, JSON.stringify({ name: 'idle' }, null, 2));
  assert.equal(propertySource(m, 'P', 'temp', 'no properties here')!.line, undefined);
});
