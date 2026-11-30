// UX-P2J oracle: the JSON decoder (packages/decoder-json/src/json.ts) and decodeWith (packages/decoder-api/src/decode-with.ts)
// against every message of both real hub recordings and the edge cases of the brief.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Message } from '@uns-explorer/core';
import { decodeWith } from '@uns-explorer/decoder-api';
import type { Decoder } from '@uns-explorer/decoder-api';
import { jsonDecoder } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const bytes = (s: string) => new TextEncoder().encode(s);
const msg = (payload: Uint8Array, topic = 't'): Message => ({ topic, payload, receivedAt: 0 });

for (const dir of readdirSync(hubRoot).sort()) {
  test(`${dir}: every JSON payload decodes to JSON.parse of it, every other one is refused`, () => {
    let json = 0, other = 0;
    for (const line of readFileSync(join(hubRoot, dir, 'recording.jsonl'), 'utf8').trim().split('\n')) {
      const r = JSON.parse(line) as { subject: string; data: string; encoding: string };
      const m = msg(Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), r.subject);
      let parsed: unknown, isJson = true;
      try { parsed = JSON.parse(r.data); } catch { isJson = false; }
      if (isJson) {
        json++;
        assert.equal(jsonDecoder.canDecode(m), true, r.subject);
        assert.deepEqual(jsonDecoder.decode(m), { ok: true, format: 'json', value: parsed }, r.subject);
      } else {
        other++;
        const d = jsonDecoder.decode(m);
        assert.ok(!jsonDecoder.canDecode(m) || !d.ok, r.subject);
        assert.equal(d.ok, false, r.subject);
      }
    }
    assert.ok(json > 1000 && other >= 1, `${json} JSON, ${other} other`);
  });
}

test('format is "json"', () => assert.equal(jsonDecoder.format, 'json'));

test('canDecode: by the first character after a BOM and whitespace, valid UTF-8 only', () => {
  const yes = ['{"a":1}', '[1,2]', '"text"', '93.3', '-4', '0', 'true', 'false', 'null', ' \t\r\n{"a":1}', '﻿{"a":1}', '{"a":'];
  const no = ['probe2', '', '   ', 'NaN', '<xml/>', "'x'", '+1', '.5'];
  for (const s of yes) assert.equal(jsonDecoder.canDecode(msg(bytes(s))), true, JSON.stringify(s));
  for (const s of no) assert.equal(jsonDecoder.canDecode(msg(bytes(s))), false, JSON.stringify(s));
  assert.equal(jsonDecoder.canDecode(msg(new Uint8Array([0x7b, 0xff, 0x7d]))), false, 'invalid UTF-8');
});

test('decode: values, BOM and whitespace stripped, exact error texts', () => {
  assert.deepEqual(jsonDecoder.decode(msg(bytes('93.3'))), { ok: true, format: 'json', value: 93.3 });
  assert.deepEqual(jsonDecoder.decode(msg(bytes('﻿ [ {"v": null}, "x" ] '))), { ok: true, format: 'json', value: [{ v: null }, 'x'] });
  assert.deepEqual(jsonDecoder.decode(msg(bytes('"EJECT"'))), { ok: true, format: 'json', value: 'EJECT' });
  assert.deepEqual(jsonDecoder.decode(msg(new Uint8Array([0x7b, 0xff, 0x7d]))), { ok: false, format: 'json', error: 'not UTF-8' });
  for (const s of ['{"a":', 'probe2', '', 'tru']) {
    const d = jsonDecoder.decode(msg(bytes(s)));
    assert.equal(d.ok, false, s);
    if (!d.ok) {
      assert.equal(d.format, 'json');
      assert.match(d.error, /^not JSON: ./, s);
      let expected = '';
      try { JSON.parse(s); } catch (e) { expected = (e as Error).message; }
      assert.equal(d.error, `not JSON: ${expected}`, s);
    }
  }
});

test('decodeWith: the first decoder that can decode wins; none → undefined', () => {
  const calls: string[] = [];
  const fake = (format: string, can: boolean): Decoder => ({
    format,
    canDecode: () => { calls.push(`can:${format}`); return can; },
    decode: () => { calls.push(`decode:${format}`); return { ok: true, format, value: format }; },
  });
  const m = msg(bytes('x'));
  assert.deepEqual(decodeWith([fake('a', false), fake('b', true), fake('c', true)], m), { ok: true, format: 'b', value: 'b' });
  assert.deepEqual(calls, ['can:a', 'can:b', 'decode:b']);
  calls.length = 0;
  assert.deepEqual(decodeWith([fake('c', true), fake('b', true)], m), { ok: true, format: 'c', value: 'c' });
  assert.deepEqual(calls, ['can:c', 'decode:c']);
  assert.equal(decodeWith([fake('a', false)], m), undefined);
  assert.equal(decodeWith([], m), undefined);
  assert.deepEqual(decodeWith([fake('x', false), jsonDecoder], msg(bytes('{"k":2}'))), { ok: true, format: 'json', value: { k: 2 } });
});
