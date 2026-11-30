// Where a secret may go (security audit 0.2.14, findings 3, 6, 17) — plain functions without Node, used by the main process (handlers)
// and by the page (the tablet bundles both).

/** the same broker: the same kind and the same URL (blanks and trailing slashes aside) — a stored secret goes nowhere else */
export function sameBroker(a: { kind: string; url: string }, b: { kind: string; url: string }): boolean {
  const norm = (u: string) => u.trim().replace(/\/+$/, '');
  return a.kind === b.kind && norm(a.url) === norm(b.url);
}

/** the origin a git token may be sent to: https://host[:port] of an https URL; undefined for http, a folder or no URL */
export function httpsOrigin(source: string): string | undefined {
  const t = source.trim();
  if (!/^https:\/\//i.test(t)) return undefined;
  try {
    const u = new URL(t);
    return u.protocol === 'https:' && u.hostname !== '' ? u.origin : undefined;
  } catch {
    return undefined;
  }
}

/** the host of an http(s) URL ('' for a folder or no URL) — the page empties the token field when it changes */
export function hostOf(source: string): string {
  const t = source.trim();
  if (!/^https?:\/\//i.test(t)) return '';
  try { return new URL(t).host.toLowerCase(); } catch { return ''; }
}

/** finding 14: "Open on GitHub" — the line of a file of the model at a commit. Each path segment is encoded, and a path with an empty,
 *  "." or ".." segment gives no link: read by a browser, the link stays on the blob of that commit (no "%2e%2e" to another page). */
export function githubBlobLink(owner: string, repo: string, commit: string, path: string, line?: number): string | undefined {
  const segments = path.split('/');
  if (owner === '' || repo === '' || !/^[0-9a-f]{7,64}$/i.test(commit) || segments.some((s) => s === '' || s === '.' || s === '..')) return undefined;
  const enc = (s: string) => encodeURIComponent(s);
  const at = line !== undefined && Number.isInteger(line) && line > 0 ? `#L${line}` : '';
  return `https://github.com/${enc(owner)}/${enc(repo)}/blob/${commit}/${segments.map(enc).join('/')}${at}`;
}

// finding 17: a broker URL — its scheme, and the address part of each server of a list ("nats://a:4222,nats://b:4222")
const SCHEME = /^\s*([a-z][a-z0-9+.-]*):\/\//i;
const addressOf = (server: string): string => server.trim().replace(SCHEME, '').split(/[/?#]/, 1)[0] ?? '';

/** finding 17: a login inside the URL (user:password@ or token@ before a host) — refused: it would be stored and shown as plain text */
export function urlHasLogin(url: string): boolean {
  return url.split(',').some((server) => addressOf(server).includes('@'));
}

/** the URL without a login in it (each server of a list; the host is after the last @) — how an old saved one is shown */
export function stripLogin(url: string): string {
  return url.split(',').map((server) => server.replace(/^(\s*(?:[a-z][a-z0-9+.-]*:\/\/)?)[^/?#]*@/i, '$1')).join(',');
}

/** finding 17: the connection would carry what it sends without TLS — per connector: NATS tls:// and wss://, or a CA file (not for
 *  ws://); MQTT mqtts:// ssl:// tls:// wss://, or a CA file for mqtt:// and tcp://; Kafka kafka+ssl://, or a CA file */
export function clearTransport(kind: 'nats' | 'mqtt' | 'kafka', url: string, caFile: boolean): boolean {
  const scheme = (SCHEME.exec(url)?.[1] ?? '').toLowerCase();
  if (kind === 'nats') return scheme === 'ws' || (scheme !== 'tls' && scheme !== 'wss' && !caFile);
  if (kind === 'mqtt') {
    if (['mqtts', 'ssl', 'tls', 'wss', 'wxs', 'alis'].includes(scheme)) return false;
    return scheme === 'ws' || scheme === 'wx' || scheme === 'ali' || !caFile;
  }
  return scheme !== 'kafka+ssl' && !caFile;
}

/** finding 17: one line when a password or access key would cross the network as plain text; undefined otherwise */
export function clearTransportWarning(o: { kind: 'nats' | 'mqtt' | 'kafka'; url: string; caFile?: boolean; credentials: boolean }): string | undefined {
  if (!o.credentials || o.url.trim() === '' || !clearTransport(o.kind, o.url, o.caFile === true)) return undefined;
  const scheme = (SCHEME.exec(o.url)?.[1] ?? '').toLowerCase();
  const fix = scheme === 'ws' ? 'wss://' : o.kind === 'nats' ? 'tls:// or wss://, or a CA file' : o.kind === 'mqtt' ? 'mqtts:// or wss://, or a CA file' : 'kafka+ssl:// or a CA file';
  return `⚠ Unencrypted: the password / access key would cross the network as plain text (${scheme !== '' ? `${scheme}:// without TLS` : 'no TLS'}) — use ${fix}.`;
}
