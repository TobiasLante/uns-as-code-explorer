import * as fs from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import git from 'isomorphic-git';
import type { AuthCallback, AuthFailureCallback, GitHttpResponse, HttpClient } from 'isomorphic-git';
import http from 'isomorphic-git/http/node';
import { sha256Hex } from './sha256.ts';
import { ModelFetchError } from './types.ts';
import type { FetchFailure, FetchOptions, FetchResult, ModelSource } from './types.ts';

// F2 (0.2.14): the cache folder of a model URL is a readable host prefix plus 32 hex of the SHA-256 of the clone URL — nothing of the
// URL becomes a path ("https://../...git" gave "../..", and the cleanup of a failed clone removed the folder above the app profile)
function cacheKeyOf(cloneUrl: string): string {
  const host = new URL(cloneUrl).host.toLowerCase().replace(/[^a-z0-9-]+/g, '_').slice(0, 40).replace(/^[_-]+|[_-]+$/g, '');
  return `${host || 'git'}-${sha256Hex(cloneUrl).slice(0, 32)}`;
}

// Turns what the user typed into a model source: "uns-as-code:" is the broker, anything that is not an http(s) address is a local folder,
// and a web address becomes a clone URL (a GitHub ".../tree/<ref>" link also yields the ref). The cache key is derived here so every
// caller gets the same safe cache folder for the same URL.
export function parseModelSource(input: string): ModelSource {
  const text = input.trim();
  if (/^uns-as-code:\s*$/i.test(text)) return { kind: 'broker' };
  if (!/^https?:\/\//i.test(text)) return { kind: 'folder', dir: text };
  const u = new URL(text);
  const parts = u.pathname.split('/').filter((p) => p !== '');
  if (u.hostname === 'github.com' && parts.length >= 2) {
    const owner = parts[0]!;
    const repo = parts[1]!.replace(/\.git$/, '');
    const cloneUrl = `https://github.com/${owner}/${repo}.git`;
    const src: ModelSource = { kind: 'url', cloneUrl, cacheKey: cacheKeyOf(cloneUrl) };
    if (parts[2] === 'tree' && parts.length > 3) (src as { ref?: string }).ref = parts.slice(3).join('/');
    return src;
  }
  const cloneUrl = u.origin + u.pathname.replace(/\/+$/, '');
  return { kind: 'url', cloneUrl, cacheKey: cacheKeyOf(cloneUrl) };
}

function failure(e: unknown): ModelFetchError {
  if (e instanceof ModelFetchError) return e;
  const err = e as { code?: unknown; data?: { statusCode?: unknown }; message?: unknown };
  const message = typeof err.message === 'string' ? err.message : String(e);
  const code = err.code;
  let reason: FetchFailure = 'other';
  if (code === 'UserCanceledError') reason = 'auth';
  else if (code === 'HttpError') {
    const status = err.data?.statusCode;
    if (status === 401 || status === 403) reason = 'auth';
    else if (status === 404) reason = 'not-found';
  } else if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EHOSTUNREACH' || code === 'ETIMEDOUT' || code === 'ECONNRESET') reason = 'unreachable';
  return new ModelFetchError(reason, message);
}

// 0.2.12 (tablet): only fs.promises — Node's, or the one the tablet app puts in its place (IndexedDB); no sync calls
const exists = async (p: string) => { try { await fs.promises.stat(p); return true; } catch { return false; } };
const present = async (p: string) => { try { await fs.promises.lstat(p); return true; } catch { return false; } };

// F3 (0.2.14): the token is bound to one origin. It is offered only when git asks for credentials for an https URL of exactly that
// origin; over http:// never, to another host or port never (cancel: no credentials at all). Default origin: the clone URL's, if https.
const httpsOrigin = (u: string): string | undefined => {
  try { const x = new URL(u); return x.protocol === 'https:' ? x.origin : undefined; } catch { return undefined; }
};
function authFor(src: { cloneUrl: string }, opts: FetchOptions): { onAuth?: AuthCallback; onAuthFailure?: AuthFailureCallback } {
  const token = opts.token;
  if (token === undefined) return {};
  const origin = httpsOrigin(opts.tokenOrigin ?? src.cloneUrl);
  return {
    onAuth: (url) => (origin !== undefined && httpsOrigin(url) === origin ? { username: 'x-access-token', password: token } : { cancel: true }),
    onAuthFailure: () => ({ cancel: true }),
  };
}

// F18 (0.2.14): a hostile repo must not stall the app. Every response is read in full here, before isomorphic-git sees it: the bytes of
// the whole call count against maxBytes, one deadline covers its network part, and either cuts the call ("too big or too slow"). A cut
// never hands git half a response — git writes the fetched refs before it has read the pack, so an earlier clone stays as it was. The
// client gets an AbortSignal, so Node's client (and fetch) close the connection.
const MAX_BYTES = 300 * 1024 * 1024;
const MAX_MS = 180_000;
const TOO_BIG = 'the model repository is too big or too slow';

type Body = NonNullable<GitHttpResponse['body']>;
type Chunks = AsyncIterator<Uint8Array> | Iterator<Uint8Array>;
// a response body as the http clients give it: an async iterator (Node, the tablet), an array of chunks (fetch without streams)
const chunksOf = (body: Body | Iterable<Uint8Array>): Chunks =>
  Symbol.asyncIterator in body ? body[Symbol.asyncIterator]() : Symbol.iterator in body ? body[Symbol.iterator]() : (body as Chunks);
// the read body as isomorphic-git reads it, each chunk handed over once (and so freed)
function replay(chunks: Uint8Array[]): Body {
  return {
    async next() { const value = chunks.shift(); return value === undefined ? { done: true, value: undefined } : { done: false, value }; },
    async return() { chunks.length = 0; return { done: true, value: undefined }; },
    [Symbol.asyncIterator]() { return this; },
  };
}

function guarded(inner: HttpClient, maxBytes: number, timeoutMs: number): { http: HttpClient; cut(): ModelFetchError | undefined; done(): void } {
  const abort = new AbortController();
  let received = 0;
  let over: ModelFetchError | undefined;   // a limit was reached
  let cut: ModelFetchError | undefined;    // ... and a request was refused or broken off for it
  let expire: (e: ModelFetchError) => void = () => {};
  const expired = new Promise<never>((_, reject) => { expire = reject; });
  expired.catch(() => { /* only ever raced against a request */ });
  const stop = (): ModelFetchError => {
    if (over === undefined) { over = new ModelFetchError('other', TOO_BIG); abort.abort(over); expire(over); }
    return over;
  };
  const timer = setTimeout(stop, timeoutMs);
  const request: HttpClient['request'] = async (req) => {
    try {
      if (over !== undefined) throw over;
      const res = await Promise.race([inner.request({ ...req, signal: abort.signal }), expired]);
      if (res.body === undefined) return res;
      const it = chunksOf(res.body);
      const read: Uint8Array[] = [];
      for (;;) {
        const step = await Promise.race([it.next(), expired]);
        if (step.done) break;
        if (!step.value) continue;   // as isomorphic-git's own reader: an empty step is skipped
        received += step.value.byteLength;
        if (received > maxBytes) throw stop();
        read.push(step.value);
      }
      return { ...res, body: replay(read) };
    } catch (e) {
      if (over !== undefined) throw (cut = over);
      throw e;
    }
  };
  return { http: { request }, cut: () => cut, done: () => clearTimeout(timer) };
}

export async function fetchRemote(src: Extract<ModelSource, { kind: 'url' }>, cacheRoot: string, opts: FetchOptions = {}): Promise<FetchResult> {
  // F2: the clone's folder lies strictly inside the cache, whatever cacheKey a caller hands in
  const root = resolve(cacheRoot);
  const dir = resolve(root, src.cacheKey);
  const rel = relative(root, dir);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new ModelFetchError('other', 'the model cache folder lies outside the cache');
  const guard = guarded(http, opts.maxBytes ?? MAX_BYTES, opts.timeoutMs ?? MAX_MS);
  const net = { fs, http: guard.http, dir, url: src.cloneUrl, ...authFor(src, opts) };
  try {
    if (await exists(join(dir, '.git'))) {
      try {
        await git.fetch({ ...net, tags: true, singleBranch: false });
        return { dir };
      } catch (e) {
        return { dir, offline: guard.cut() ?? failure(e) };
      }
    }
    // F2: a failed clone removes the folder only if this call made it
    const made = !(await present(dir));
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      await git.clone({ ...net, noCheckout: true, singleBranch: false });
      return { dir };
    } catch (e) {
      if (made) await fs.promises.rm(dir, { recursive: true, force: true });
      throw guard.cut() ?? failure(e);
    }
  } finally {
    guard.done();
  }
}
