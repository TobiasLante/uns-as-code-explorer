// UX-P5D oracle: lintNames (packages/quality/src/naming.ts) on the topic tree of both real hub recordings and hand-made trees.
// per-recording
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TopicTree } from '@uns-explorer/core';
import { lintNames } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
function tree(topics: string[], separator = '/') {
  const t = new TopicTree({ separator });
  for (const topic of topics) t.insert({ topic, payload: new Uint8Array(), receivedAt: 0 });
  return t.root;
}
const ALLOWED = /^[A-Za-z0-9_\-#:]$/;

for (const dir of readdirSync(hubRoot).sort()) {
  test(`${dir}: the event node of sgm-004 mixes camelCase and snake_case; every level with a character outside the set is found`, () => {
    const subjects = [...new Set(readFileSync(join(hubRoot, dir, 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => (JSON.parse(l) as { subject: string }).subject))];
    const f = lintNames(tree(subjects, '.'));
    const ev = f.find((x) => x.kind === 'mixed-styles' && x.path.join('.') === 'factory.werk1.sgm-004.event');
    assert.ok(ev, 'mixed styles on the event node');
    assert.equal(ev.detail, 'camelCase + snake_case');
    assert.ok(ev.names.includes('qty_good') && ev.names.includes('shotCount') && !ev.names.includes('status'), ev.names.join(','));
    assert.deepEqual(ev.names, [...ev.names].sort());
    const special = new Set<string>();
    for (const s of subjects) { const lv = s.split('.'); lv.forEach((n, i) => { if ([...n].some((c) => !ALLOWED.test(c))) special.add(lv.slice(0, i + 1).join('.')); }); }
    assert.deepEqual(f.filter((x) => x.kind === 'special-characters').map((x) => x.path.join('.')).sort(), [...special].sort());
    assert.ok(f.filter((x) => x.kind === 'special-characters').every((x) => x.detail === '%'), 'the recorded ids carry %');
    assert.deepEqual(f.filter((x) => x.kind === 'case-duplicates'), []);
  });
}

test('styles: each regex, the #index stripped, and names without a style do not count', () => {
  const kinds = (leaves: string[]) => lintNames(tree(leaves.map((l) => `m/${l}`))).filter((x) => x.kind === 'mixed-styles');
  assert.deepEqual(kinds(['aB', 'a_b']), [{ kind: 'mixed-styles', path: ['m'], names: ['aB', 'a_b'], detail: 'camelCase + snake_case' }]);
  assert.equal(kinds(['spindle-speed', 'feedRate'])[0]?.detail, 'camelCase + kebab-case', 'styles in the order of the sorted names');
  assert.equal(kinds(['FeedRate', 'MAX_SPEED', 'x1_y'])[0]?.detail, 'PascalCase + UPPER_SNAKE + snake_case');
  assert.deepEqual(kinds(['status', 'mode', 'partMass_g', 'qty_good']), [], 'one style only (plain words and partMass_g have none)');
  assert.deepEqual(kinds(['tempC#0', 'tempC#1', 'cool_flow#2']).map((x) => x.names), [['cool_flow#2', 'tempC#0', 'tempC#1']], 'index stripped for the style, names kept');
  assert.equal(kinds(['a2B', 'Ab'])[0]?.detail, 'PascalCase + camelCase', 'Ab sorts before a2B (capitals first)');
  assert.deepEqual(kinds(['AB', 'a_b']), [], 'AB has no style (PascalCase needs a lower-case letter or digit after the capital)');
});

test('mixed styles compare only leaf children, per node', () => {
  const f = lintNames(tree(['m/aB/x', 'm/a_b', 'n/cD', 'n/c_d', 'n/e_f'])).filter((x) => x.kind === 'mixed-styles');
  assert.deepEqual(f.map((x) => [x.path.join('/'), x.names.join(',')]), [['n', 'cD,c_d,e_f']], 'aB under m is no leaf');
});

test('special characters: one finding per level, the characters in order of first appearance; an empty level', () => {
  const f = lintNames(tree(['a b/x', 'ok/Grö ße', 'ok//y', 'ok/v1.2'])).filter((x) => x.kind === 'special-characters');
  assert.deepEqual(f, [
    { kind: 'special-characters', path: ['a b'], names: ['a b'], detail: ' ' },
    { kind: 'special-characters', path: ['ok', ''], names: [''], detail: 'empty level' },
    { kind: 'special-characters', path: ['ok', 'Grö ße'], names: ['Grö ße'], detail: 'ö ß' },
    { kind: 'special-characters', path: ['ok', 'v1.2'], names: ['v1.2'], detail: '.' },
  ]);
});

test('case duplicates: siblings equal except for case, sorted names; order of all findings is a pre-order walk by sorted name', () => {
  const f = lintNames(tree(['p/Temp', 'p/temp', 'p/TEMP', 'p/other', 'b/x y', 'b/Mode', 'b/mode']));
  assert.deepEqual(f, [
    { kind: 'case-duplicates', path: ['b'], names: ['Mode', 'mode'], detail: 'mode' },
    { kind: 'special-characters', path: ['b', 'x y'], names: ['x y'], detail: ' ' },
    { kind: 'case-duplicates', path: ['p'], names: ['TEMP', 'Temp', 'temp'], detail: 'temp' },
  ]);
  assert.deepEqual(lintNames(tree([])), []);
});
