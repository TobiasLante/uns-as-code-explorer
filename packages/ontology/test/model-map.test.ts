// UX-P19A oracle: modelMap (packages/ontology/src/model-map.ts) — the whole model on one canvas: domains (the profile folders),
// equipment columns by ISA-95 level, cards with their attribute count, contract and parentType links, the counts of the header.
// The real model at unsac/10.3.0 (expectations computed from its files) and a hand-made model for every rule.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject, Profile } from '@uns-explorer/model-git';
import { modelMap, EQUIPMENT_LEVELS, DOMAIN_ORDER } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mmap-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('the constants: ISA-95 equipment levels top down, the domain order', () => {
  assert.deepEqual(EQUIPMENT_LEVELS, ['Enterprise', 'Site', 'Area', 'WorkCenter', 'ProcessCell', 'ProductionUnit', 'ProductionLine', 'StorageZone', 'Unit', 'WorkUnit', 'EquipmentModule', 'ControlModule']);
  assert.deepEqual(DOMAIN_ORDER, ['equipment', 'operations', 'batch', 'material', 'quality', 'personnel', 'intelligence', 'other']);
});

test('real: every profile on exactly one card, in the domain of its folder; equipment by level; the counts', () => {
  const m = modelMap(model, 'werk1');
  const cards = m.domains.flatMap((d) => d.columns.flatMap((c) => c.cards.map((x) => ({ ...x, domain: d.domain, column: c.name }))));
  assert.deepEqual(cards.map((c) => c.profileId).sort(), model.profiles.map((p) => p.profileId).sort());
  for (const p of model.profiles) {
    const c = cards.find((x) => x.profileId === p.profileId)!;
    const folder = /^standard\/profiles\/([^/]+)\//.exec(p.path)?.[1] ?? '';
    assert.equal(c.domain, (DOMAIN_ORDER as readonly string[]).includes(folder) && folder !== 'other' ? folder : 'other', p.profileId);
    assert.equal(c.attributes, p.properties.length, p.profileId);
    const lvl = (p.json['isa95'] as JsonObject | undefined)?.['equipmentLevel'];
    if (c.domain === 'equipment') assert.equal(c.column, typeof lvl === 'string' && EQUIPMENT_LEVELS.includes(lvl) ? lvl : 'classes', p.profileId);
    else assert.equal(c.column, c.domain, p.profileId);
  }
  assert.deepEqual(m.domains.map((d) => d.domain), DOMAIN_ORDER.filter((d) => cards.some((c) => c.domain === d)), 'domains in order, only those with cards');
  const eq = m.domains.find((d) => d.domain === 'equipment')!;
  assert.deepEqual(eq.columns.map((c) => c.name), [...EQUIPMENT_LEVELS.filter((l) => cards.some((c) => c.domain === 'equipment' && c.column === l)), ...(cards.some((c) => c.domain === 'equipment' && c.column === 'classes') ? ['classes'] : [])]);
  assert.ok(eq.columns.length >= 4, 'Enterprise, Site, Area, … as columns');
  assert.ok(m.domains.find((d) => d.domain === 'operations')!.columns[0]!.cards.some((c) => c.profileId === 'SMProfile-ProductionOrder'));
  const w = model.sites.find((s) => s.name === 'werk1')!;
  assert.deepEqual(m.counts, {
    profiles: model.profiles.length, properties: model.profiles.reduce((n, p) => n + p.properties.length, 0),
    withoutProperties: model.profiles.filter((p) => p.properties.length === 0).length, relationships: m.links.length, entities: w.instances.length,
  });
  for (const col of m.domains.flatMap((d) => d.columns)) assert.deepEqual(col.cards.map((c) => c.name), [...col.cards.map((c) => c.name)].sort(), col.name);
});

test('real: links from contract.json (node profile → target node profile, both profiles of the model, no twice) and parentType', () => {
  const m = modelMap(model, 'werk1');
  const nodes = model.contract!.json['nodes'] as Record<string, { profile?: unknown }>;
  const ids = new Set(model.profiles.map((p) => p.profileId));
  const profOf = (l: string) => (typeof nodes[l]?.profile === 'string' ? nodes[l]!.profile as string : undefined);
  const want: string[] = [];
  for (const e of model.contract!.json['edges'] as { type: string; from: string; to: string[] }[]) {
    const f = profOf(e.from);
    for (const t of e.to) { const p = profOf(t); if (f && p && ids.has(f) && ids.has(p)) { const k = `${f}|${p}|${e.type}|contract`; if (!want.includes(k)) want.push(k); } }
  }
  assert.deepEqual(m.links.filter((l) => l.kind === 'contract').map((l) => `${l.from}|${l.to}|${l.type}|${l.kind}`), want);
  assert.ok(want.length > 50);
  assert.ok(m.links.some((l) => l.kind === 'parent' && l.from === 'SMProfile-CNC-Machine' && l.to === 'SMProfile-Machine' && l.type === 'parentType'), 'parentType "Machine" is the node label of SMProfile-Machine');
  const kinds = m.links.map((l) => l.kind);
  assert.deepEqual(kinds, [...kinds].sort((a, b) => (a === b ? 0 : a === 'contract' ? -1 : 1)), 'contract links first, then parent links');
});

// hand-made
const P = (profileId: string, folder: string, json: JsonObject = {}, n = 0): Profile =>
  ({ path: `standard/profiles/${folder}/${profileId}.json`, profileId, json: { profileId, ...json }, properties: Array.from({ length: n }, (_, i) => ({ name: `p${i}` })), constraints: [] });
const hand = (): Model => ({
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: {
    nodes: { Site: { profile: 'P-Site' }, Line: { profile: 'P-Line' }, Machine: { profile: 'P-Mach' }, Order: { profile: 'P-Order' }, Ghost: { profile: 'P-Ghost' }, Bare: {} },
    edges: [
      { type: 'PART_OF', from: 'Line', to: ['Site'] }, { type: 'PART_OF', from: 'Machine', to: ['Line', 'Ghost', 'Bare', 'Nowhere'] },
      { type: 'PART_OF', from: 'Machine', to: ['Line'] }, { type: 'FOR_EQUIPMENT', from: 'Order', to: ['Machine'] }, { type: 'SELF', from: 'Order', to: ['Order'] },
      { type: 'BROKEN', from: 'Order' }, null, { type: 'NOFROM', to: ['Site'] },
    ] } },
  profiles: [
    P('P-Mach', 'equipment', { displayName: 'Machine', isa95: { objectModel: 'Equipment', equipmentLevel: 'Unit' }, abstract: true }, 3),
    P('P-Site', 'equipment', { displayName: 'Site', isa95: { objectModel: 'Equipment', equipmentLevel: 'Site' } }, 2),
    P('P-Line', 'equipment', { displayName: 'Line', isa95: { objectModel: 'Equipment', equipmentLevel: 'WorkCenter' } }, 1),
    P('P-Class', 'equipment', { displayName: 'Equipment class', isa95: { objectModel: 'EquipmentClass' } }),
    P('P-Odd', 'equipment', { displayName: 'Odd', isa95: { equipmentLevel: 'Galaxy' } }),
    P('P-Order', 'operations', { displayName: 'Order', isa95: { objectModel: 'OperationsRequest' } }, 4),
    P('P-Batch', 'batch', { displayName: 'Batch' }, 1),
    P('P-B2', 'batch', { displayName: 'Batch' }, 1),
    P('P-CNC', 'equipment', { displayName: 'CNC', parentType: 'Machine', isa95: { equipmentLevel: 'Unit' } }, 5),
    P('P-Sub', 'operations', { displayName: 'Sub order', parentType: 'P-Order' }),
    P('P-Lost', 'other-folder', { displayName: 'Lost', parentType: 'Missing' }),
    { path: 'standard/profiles/root.json', profileId: 'P-Root', json: { profileId: 'P-Root', parentType: 'P-Root' }, properties: [], constraints: [] },
  ],
  sites: [{ name: 's', files: [], sources: [], instances: [{ id: 'a', partOf: null, file: 'i' }, { id: 'b', partOf: 'a', file: 'i' }] }],
  payloads: [], problems: [],
});

test('hand-made: domains, equipment columns by level (unknown or no level → classes), card fields, sorting (same name: by profileId)', () => {
  const m = modelMap(hand(), 's');
  assert.deepEqual(m.domains.map((d) => [d.domain, d.columns.map((c) => [c.name, c.cards.map((x) => x.profileId)])]), [
    ['equipment', [['Site', ['P-Site']], ['WorkCenter', ['P-Line']], ['Unit', ['P-CNC', 'P-Mach']], ['classes', ['P-Class', 'P-Odd']]]],
    ['operations', [['operations', ['P-Order', 'P-Sub']]]],
    ['batch', [['batch', ['P-B2', 'P-Batch']]]],
    ['other', [['other', ['P-Lost', 'P-Root']]]],
  ]);
  const card = m.domains[0]!.columns[2]!.cards[1]!;
  assert.deepEqual(card, { profileId: 'P-Mach', name: 'Machine', objectModel: 'Equipment', level: 'Unit', attributes: 3, abstract: true });
  assert.deepEqual(m.domains[0]!.columns[3]!.cards[1], { profileId: 'P-Odd', name: 'Odd', level: 'Galaxy', attributes: 0, abstract: false });
  assert.deepEqual(m.domains[3]!.columns[0]!.cards[1], { profileId: 'P-Root', name: 'P-Root', attributes: 0, abstract: false });
});

test('hand-made: links — resolved, deduplicated, malformed skipped, self kept; parentType by id or node label; counts', () => {
  const m = modelMap(hand(), 's');
  assert.deepEqual(m.links, [
    { from: 'P-Line', to: 'P-Site', type: 'PART_OF', kind: 'contract' },
    { from: 'P-Mach', to: 'P-Line', type: 'PART_OF', kind: 'contract' },
    { from: 'P-Order', to: 'P-Mach', type: 'FOR_EQUIPMENT', kind: 'contract' },
    { from: 'P-Order', to: 'P-Order', type: 'SELF', kind: 'contract' },
    { from: 'P-CNC', to: 'P-Mach', type: 'parentType', kind: 'parent' },
    { from: 'P-Sub', to: 'P-Order', type: 'parentType', kind: 'parent' },
  ], 'Ghost is no profile of the model, Bare has none, Nowhere is no node; a parent that is missing or the profile itself: no link');
  assert.deepEqual(m.counts, { profiles: 12, properties: 17, withoutProperties: 5, relationships: 6, entities: 2 });
  assert.equal(modelMap(hand(), 'nowhere').counts.entities, 0);
  const { contract: _c, ...bare } = hand();
  assert.deepEqual(modelMap(bare, 's').links, [{ from: 'P-Sub', to: 'P-Order', type: 'parentType', kind: 'parent' }],
    'no contract: only the parentType that names a profile id (the node label "Machine" cannot be resolved)');
});
