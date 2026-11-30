// Kafka is not part of the tablet app (owner 11.11.2026: "kein Kafka") — the WebView has no TCP; bridge.ts says so before this is reached
import type { Connector } from '@uns-explorer/connector-api';
export function createKafkaConnector(): Connector { throw new Error('Kafka is not part of the tablet app'); }
