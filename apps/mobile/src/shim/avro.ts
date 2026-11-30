// Avro values come from a Kafka schema registry — Kafka is not part of the tablet app, so neither is Avro
export function createAvroDecoder(): never { throw new Error('Avro (Kafka) is not part of the tablet app'); }
