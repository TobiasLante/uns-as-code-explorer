// 0.2.0 A1 oracle: createAvroDecoder (src/avro.ts). A Kafka value in the Confluent wire format — byte 0, a 4-byte big-endian schema
// id, the Avro binary — is decoded with the schema the registry gives for that id (GET <registry>/schemas/ids/<id>, cached).
// The first message of an unknown id starts the fetch and says so; once fetched, every message of that id decodes. Anything that
// is not that format is left to the next decoder (canDecode false). Expectations are built with avsc independently of the decoder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import avro from 'avsc';
import { createAvroDecoder } from '../src/index.ts';

const schema = { type: 'record', name: 'BdeConfirmation', fields: [{ name: 'order_no', type: 'string' }, { name: 'good', type: 'int' }, { name: 'scrap', type: ['null', 'int'], default: null }] };
const type = avro.Type.forSchema(schema as avro.Schema);
const wire = (id: number, value: unknown): Uint8Array => { const head = Buffer.alloc(5); head.writeUInt8(0, 0); head.writeUInt32BE(id, 1); return new Uint8Array(Buffer.concat([head, type.toBuffer(value)])); };
const msg = (payload: Uint8Array) => ({ topic: 'business.factory.erp-bde', payload, receivedAt: 1 });
const registry = 'http://registry.local:8081';

test('the first message of an id starts the fetch, the next ones decode; the registry is asked once per id', async () => {
  const asked: string[] = [];
  const fetcher = (async (url: string) => { asked.push(String(url)); return new Response(JSON.stringify({ schema: JSON.stringify(schema) }), { status: 200 }); }) as typeof fetch;
  const d = createAvroDecoder({ registry, fetcher });
  const m1 = msg(wire(42, { order_no: 'CO-1', good: 12, scrap: 1 }));
  assert.equal(d.canDecode(m1), true);
  assert.deepEqual(d.decode(m1), { ok: false, format: 'avro', error: 'schema 42 is being read from the registry' });
  await d.ready();
  assert.deepEqual(d.decode(m1), { ok: true, format: 'avro', value: { order_no: 'CO-1', good: 12, scrap: 1 } });
  assert.deepEqual(d.decode(msg(wire(42, { order_no: 'CO-2', good: 3, scrap: null }))), { ok: true, format: 'avro', value: { order_no: 'CO-2', good: 3, scrap: null } });
  assert.deepEqual(asked, [`${registry}/schemas/ids/42`]);
});

test('not the wire format ⇒ canDecode false (JSON, too short, another magic byte)', () => {
  const d = createAvroDecoder({ registry, fetcher: (async () => new Response('{}')) as typeof fetch });
  assert.equal(d.canDecode(msg(new TextEncoder().encode('{"a":1}'))), false);
  assert.equal(d.canDecode(msg(new Uint8Array([0, 0, 0]))), false);
  assert.equal(d.canDecode(msg(new Uint8Array([1, 0, 0, 0, 42, 2]))), false);
});

test('a registry that fails or answers no schema: the message says why, and the next message of that id asks again', async () => {
  let n = 0;
  const fetcher = (async () => { n++; return n === 1 ? new Response('nope', { status: 404 }) : new Response(JSON.stringify({ schema: JSON.stringify(schema) }), { status: 200 }); }) as typeof fetch;
  const d = createAvroDecoder({ registry, fetcher });
  const m = msg(wire(7, { order_no: 'X', good: 1, scrap: null }));
  d.decode(m); await d.ready();
  assert.deepEqual(d.decode(m), { ok: false, format: 'avro', error: 'schema 7: the registry answered 404' });
  assert.deepEqual(d.decode(m), { ok: false, format: 'avro', error: 'schema 7 is being read from the registry' }, 'the next message asks again');
  await d.ready();
  assert.deepEqual(d.decode(m), { ok: true, format: 'avro', value: { order_no: 'X', good: 1, scrap: null } });
  assert.equal(n, 2, 'two requests: the failed one and the new one');
});

test('a payload that does not fit its schema is a failed decode with the reason, never a throw', async () => {
  const fetcher = (async () => new Response(JSON.stringify({ schema: JSON.stringify(schema) }), { status: 200 })) as typeof fetch;
  const d = createAvroDecoder({ registry, fetcher });
  const bad = new Uint8Array([0, 0, 0, 0, 9, 0xff, 0xff, 0xff]);
  d.decode(msg(bad)); await d.ready();
  const r = d.decode(msg(bad));
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /^schema 9: /);
});
