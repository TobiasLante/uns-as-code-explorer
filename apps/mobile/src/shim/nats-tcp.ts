// 0.2.20-rc5 (nats.js v3): the tablet reaches brokers over wss:// only (security audit 0.2.14, finding 16) — the connector's TCP client
// (@nats-io/transport-node, Node sockets) is replaced by the WebSocket client of @nats-io/nats-core; the connector dials it only for nats://
export { wsconnect as connect } from '@nats-io/nats-core';
