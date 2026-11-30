// 0.2.0 A1: Avro values on Kafka in the Confluent wire format (byte 0, 4-byte big-endian schema id, Avro binary); the schema comes from the
// schema registry (GET <registry>/schemas/ids/<id>) and is cached. The decoder interface is synchronous: the first message of an unknown id
// starts the fetch and says so, the next ones decode.
import avro from 'avsc';
import type { Message } from '@uns-explorer/core';
import type { Decoded, Decoder, Value } from '@uns-explorer/decoder-api';

type Entry = { type: avro.Type } | { error: string } | { pending: Promise<void> };

// Avro unions come back as { int: 1 }; the explorer shows the plain value, as JSON would
const plain = (v: unknown): Value => {
  if (v === null || typeof v !== 'object') return (typeof v === 'bigint' ? Number(v) : v) as Value;
  if (Buffer.isBuffer(v)) return v.toString('base64');
  if (Array.isArray(v)) return v.map(plain);
  const o = v as Record<string, unknown>, keys = Object.keys(o);
  if (keys.length === 1 && o.constructor !== Object && /^(int|long|float|double|string|boolean|bytes|null)$|\./.test(keys[0]!)) return plain(o[keys[0]!]);   // a wrapped union branch (avsc class), never a plain record
  return Object.fromEntries(keys.map((k) => [k, plain(o[k])]));
};

export function createAvroDecoder(opts: { registry: string; fetcher?: typeof fetch }): Decoder & { ready(): Promise<void> } {
  const base = opts.registry.replace(/\/+$/, ''), fetcher = opts.fetcher ?? fetch, cache = new Map<number, Entry>();
  const load = (id: number): void => {
    const pending = (async () => {
      try {
        const res = await fetcher(`${base}/schemas/ids/${id}`, { headers: { accept: 'application/vnd.schemaregistry.v1+json' }, signal: AbortSignal.timeout(8000) });
        if (!res.ok) { cache.set(id, { error: `schema ${id}: the registry answered ${res.status}` }); return; }
        const body = (await res.json()) as { schema?: unknown };
        if (typeof body.schema !== 'string') { cache.set(id, { error: `schema ${id}: the registry gave no schema` }); return; }
        cache.set(id, { type: avro.Type.forSchema(JSON.parse(body.schema) as avro.Schema) });
      } catch (e) { cache.set(id, { error: `schema ${id}: ${(e as Error).message}` }); }
    })();
    cache.set(id, { pending });
  };
  return {
    format: 'avro',
    canDecode: (msg: Message) => msg.payload.length >= 6 && msg.payload[0] === 0,
    decode(msg: Message): Decoded {
      const buf = Buffer.from(msg.payload.buffer, msg.payload.byteOffset, msg.payload.byteLength), id = buf.readUInt32BE(1), e = cache.get(id);
      if (e === undefined) { load(id); return { ok: false, format: 'avro', error: `schema ${id} is being read from the registry` }; }
      if ('pending' in e) return { ok: false, format: 'avro', error: `schema ${id} is being read from the registry` };
      if ('error' in e) { cache.delete(id); return { ok: false, format: 'avro', error: e.error }; }   // the next message asks again
      try { return { ok: true, format: 'avro', value: plain(e.type.fromBuffer(buf.subarray(5))) }; }
      catch (err) { return { ok: false, format: 'avro', error: `schema ${id}: ${(err as Error).message}` }; }
    },
    async ready() { await Promise.all([...cache.values()].flatMap((x) => ('pending' in x ? [x.pending] : []))); },
  };
}
