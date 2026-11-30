// Finding 15 oracle (security audit 0.2.14): names from the model that are names of Object.prototype ("constructor", "toString",
// "__proto__") looked up in plain objects (ROLE_TITLE[r], LEVEL_ABBR[…], LINK_CLASS[…], mxMapping.props[id]) gave functions, and
// esc(function) threw — the panel was gone; a NaN or out-of-range timestamp threw in toISOString. The panels draw on: own-property
// lookups only, a total esc(), time formatters that give '' for a time that is none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EntityDetail, TopicDetail } from '@uns-explorer/views';
import type { ModelMap } from '@uns-explorer/ontology';
import { dateTime, detailHtml, esc, own } from '../src/renderer/panels.ts';
import { entityHtml, entityTreeHtml, joinsHtml, mapSvg, propsOf, roleBadge, sourceHtml } from '../src/renderer/model-explorer.ts';
import type { Joins } from '../src/renderer/model-explorer.ts';

const PROTO = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'toLocaleString'];

test('esc is total: undefined, null, numbers and odd objects give text, never a throw', () => {
  const e = esc as (s: unknown) => string;
  assert.equal(e(undefined), '');
  assert.equal(e(null), '');
  assert.equal(e(42), '42');
  assert.match(e(() => 1), /=&gt;/, 'a function becomes its (escaped) text');
  assert.equal(e(Object.create(null)), '');
  assert.equal(e({ toString() { throw new Error('no'); } }), '');
  assert.equal(esc('<a href="x" title=\'y\'>&'), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;');
});

test('own(): only own properties — a prototype name finds nothing; propsOf() gives [] for it', () => {
  const table: Record<string, string> = { ID: 'identifier' };
  for (const n of PROTO) assert.equal(own(table, n), undefined, n);
  assert.equal(own(table, 'ID'), 'identifier');
  const props = JSON.parse('{"__proto__": [{"name": "p"}], "SMProfile-A": [{"name": "a", "role": "PV"}]}') as Record<string, { name: string; role?: string }[]>;
  assert.deepEqual(propsOf(props, '__proto__'), [{ name: 'p' }], 'an own "__proto__" (as JSON and IPC deliver it) is found');
  assert.deepEqual(propsOf(props, 'SMProfile-A'), [{ name: 'a', role: 'PV' }]);
  for (const n of PROTO.filter((x) => x !== '__proto__')) assert.deepEqual(propsOf(props, n), [], n);
  assert.deepEqual(propsOf({}, 'constructor'), []);
});

test('prototype names from the model do not crash the Model Explorer panels', () => {
  for (const n of PROTO) {
    assert.match(roleBadge(n), new RegExp(`title="${n}">${n}<`), `roleBadge ${n}`);
    assert.doesNotThrow(() => entityTreeHtml([{ id: 'm1', level: n, partOf: null }], ''), `entityTreeHtml ${n}`);
    const e = { id: 'm1', name: n, level: n, path: ['m1'], children: [], attributes: [{ name: n, role: n, unit: n, delivery: n, topics: [] }], sources: [] } as unknown as EntityDetail;
    assert.doesNotThrow(() => entityHtml(e, '', undefined, [], undefined), `entityHtml ${n}`);
    const map = { domains: [{ domain: 'equipment', columns: [{ name: 'c', cards: [{ profileId: 'A', name: 'A', attributes: 1 }, { profileId: 'B', name: 'B', attributes: 1 }] }] }],
      links: [{ from: 'A', to: 'B', type: n }], counts: { profiles: 2, properties: 2, withoutProperties: 0, relationships: 1, entities: 0 } } as unknown as ModelMap;
    const svg = mapSvg(map, 1);
    assert.match(svg, /class="mx-link l-other /, `mapSvg ${n}: an unknown relation is a plain line`);
    assert.doesNotMatch(svg, /function|native code/, `mapSvg ${n}`);
  }
});

test('NaN and out-of-range timestamps draw as no time — never a throw', () => {
  for (const t of [Number.NaN, Number.POSITIVE_INFINITY, 8.64e15 + 1, -8.64e15 - 1]) {
    assert.equal(dateTime(t), '', String(t));
    const changes = { topic: 'a.b', bytes: 1, hex: '00', facts: [], series: { kind: 'changes', items: [{ t, text: 'x' }] } } as unknown as TopicDetail;
    assert.doesNotThrow(() => detailHtml(changes), `detailHtml changes ${t}`);
    const numbers = { topic: 'a.b', bytes: 1, hex: '00', facts: [], series: { kind: 'numbers', points: [{ t, v: 1 }, { t: 1, v: 2 }] } } as unknown as TopicDetail;
    assert.doesNotThrow(() => detailHtml(numbers), `detailHtml numbers ${t}`);
    const rec = { key: 's/1', sourceId: 's', id: '1', topic: 'business.x', eventType: 'created', at: t, field: { kind: 'link', field: 'machine_ref' }, value: 'm1', name: { name: 'm1', via: 'id' }, elementId: 'E', how: 'link', data: {} };
    const joins = { id: 'm1', names: [], identity: [], groups: [{ profileId: 'P', profileName: 'P', entity: 'E', count: 1, records: [rec], columns: [] }], live: true } as unknown as Joins;
    assert.doesNotThrow(() => joinsHtml(joins, ''), `joinsHtml ${t}`);
    const src = { sourceId: 's', file: 'f', sourceType: 'rest', profileId: 'P', read: 'GET x', columns: [], edges: [], count: 1, connected: true, records: [{ key: 's/1', id: '1', topic: 't', at: t, eventType: 'created', json: '{}' }] };
    assert.doesNotThrow(() => sourceHtml(src, ''), `sourceHtml ${t}`);
    const e = { id: 'm1', path: ['m1'], children: [], attributes: [{ name: 'a', topics: ['t'], value: '1', at: t }], sources: [] } as unknown as EntityDetail;
    assert.doesNotThrow(() => entityHtml(e, '', undefined, [], undefined), `entityHtml ${t}`);
  }
  assert.equal(dateTime(Date.UTC(2026, 10, 12, 8, 30, 5)), '2026-11-12 08:30:05');
  assert.equal(dateTime(0), '', 'no time');
  assert.equal(dateTime('x' as unknown as number), '');
});
