// What the tablet cannot (or may not) dial, said before a connector tries — the WebView has no TCP. Brokers only over an encrypted
// websocket: ws:// would carry the access key or password in clear text (security audit 0.2.14, finding 16; the page's CSP and
// Android's network security config refuse it as well, this says why).
import type { ConnectRequest } from '../../desktop/src/main/api.ts';

export function tabletRefuses(req: Pick<ConnectRequest, 'kind' | 'url' | 'credsFile' | 'caFile'>): string | undefined {
  if (req.kind === 'kafka') return 'Kafka is not part of the tablet app — use the desktop Explorer for Kafka.';
  // a NATS URL may list several servers, comma-separated: each one counts
  const urls = req.url.split(',').map((u) => u.trim()).filter((u) => u !== '');
  if (urls.length === 0 || urls.some((u) => !/^wss?:\/\//i.test(u))) return `On the tablet the Explorer connects over a websocket only (wss://…); ${req.url} needs the desktop Explorer.`;
  if (urls.some((u) => /^ws:\/\//i.test(u))) return `On the tablet the Explorer connects over wss:// only — ws:// is not encrypted, the access key or password would go over the network in clear text. Use the broker's wss:// address.`;
  if (req.credsFile || req.caFile) return 'On the tablet use the access key (or user and password) — a creds file or CA file is read by the desktop Explorer only.';
  return undefined;
}
