import { readFileSync } from 'node:fs';
import mqtt from 'mqtt';
import type { IClientOptions, MqttClient } from 'mqtt';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import type { ConnectFailure, ConnectOptions, Connector, ConnectorInfo } from '@uns-explorer/connector-api';

export function mqttErrorReason(e: unknown): ConnectFailure {
  if (!(e instanceof Error)) return 'other';
  const code = (e as { code?: unknown }).code;
  if (typeof code === 'number') {
    return code === 4 || code === 5 || code === 134 || code === 135 ? 'auth' : 'other';
  }
  if (typeof code === 'string') {
    if (['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ETIMEDOUT'].includes(code)) return 'unreachable';
    if (/CERT|UNABLE_TO_VERIFY|ERR_TLS|ERR_SSL/.test(code)) return 'tls';
    if (code === 'ECONNRESET' && e.message.includes('TLS')) return 'tls';
    return 'other';
  }
  return e.message === 'connack timeout' ? 'unreachable' : 'other';
}

export function createMqttConnector(): Connector {
  let client: MqttClient | undefined;
  let url = '';
  let link: ConnectorInfo['link'];
  let handler: ((topic: string, payload: Uint8Array, packet: { qos: number; retain: boolean }) => void) | undefined;

  return {
    kind: 'mqtt',
    async connect(opts: ConnectOptions): Promise<void> {
      url = opts.url;
      if (opts.credsFile !== undefined) throw new ConnectError('other', 'a creds file is for NATS, not MQTT');
      const o: IClientOptions = { reconnectPeriod: 0, connectTimeout: 5000, rejectUnauthorized: true };
      // 0.2.7 UX-AK4 (owner 29.10.2026: the demo key pasted into "Access key" with MQTT picked → "Not authorized"): the access key is
      // the MQTT password too (the demo broker takes the bearer JWT there); MQTT 3.1.1 sends a password only with a user name
      if (opts.password !== undefined && opts.accessKey !== undefined) throw new ConnectError('other', 'give either the password or the access key, not both — empty one of the two fields');
      const password = opts.password ?? opts.accessKey?.trim();
      if (opts.user !== undefined) o.username = opts.user;
      if (password !== undefined) { o.password = password; o.username ??= 'uns-explorer'; }
      let target = opts.url;
      if (opts.caFile !== undefined) {
        // SEC-17 (audit 0.2.14 #17): a CA file means TLS — MQTT over ws:// went out in clear text and the CA file was not used
        if (/^ws:\/\//i.test(target.trim())) throw new ConnectError('tls', 'a CA file needs wss://');
        try { o.ca = readFileSync(opts.caFile); } catch (e) { throw new ConnectError('other', `cannot read ${opts.caFile}: ${(e as Error).message}`); }
        target = target.replace(/^(mqtt|tcp):\/\//, 'mqtts://');
      }
      try { client = await mqtt.connectAsync(target, o); } catch (e) { throw new ConnectError(mqttErrorReason(e), (e as Error).message); }
      link = undefined;
      const c = client;
      // the client does not reconnect (reconnectPeriod 0): a lost connection stays lost, so it must be said. mqtt.js gives the reason in
      // an 'error' before the 'close'; a connection the broker ends in order has none. After close() the end is our own, not a loss.
      let lastError: Error | undefined;
      c.on('error', (e) => { lastError = e; });
      c.on('close', () => { if (client === c) link = { state: 'closed', reason: lastError?.message ?? 'the broker closed the connection' }; });
    },
    async subscribeAll(onMessage: (m: Message) => void): Promise<void> {
      if (client === undefined) return;
      handler = (topic, payload, packet) => onMessage({ topic, payload: new Uint8Array(payload), receivedAt: Date.now(), meta: { qos: String(packet.qos), retained: String(packet.retain) } });
      client.on('message', handler);
      await client.subscribeAsync('#', { qos: 2 });
    },
    info(): ConnectorInfo {
      return { kind: 'mqtt', url, streams: [], ...(link ? { link: { ...link } } : {}) };
    },
    async close(): Promise<void> {
      if (client === undefined) return;
      const c = client;
      client = undefined;
      link = { state: 'closed' };
      if (handler !== undefined) c.off('message', handler);
      handler = undefined;
      await c.endAsync(true);
    },
  };
}
