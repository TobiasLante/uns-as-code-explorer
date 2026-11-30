// isomorphic-git/http/node for the tablet build: GitHub's git endpoints send no CORS headers, so a fetch from the WebView is refused.
// On the device the request goes through Capacitor's native HTTP (no CORS); in a desktop browser (the tablet smoke test) through fetch.
// The request body of git-upload-pack is pkt-line text (ASCII: want/have/done) — sent as a string; the response (a packfile) comes back
// as base64 and is decoded to bytes.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import web from 'isomorphic-git/http/web';
import type { GitHttpRequest, GitHttpResponse } from 'isomorphic-git';

async function collect(body: GitHttpRequest['body']): Promise<Uint8Array | undefined> {
  if (!body) return undefined;
  const parts: Uint8Array[] = [];
  for await (const c of body as AsyncIterable<Uint8Array>) parts.push(c);
  const out = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of parts) { out.set(c, at); at += c.length; }
  return out;
}
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));

export async function request(req: GitHttpRequest): Promise<GitHttpResponse> {
  if (!Capacitor.isNativePlatform()) return web.request(req);
  const bytes = await collect(req.body);
  const res = await CapacitorHttp.request({
    url: req.url, method: req.method ?? 'GET', headers: req.headers ?? {}, responseType: 'arraybuffer',
    ...(bytes ? { data: String.fromCharCode(...bytes) } : {}),
  });
  const data: Uint8Array = typeof res.data === 'string' ? fromBase64(res.data) : new Uint8Array(res.data as ArrayBuffer);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(res.headers ?? {})) headers[k.toLowerCase()] = String(v);
  return { url: res.url ?? req.url, method: req.method ?? 'GET', statusCode: res.status, statusMessage: String(res.status), headers, body: (async function* () { yield data; })() };
}
export default { request };
