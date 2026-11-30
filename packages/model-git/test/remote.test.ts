// UX-P14B oracle: parseModelSource / fetchRemote (packages/model-git/src/remote.ts) and ModelRepo.branch (repo.ts) — a real git
// smart-HTTP server (git http-backend behind node:http) serving a bare repo built from the model bundle: public, behind a token,
// missing, and gone. Every expectation is read from the bare repo with git itself.
// 0.2.14 security round (audit findings 2, 3, 18): the same server over https as well (a certificate made for this test and trusted by
// this test process only), and stand-ins that answer 401, flood or stall.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import https from 'node:https';
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { ModelFetchError } from '../src/index.ts';
import { openRepo, parseModelSource, fetchRemote, loadModel } from '../src/index.ts';
import type { ModelSource } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const TOKEN = 'tok-' + Math.random().toString(36).slice(2);
let tmp = '', projects = '', bare = '', base = '', tlsBase = '', key = '', cert = '';
let server: Server;
// every server this file starts is closed at the end, also when a test hangs (a stalled fetch without a deadline)
const servers: (Server | https.Server)[] = [];
// F3: each request the git servers got, with the Authorization header it carried
const asked: { secure: boolean; path: string; auth: string | undefined }[] = [];
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const show = (rev: string) => execFileSync('git', ['-C', bare, 'show', rev], { encoding: 'utf8' });
const portOf = (s: Server | https.Server) => { const a = s.address(); return typeof a === 'object' && a ? a.port : 0; };
function listen<S extends Server | https.Server>(s: S): Promise<S> {
  servers.push(s);
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r(s)));
}

function serve(tls?: { key: string; cert: string }): Promise<Server | https.Server> {
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x');
    asked.push({ secure: tls !== undefined, path: url.pathname, auth: req.headers.authorization });
    if (url.pathname.startsWith('/private/')) {
      const auth = req.headers.authorization ?? '';
      const [, pass] = Buffer.from(auth.replace(/^Basic /, ''), 'base64').toString().split(':');
      if (!auth.startsWith('Basic ') || pass !== TOKEN) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }); res.end(); return; }
    }
    const cgi = spawn('git', ['http-backend'], { env: {
      ...process.env, GIT_PROJECT_ROOT: projects, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname.replace(/^\/(public|private)/, ''),
      REQUEST_METHOD: req.method ?? 'GET', QUERY_STRING: url.search.slice(1), CONTENT_TYPE: req.headers['content-type'] ?? '', REMOTE_ADDR: '127.0.0.1',
    } });
    req.pipe(cgi.stdin);
    let head: Buffer = Buffer.alloc(0); let sent = false;
    cgi.stdout.on('data', (d: Buffer) => {
      if (sent) { res.write(d); return; }
      head = Buffer.concat([head, d]);
      const cut = head.indexOf('\r\n\r\n');
      if (cut < 0) return;
      const lines = head.subarray(0, cut).toString().split('\r\n');
      const status = lines.find((l) => l.startsWith('Status:'));
      const headers: Record<string, string> = {};
      for (const l of lines) { const i = l.indexOf(':'); if (i > 0 && !l.startsWith('Status:')) headers[l.slice(0, i)] = l.slice(i + 1).trim(); }
      res.writeHead(status ? Number(status.split(' ')[1]) : 200, headers);
      sent = true;
      res.write(head.subarray(cut + 4));
    });
    cgi.stdout.on('end', () => res.end());
  };
  return listen(tls ? https.createServer(tls, handler) : createServer(handler));
}

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'ux-remote-'));
  projects = join(tmp, 'projects');
  bare = join(projects, 'osf.git');
  git('init', '-q', '--bare', bare);
  git('-C', bare, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*');
  git('-C', bare, 'update-ref', 'refs/heads/main', 'unsac/10.3.0^{commit}');
  git('-C', bare, 'update-ref', 'refs/heads/next', 'unsac/10.2.0^{commit}');
  git('-C', bare, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  server = await serve() as Server;
  base = `http://127.0.0.1:${portOf(server)}`;
  // a certificate for 127.0.0.1, made here; this process trusts it (isomorphic-git's node client goes through https.globalAgent)
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', join(tmp, 'key.pem'),
    '-out', join(tmp, 'cert.pem'), '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  key = readFileSync(join(tmp, 'key.pem'), 'utf8');
  cert = readFileSync(join(tmp, 'cert.pem'), 'utf8');
  https.globalAgent.options.ca = [cert];
  tlsBase = `https://127.0.0.1:${portOf(await serve({ key, cert }))}`;
});
after(() => {
  for (const s of servers) { s.close(); s.closeAllConnections(); }
  rmSync(tmp, { recursive: true, force: true });
});

const reason = (r: string) => (e: unknown) => e instanceof ModelFetchError && e.reason === r;
// F2 (contract 0.2.14): the cache folder is a readable host prefix plus 32 hex of the SHA-256 of the clone URL — node:crypto here
// checks the app's own SHA-256 there
const cacheKeyOf = (prefix: string, cloneUrl: string) => `${prefix}-${createHash('sha256').update(cloneUrl).digest('hex').slice(0, 32)}`;

test('parseModelSource: a folder, a GitHub link with and without a branch (which may hold a "/"), any other git URL', () => {
  assert.deepEqual(parseModelSource('  /home/u/osf-schemas  '), { kind: 'folder', dir: '/home/u/osf-schemas' });
  assert.deepEqual(parseModelSource('C:\\models\\osf'), { kind: 'folder', dir: 'C:\\models\\osf' });
  assert.deepEqual(parseModelSource('https://github.com/TobiasLante/osf-schemas/tree/next'),
    { kind: 'url', cloneUrl: 'https://github.com/TobiasLante/osf-schemas.git', ref: 'next', cacheKey: cacheKeyOf('github_com', 'https://github.com/TobiasLante/osf-schemas.git') });
  assert.deepEqual(parseModelSource('https://github.com/acme/model/tree/feature/isa-95/'),
    { kind: 'url', cloneUrl: 'https://github.com/acme/model.git', ref: 'feature/isa-95', cacheKey: cacheKeyOf('github_com', 'https://github.com/acme/model.git') });
  for (const u of ['https://github.com/acme/model', 'https://github.com/acme/model/', 'https://github.com/acme/model.git', 'https://github.com/acme/model?tab=readme#x']) {
    assert.deepEqual(parseModelSource(u), { kind: 'url', cloneUrl: 'https://github.com/acme/model.git', cacheKey: cacheKeyOf('github_com', 'https://github.com/acme/model.git') }, u);
  }
  assert.deepEqual(parseModelSource('https://git.example.com:8443/team/uns/model.git'),
    { kind: 'url', cloneUrl: 'https://git.example.com:8443/team/uns/model.git', cacheKey: cacheKeyOf('git_example_com_8443', 'https://git.example.com:8443/team/uns/model.git') });
  assert.deepEqual(parseModelSource('http://127.0.0.1:9/public/osf.git/'),
    { kind: 'url', cloneUrl: 'http://127.0.0.1:9/public/osf.git', cacheKey: cacheKeyOf('127_0_0_1_9', 'http://127.0.0.1:9/public/osf.git') });
  assert.deepEqual(parseModelSource('https://h.example/team x/m.git'), { kind: 'url', cloneUrl: 'https://h.example/team%20x/m.git', cacheKey: cacheKeyOf('h_example', 'https://h.example/team%20x/m.git') }, 'no path segment becomes a folder');
  assert.deepEqual(parseModelSource('HTTPS://GitHub.com/acme/model/tree/main'), { kind: 'url', cloneUrl: 'https://github.com/acme/model.git', ref: 'main', cacheKey: cacheKeyOf('github_com', 'https://github.com/acme/model.git') }, 'scheme and host in capitals');
});

test('fetchRemote clones once into the cache; branch() and the tags read the clone; a branch is a version to load', async () => {
  const cache = join(tmp, 'cache1');
  const src = parseModelSource(`${base}/public/osf.git`);
  assert.equal(src.kind, 'url');
  if (src.kind !== 'url') return;
  const r = await fetchRemote(src, cache);
  assert.deepEqual(r, { dir: join(cache, src.cacheKey) });
  assert.ok(existsSync(join(r.dir, '.git')), 'a clone with its .git');
  const repo = openRepo(r.dir);
  const want = git('-C', bare, 'tag', '-l', 'unsac/*').split('\n').filter((t) => /^unsac\/\d+\.\d+\.\d+$/.test(t));
  assert.deepEqual((await repo.tags()).map((t) => t.name).sort(), want.sort());
  const next = await repo.branch('next');
  assert.ok(next);
  assert.deepEqual([next.name, next.version, next.commit, next.subject], ['next', '', git('-C', bare, 'rev-parse', 'next'), git('-C', bare, 'log', '-1', '--format=%s', 'next')]);
  assert.equal(next.author, git('-C', bare, 'log', '-1', '--format=%an', 'next'));
  assert.equal(next.date, new Date(Number(git('-C', bare, 'log', '-1', '--format=%ct', 'next')) * 1000).toISOString());
  assert.notEqual(next.commit, (await repo.branch('main'))?.commit, 'two branches, two commits');
  // a file that differs between the two branches, read at each
  const differs = git('-C', bare, 'diff', '--name-only', 'next', 'main').split('\n')[0]!;
  assert.ok(differs !== '' && show(`next:${differs}`) !== show(`main:${differs}`));
  assert.equal(await repo.read('next', differs), show(`next:${differs}`));
  assert.equal(await repo.read('main', differs), show(`main:${differs}`));
  assert.deepEqual(await repo.list('next', 'sites/werk1/sources'), git('-C', bare, 'ls-tree', '-r', '--name-only', 'next', 'sites/werk1/sources').split('\n').sort());
  assert.equal(await repo.branch('nope'), undefined);
  await assert.rejects(repo.read('nope', 'standard/contract.json'));
  const m = await loadModel(repo, next);
  assert.equal(m.tag.name, 'next');
  assert.ok(m.sites.some((s) => s.name === 'werk1'));
});

test('fetchRemote again: the moved branch and a new tag arrive; a tag name wins over a branch of the same name', async () => {
  const cache = join(tmp, 'cache2');
  const src = parseModelSource(`${base}/public/osf.git`);
  if (src.kind !== 'url') throw new Error('url');
  await fetchRemote(src, cache);
  git('-C', bare, 'update-ref', 'refs/heads/next', 'unsac/10.3.0^{commit}');
  // main is the clone's own local branch too (refs/heads/main): after the fetch the remote's main counts, not the old local one
  git('-C', bare, 'update-ref', 'refs/heads/main', 'unsac/10.2.0^{commit}');
  git('-C', bare, 'tag', 'unsac/99.0.0', 'unsac/10.2.0^{commit}');
  git('-C', bare, 'update-ref', 'refs/heads/unsac/10.3.0', 'unsac/10.2.0^{commit}');
  try {
    const r = await fetchRemote(src, cache);
    assert.deepEqual(r, { dir: join(cache, src.cacheKey) }, 'the same folder, no offline mark');
    const repo = openRepo(r.dir);
    assert.equal((await repo.branch('next'))?.commit, git('-C', bare, 'rev-parse', 'next'), 'the branch moved on the server');
    assert.equal((await repo.branch('main'))?.commit, git('-C', bare, 'rev-parse', 'main'), 'the fetched main, not the stale local one');
    const differs = git('-C', bare, 'diff', '--name-only', 'unsac/10.2.0', 'unsac/10.3.0').split('\n')[0]!;
    assert.equal(await repo.read('main', differs), show(`unsac/10.2.0:${differs}`), 'read at the fetched main');
    assert.equal((await repo.tags())[0]?.name, 'unsac/99.0.0', 'the new tag is there, newest first');
    assert.equal(await repo.read('unsac/10.3.0', differs), show(`unsac/10.3.0:${differs}`), 'the tag, not the branch unsac/10.3.0');
  } finally {
    git('-C', bare, 'update-ref', 'refs/heads/next', 'unsac/10.2.0^{commit}');
    git('-C', bare, 'update-ref', 'refs/heads/main', 'unsac/10.3.0^{commit}');
    git('-C', bare, 'tag', '-d', 'unsac/99.0.0');
    git('-C', bare, 'update-ref', '-d', 'refs/heads/unsac/10.3.0');
  }
});

// F3 (contract 0.2.14): the token is sent over https only — the private repo is cloned from the https server; over http:// even the
// right token never leaves the app
test('a repo behind a token (https): none or a wrong one is "auth"; the right one clones; over http:// it is never sent; a missing repo is "not-found"', async () => {
  const src = parseModelSource(`${tlsBase}/private/osf.git`);
  if (src.kind !== 'url') throw new Error('url');
  await assert.rejects(fetchRemote(src, join(tmp, 'cache3')), reason('auth'), 'no token');
  await assert.rejects(fetchRemote(src, join(tmp, 'cache3'), { token: 'wrong' }), reason('auth'), 'a wrong token');
  const r = await fetchRemote(src, join(tmp, 'cache3'), { token: TOKEN });
  assert.equal((await openRepo(r.dir).branch('next'))?.commit, git('-C', bare, 'rev-parse', 'next'));
  const plain = parseModelSource(`${base}/private/osf.git`);
  if (plain.kind !== 'url') throw new Error('url');
  const from = asked.length;
  await assert.rejects(fetchRemote(plain, join(tmp, 'cache7'), { token: TOKEN }), reason('auth'), 'the right token, over http');
  assert.ok(asked.slice(from).some((a) => !a.secure), 'the http server was asked');
  assert.deepEqual(asked.slice(from).flatMap((a) => (a.auth === undefined ? [] : [a.auth])), [], 'and never saw an Authorization header');
  const missing = parseModelSource(`${base}/public/nothing-here.git`);
  if (missing.kind !== 'url') throw new Error('url');
  await assert.rejects(fetchRemote(missing, join(tmp, 'cache3')), reason('not-found'));
  assert.ok(!existsSync(join(tmp, 'cache3', missing.cacheKey)), 'a failed first clone leaves no folder behind');
  assert.ok(!existsSync(join(tmp, 'cache6', src.cacheKey)) && await fetchRemote(src, join(tmp, 'cache6')).catch(() => 'auth') === 'auth' && !existsSync(join(tmp, 'cache6', src.cacheKey)), 'nor does a refused one');
});

// ---- 0.2.14 security round: audit finding 2 (cache folder), 3 (token), 18 (limits) ----

type UrlSource = Extract<ModelSource, { kind: 'url' }>;
const urlOf = (u: string): UrlSource => { const s = parseModelSource(u); if (s.kind !== 'url') throw new Error(`not a URL: ${u}`); return s; };
const TOO_BIG = 'the model repository is too big or too slow';
const tooBig = (e: unknown) => e instanceof ModelFetchError && e.reason === 'other' && e.message === TOO_BIG;
/** every path below dir (a folder with a trailing /), sorted */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { out.push(`${rel}${e.name}/`); walk(join(d, e.name), `${rel}${e.name}/`); } else out.push(rel + e.name);
    }
  };
  walk(dir, '');
  return out.sort();
}
async function until(ok: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(what);
    await new Promise((r) => setTimeout(r, 20));
  }
}

test('F2: a crafted model URL never names a folder outside the cache — the key is a host prefix and a hash, nothing of the path', () => {
  const cache = resolve(tmp, 'f2-keys');
  for (const u of ['https://../...git', 'https://%2e%2e/...git', 'https://x/../../..git', 'https://x/a/...git', 'https://x/...git/...git', 'https://github.com/x/...git',
    'https://github.com/...git/...git', 'https://github.com/x/%2e%2e.git', 'https://[::1]:8080/../..git', 'https://a..b/c']) {
    const { cacheKey } = urlOf(u);
    assert.match(cacheKey, /^[a-z0-9_-]+-[0-9a-f]{32}$/, `${u} → ${cacheKey}`);
    const rel = relative(cache, resolve(cache, cacheKey));
    assert.ok(rel !== '' && !rel.startsWith('..') && !isAbsolute(rel), `${u} → ${cacheKey}`);
  }
  const k = (u: string) => urlOf(u).cacheKey;
  assert.equal(k('https://github.com/acme/model'), k('https://github.com/acme/model.git/'), 'one repo, one folder');
  assert.equal(k('https://GIT.example.com/a/b.git/'), k('https://git.example.com/a/b.git'));
  assert.notEqual(k('https://github.com/acme/model'), k('https://github.com/acme/model2'), 'two repos, two folders');
  assert.notEqual(k('https://h.example/a/b.git'), k('http://h.example/a/b.git'), 'https and http never share a clone');
  assert.notEqual(k('https://h.example/a/b.git'), k('https://h.example:8443/a/b.git'), 'nor do two ports');
});

test('F2: fetchRemote with a crafted URL makes or removes nothing outside the cache — a folder next to the app profile survives', async () => {
  const home = join(tmp, 'f2-home');
  const config = join(home, '.config');
  const cache = join(config, 'UNS-as-Code Explorer', 'models');
  mkdirSync(cache, { recursive: true });
  mkdirSync(join(config, 'other-app'), { recursive: true });
  writeFileSync(join(config, 'other-app', 'keep.txt'), 'keep');
  const was = tree(home);
  for (const u of ['https://../...git', 'https://%2e%2e/...git', 'https://x.invalid/../../..git', 'https://x.invalid/a/...git', 'https://x.invalid/...git/...git']) {
    await assert.rejects(fetchRemote(urlOf(u), cache), (e) => e instanceof ModelFetchError, u);
    assert.ok(existsSync(join(config, 'other-app', 'keep.txt')), `${u}: the folder next to the profile is still there`);
    assert.deepEqual(tree(home), was, `${u}: nothing made or removed`);
  }
});

test('F2: a cache key that is not strictly inside the cache is refused — nothing is cloned, made or removed', async () => {
  const top = join(tmp, 'f2-root');
  const cache = join(top, 'models');
  mkdirSync(cache, { recursive: true });
  const was = tree(top);
  for (const cacheKey of ['../escape', '..', '.', '', 'a/../..', join(top, 'abs')]) {
    await assert.rejects(fetchRemote({ kind: 'url', cloneUrl: `${base}/public/osf.git`, cacheKey }, cache), reason('other'), JSON.stringify(cacheKey));
    assert.deepEqual(tree(top), was, JSON.stringify(cacheKey));
  }
});

test('F2: a failed clone removes only a folder it made itself — one that was there stays, with what it holds', async () => {
  const cache = join(tmp, 'f2-pre');
  const missing = urlOf(`${base}/public/nothing-here.git`);
  const dir = join(cache, missing.cacheKey);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mine.txt'), 'mine');
  await assert.rejects(fetchRemote(missing, cache), reason('not-found'));
  assert.equal(readFileSync(join(dir, 'mine.txt'), 'utf8'), 'mine', 'the folder that was there stays, with its file');
  const other = urlOf(`${base}/public/nothing-either.git`);
  await assert.rejects(fetchRemote(other, cache), reason('not-found'));
  assert.ok(!existsSync(join(cache, other.cacheKey)), 'a folder the call made is gone again');
});

test('F3: the token goes only to its own https origin — a 401 from another host, or anything over http://, never sees it', async () => {
  const T = 'tok-f3-' + Math.random().toString(36).slice(2);
  const heard: (string | undefined)[] = [];
  const deny = (req: IncomingMessage, res: ServerResponse) => { heard.push(req.headers.authorization); res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }); res.end(); };
  const plainBase = `http://127.0.0.1:${portOf(await listen(createServer(deny)))}`;
  const secureBase = `https://127.0.0.1:${portOf(await listen(https.createServer({ key, cert }, deny)))}`;
  const basic = 'Basic ' + Buffer.from(`x-access-token:${T}`).toString('base64');
  const sent = async (at: string, opts: { token: string; tokenOrigin?: string }): Promise<string[]> => {
    heard.length = 0;
    await assert.rejects(fetchRemote(urlOf(`${at}/acme/model.git`), join(tmp, 'f3'), opts), reason('auth'), `${at} ${opts.tokenOrigin ?? '(unbound)'}`);
    assert.ok(heard.length > 0, 'the stand-in was asked');
    return heard.flatMap((h) => (h === undefined ? [] : [h]));
  };
  // a token bound to https://github.com: another host never gets it, over https or http
  assert.deepEqual(await sent(secureBase, { token: T, tokenOrigin: 'https://github.com' }), [], 'https, another host');
  assert.deepEqual(await sent(plainBase, { token: T, tokenOrigin: 'https://github.com' }), [], 'http, another host');
  // over http:// never: unbound (the clone URL's origin is http) or bound to exactly that http origin
  assert.deepEqual(await sent(plainBase, { token: T }), [], 'http, unbound');
  assert.deepEqual(await sent(plainBase, { token: T, tokenOrigin: plainBase }), [], 'http, bound to it');
  // another port of the same host is another origin
  assert.deepEqual(await sent(secureBase, { token: T, tokenOrigin: 'https://127.0.0.1:1' }), [], 'another port');
  // the control: its own https origin (the clone URL's, or given; a path in it does not count) gets it once, then git gives up
  assert.deepEqual(await sent(secureBase, { token: T }), [basic], 'https, unbound: the clone URL gives the origin');
  assert.deepEqual(await sent(secureBase, { token: T, tokenOrigin: secureBase }), [basic], 'https, bound to it');
  assert.deepEqual(await sent(secureBase, { token: T, tokenOrigin: `${secureBase}/acme/` }), [basic], 'https, bound by a URL on it');
});

test('F18: a repo that sends more than the limit is cut there — "too big or too slow", the connection closed, no folder left', { timeout: 60_000 }, async () => {
  const MB = 1024 * 1024;
  let sent = 0, done = false, closed = false;
  const flood = await listen(createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/x-git-upload-pack-advertisement' });
    // flush packets, valid pkt-lines that isomorphic-git skips one after the other ("skip past any flushes") — without a limit it reads on
    const chunk = Buffer.from('0000'.repeat(16 * 1024));
    const tick = setInterval(() => {
      if (sent >= 32 * MB) { clearInterval(tick); done = true; res.end(); return; }
      res.write(chunk); sent += chunk.length;
    }, 15);
    res.on('close', () => { clearInterval(tick); closed = true; });
  }));
  const src = urlOf(`http://127.0.0.1:${portOf(flood)}/big.git`);
  const cache = join(tmp, 'f18-big');
  await assert.rejects(fetchRemote(src, cache, { maxBytes: MB }), tooBig);
  await until(() => closed, 5000, 'the connection is closed');
  assert.ok(!done && sent < 8 * MB, `closed long before the stand-in was done (${sent} bytes sent)`);
  assert.ok(!existsSync(join(cache, src.cacheKey)), 'no folder left');
});

test('F18: a repo that stalls is cut at the deadline — dripping, silent before its headers, or stuck in its body', { timeout: 60_000 }, async () => {
  const closed = new Set<string>();
  const stall = await listen(createServer((req, res) => {
    const name = new URL(req.url ?? '/', 'http://x').pathname.split('/')[1]!;
    req.socket.on('close', () => closed.add(name));
    if (name === 'silent.git') return;   // no answer at all
    res.writeHead(200, { 'Content-Type': 'application/x-git-upload-pack-advertisement' });
    res.write('001e# service=git-upload-pack\n');
    // drip.git: a flush packet every 200 ms, for ever — no idle timeout ever fires; stuck.git: nothing more
    if (name === 'drip.git') { const tick = setInterval(() => res.write('0000'), 200); res.on('close', () => clearInterval(tick)); }
  }));
  for (const name of ['drip.git', 'silent.git', 'stuck.git']) {
    const src = urlOf(`http://127.0.0.1:${portOf(stall)}/${name}`);
    const t0 = Date.now();
    await assert.rejects(fetchRemote(src, join(tmp, 'f18-stall'), { timeoutMs: 800 }), tooBig, name);
    const took = Date.now() - t0;
    assert.ok(took >= 750 && took < 5000, `${name}: cut at the deadline (${took} ms)`);
    await until(() => closed.has(name), 3000, `${name}: the connection is closed, not left open`);
    assert.ok(!existsSync(join(tmp, 'f18-stall', src.cacheKey)), `${name}: no folder left`);
  }
});

test('F18: a fetch cut at the limit leaves the earlier clone as it was — read, offline, at its old tags and branches', async () => {
  const cache = join(tmp, 'f18-clone');
  const src = urlOf(`${base}/public/osf.git`);
  const first = await fetchRemote(src, cache);
  const tagsWere = (await openRepo(first.dir).tags()).map((t) => t.name);
  const nextWas = (await openRepo(first.dir).branch('next'))?.commit;
  // the server moves on with something big: 1.5 MB that does not compress, in a commit on next with a new tag
  const blob = execFileSync('git', ['-C', bare, 'hash-object', '-w', '--stdin'], { input: randomBytes(1_500_000), encoding: 'utf8' }).trim();
  const treeOid = execFileSync('git', ['-C', bare, 'mktree'], { input: `100644 blob ${blob}\tbig.bin\n`, encoding: 'utf8' }).trim();
  const who = { GIT_AUTHOR_NAME: 'oracle', GIT_AUTHOR_EMAIL: 'oracle@example.invalid', GIT_COMMITTER_NAME: 'oracle', GIT_COMMITTER_EMAIL: 'oracle@example.invalid' };
  const big = execFileSync('git', ['-C', bare, 'commit-tree', treeOid, '-p', 'next', '-m', 'big'], { encoding: 'utf8', env: { ...process.env, ...who } }).trim();
  git('-C', bare, 'update-ref', 'refs/heads/next', big);
  git('-C', bare, 'tag', 'unsac/98.0.0', big);
  try {
    // the limit lets the refs through, not the pack
    const refs = (await (await fetch(`${base}/public/osf.git/info/refs?service=git-upload-pack`)).arrayBuffer()).byteLength;
    const r = await fetchRemote(src, cache, { maxBytes: refs + 256 * 1024 });
    assert.equal(r.dir, first.dir);
    assert.ok(r.offline !== undefined && tooBig(r.offline), 'offline: too big or too slow');
    const repo = openRepo(r.dir);
    assert.deepEqual((await repo.tags()).map((t) => t.name), tagsWere, 'the tags as they were (the new one never arrived)');
    assert.equal((await repo.branch('next'))?.commit, nextWas, 'next as it was');
    assert.ok((await loadModel(repo, (await repo.tags())[0]!)).sites.length > 0, 'the model reads at its newest tag');
    // within the limits the same fetch goes through
    assert.deepEqual(await fetchRemote(src, cache), { dir: first.dir });
    assert.equal((await openRepo(first.dir).branch('next'))?.commit, big);
    assert.equal((await openRepo(first.dir).tags())[0]?.name, 'unsac/98.0.0');
  } finally {
    git('-C', bare, 'update-ref', 'refs/heads/next', 'unsac/10.2.0^{commit}');
    git('-C', bare, 'tag', '-d', 'unsac/98.0.0');
  }
});

test('the server gone: without a clone "unreachable"; with an earlier clone that clone, marked offline', async () => {
  const cache = join(tmp, 'cache4');
  const src = parseModelSource(`${base}/public/osf.git`);
  if (src.kind !== 'url') throw new Error('url');
  const first = await fetchRemote(src, cache);
  const closed = new Promise<void>((r) => server.close(() => r()));
  server.closeAllConnections();
  await closed;
  const again = await fetchRemote(src, cache);
  assert.equal(again.dir, first.dir);
  assert.ok(again.offline instanceof ModelFetchError && again.offline.reason === 'unreachable', 'offline, unreachable');
  assert.equal((await openRepo(again.dir).branch('next'))?.commit, git('-C', bare, 'rev-parse', 'next'), 'the earlier clone is read');
  const fresh = parseModelSource(`${base}/public/osf.git`);
  if (fresh.kind !== 'url') throw new Error('url');
  await assert.rejects(fetchRemote(fresh, join(tmp, 'cache5')), reason('unreachable'));
  await assert.rejects(fetchRemote(parseModelSource('https://no-such-host.invalid/a/b.git') as Extract<ReturnType<typeof parseModelSource>, { kind: 'url' }>, join(tmp, 'cache5')), reason('unreachable'), 'unknown host');
});
