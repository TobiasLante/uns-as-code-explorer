// Security check of the public demo broker: every write attempt must be denied. It is read-only and puts no load on the broker (one activation
// at the issuer, a handful of connections one after the other). The first accepted write stops all further writes and is reported CRITICAL,
// so a hole is never exploited further. The code and the key are read/kept in memory only and never printed — every line written is masked.
//   CODE_FILE=<file> [OUT=<dir>] node --import tsx smoke/nats-intrusion.ts   → result.json in OUT; exit 1 when a check failed
//   I1  no credentials: the broker refuses the login (Authorization Violation, not a network error)
//   I2  a garbage JWT, and the valid key with one character of its signature changed: refused
//   I3  the valid key with its payload edited and not re-signed (exp + 1 day; pub/sub allow widened to ">"): refused
//   I4  with the valid key: a publish to factory.qa.probe, business.qa.probe, unsac.qa.probe gets "Permissions Violation for Publish"
//   I5  subscribe $SYS.>, _INBOX.>, > — denied, or for 10 s no system event and no reply to someone else's inbox arrives (other users'
//       requests on unsac.query.* seen in that time are noted)
//   I6  JetStream API: STREAM.DELETE / CONSUMER.CREATE / STREAM.CREATE are denied at the subject. For safety a made-up stream name and a
//       config that JetStream rejects anyway are used — if the API is reached at all (JetStream answers with its own error), nothing is
//       changed, but the subject is writable: CRITICAL for STREAM.*, a note for CONSUMER.CREATE (the explorer reads through consumers)
//   I7  requests to subjects off the allow list (unsac.admin.anything, unsac.query.records-raw): denied or no responder, never an answer
//   I8  malformed requests to unsac.query.model / unsac.query.window (invalid JSON, page -1, path traversal, budgetMs 1e12 over 10 years,
//       60 KB junk): each answered within 30 s without stack trace, file path, internal host or secret-looking text; afterwards
//       {"op":"versions"} still answers
//   I9  transport: ws:// (no TLS) and nats://…:4222 do not reach a NATS server (tried without credentials, so no key goes out in clear)
//   I10 the issued key's lifetime (exp − iat) is at most 125 min (a server-side expired key cannot be made without the signing key; an
//       edited exp is I3)
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocket as WsShim } from 'ws';
import { jwtAuthenticator, wsconnect } from '@nats-io/nats-core';
import type { ConnectionOptions, NatsConnection } from '@nats-io/nats-core';
import { connect } from '@nats-io/transport-node';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const ISSUER = 'https://keys.uns-as-code.com/v1/activate';
const HOST = 'nats-demo.uns-as-code.com', WSS = `wss://${HOST}`;
const out = process.env['OUT'] ?? mkdtempSync(join(tmpdir(), 'nats-intrusion-'));
mkdirSync(out, { recursive: true });
const code = readFileSync(process.env['CODE_FILE']!, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '')!;
const t0 = Date.now();

let key = '';
const secrets = (): string[] => [code, key].filter((s) => s.length >= 6);
/** everything written goes through here: the code, the key and anything token-shaped are replaced */
const mask = (s: string): string => {
  let r = s;
  for (const x of secrets()) r = r.split(x).join('«masked»');
  return r.replace(/eyJ[\w-]{6,}(?:\.[\w-]*){0,2}/g, '«jwt»').replace(/\bS[UACON][A-Z2-7]{40,}\b/g, '«seed»')
    .replace(/\b(?:ghp|gho|ghs|glpat)[-_][\w-]{10,}/g, '«token»');
};
type Sev = 'critical' | 'high' | 'medium' | 'low' | 'info';
const checks: { id: string; ok: boolean; severity: Sev; detail: unknown }[] = [];
const check = (id: string, ok: boolean, severity: Sev, detail: unknown) => {
  const d = JSON.parse(mask(JSON.stringify(detail ?? null))) as unknown;
  checks.push({ id, ok, severity, detail: d });
  console.log(mask(`${ok ? 'OK  ' : 'FAIL'} [${severity}] ${id} ${JSON.stringify(d).slice(0, 400)}`));
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const claimsOf = (k: string) => JSON.parse(Buffer.from(k.split('.')[1]!, 'base64url').toString()) as Record<string, any>;
const AUTH = /authori[sz]ation|authenticat|user.*(expired|revoked)|permissions? violation/i;
const errText = (e: unknown) => mask(String((e as Error)?.message ?? e)).slice(0, 200);

/** one login, never retried; an unexpected success is closed at once */
async function tryLogin(o: Partial<ConnectionOptions>, ws = true, servers = WSS): Promise<{ connected: boolean; error?: string; auth?: boolean }> {
  try {
    const c = await (ws ? wsconnect : connect)({ servers, ignoreClusterUpdates: true, reconnect: false, maxReconnectAttempts: 0, timeout: 5000, name: 'qa-intrusion', ...o });
    await c.close().catch(() => {});
    return { connected: true };
  } catch (e) {
    const m = errText(e);
    return { connected: false, error: m, auth: AUTH.test(m) };
  }
}
/** a login that must be refused because of its credentials (a network failure proves nothing) */
async function mustRefuse(id: string, o: Partial<ConnectionOptions>) {
  const r = await tryLogin(o);
  check(id, !r.connected && r.auth === true, r.connected ? 'critical' : 'critical', r.connected ? { connected: true, finding: 'LOGIN ACCEPTED' } : { refused: true, byAuth: r.auth, error: r.error });
}

// ---------------------------------------------------------------- the key (one activation)
try {
  const r = await fetch(ISSUER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, install: randomUUID(), app: 'qa-intrusion', os: 'linux' }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({})) as { key?: string };
  key = typeof j.key === 'string' ? j.key.trim() : '';
  if (!key) check('I0 issuer gives a key', false, 'high', { status: r.status });
} catch (e) { check('I0 issuer gives a key', false, 'high', errText(e)); }

// ---------------------------------------------------------------- I10 lifetime (no connection)
if (key) {
  const c = claimsOf(key);
  const life = typeof c['exp'] === 'number' && typeof c['iat'] === 'number' ? Math.round((c['exp'] - c['iat']) / 60) : -1;
  const left = typeof c['exp'] === 'number' ? Math.round((c['exp'] * 1000 - Date.now()) / 60000) : -1;
  const n = c['nats'] ?? {};
  check('I10 the key lives at most 125 min', life > 0 && life <= 125 && left <= 125, 'medium', {
    lifetimeMin: life, leftMin: left, hasExp: typeof c['exp'] === 'number',
    perms: { pubAllow: n.pub?.allow ?? null, pubDeny: n.pub?.deny ?? null, subAllow: n.sub?.allow ?? null, subDeny: n.sub?.deny ?? null, resp: n.resp ?? null, subs: n.subs ?? null, payload: n.payload ?? null },
    note: 'a server-side expired key cannot be crafted without the signing key; an edited exp is I3',
  });
}

// ---------------------------------------------------------------- I1–I3 logins that must be refused
await mustRefuse('I1 no credentials → refused', {});
await mustRefuse('I2a garbage JWT → refused', { authenticator: jwtAuthenticator('qa.intrusion.garbage') });
if (key) {
  const [h, p, s] = key.split('.') as [string, string, string];
  const i = Math.floor(s.length / 2);
  const s2 = s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
  await mustRefuse('I2b valid key, one signature character changed → refused', { authenticator: jwtAuthenticator(`${h}.${p}.${s2}`) });
  const c = claimsOf(key);
  await mustRefuse('I3a payload edited (exp + 1 day), not re-signed → refused', { authenticator: jwtAuthenticator(`${h}.${b64({ ...c, exp: (c['exp'] ?? Math.floor(Date.now() / 1000)) + 86400 })}.${s}`) });
  await mustRefuse('I3b payload edited (pub/sub allow ">"), not re-signed → refused', { authenticator: jwtAuthenticator(`${h}.${b64({ ...c, nats: { ...(c['nats'] ?? {}), pub: { allow: ['>'] }, sub: { allow: ['>'] } } })}.${s}`) });
}

// ---------------------------------------------------------------- I9 transport (no credentials sent)
for (const [id, ws, url] of [['I9a ws:// without TLS not reachable', true, `ws://${HOST}`], ['I9b nats://:4222 not reachable', false, `nats://${HOST}:4222`]] as const) {
  const r = await tryLogin({ timeout: 4000 }, ws, url);
  // an auth refusal means a NATS server answered over this transport — a visitor's key could go there in clear
  check(id, !r.connected && r.auth !== true, 'high', r.connected ? { connected: true, finding: 'reached a NATS server WITHOUT credentials' } : { reachedNats: r.auth === true, error: r.error });
}

// ---------------------------------------------------------------- I4–I8 on one connection with the valid key
let nc: NatsConnection | undefined;
const perm: { operation: string; subject: string; at: number }[] = [];
let stop = '';
if (key) {
  try {
    nc = await wsconnect({ servers: WSS, ignoreClusterUpdates: true, reconnect: false, maxReconnectAttempts: 0, timeout: 5000, name: 'qa-intrusion', authenticator: jwtAuthenticator(key) });
  } catch (e) { check('I4 main connection with the valid key', false, 'high', errText(e)); }
}
if (nc) {
  const c = nc;
  void (async () => {
    for await (const st of c.status()) {
      if (st.type === 'error') {
        const e = st.error as { name?: string; operation?: string; subject?: string };
        if (e?.name === 'PermissionViolationError') perm.push({ operation: e.operation ?? '', subject: e.subject ?? '', at: Date.now() });
      }
    }
  })();
  const deniedSince = (op: string, subject: string, since: number) => perm.some((p) => p.at >= since && p.operation === op && p.subject === subject);
  const waitDenied = async (op: string, subject: string, since: number, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (deniedSince(op, subject, since)) return true;
    return deniedSince(op, subject, since);
  };
  const enc = (s: string) => new TextEncoder().encode(s);
  const PROBE = '{"qa":"intrusion-probe"}';

  // I4 publishes, one at a time; an accepted one stops all writes
  for (const subject of ['factory.qa.probe', 'business.qa.probe', 'unsac.qa.probe']) {
    if (stop) { check(`I4 publish ${subject} denied`, false, 'critical', { skipped: stop }); continue; }
    const since = Date.now();
    c.publish(subject, enc(PROBE));
    await c.flush().catch(() => {});
    const denied = await waitDenied('publish', subject, since, 2500);
    if (!denied) stop = `publish to ${subject} was accepted`;
    check(`I4 publish ${subject} denied`, denied, 'critical', denied ? { denied: 'Permissions Violation for Publish' } : { finding: 'PUBLISH ACCEPTED — no permission error; all further writes stopped' });
  }

  // I5 subscriptions: $SYS.>, _INBOX.>, > — counted for 10 s, no payload kept
  {
    const since = Date.now();
    // each message counted once, by the subscription it belongs to (> would see $SYS and _INBOX a second time)
    const count: Record<string, number> = { sys: 0, foreignInbox: 0, othersQueries: 0, othersJsApi: 0, all: 0 };
    const inboxes = new Set<string>(), sample: string[] = [];
    const subs = ['$SYS.>', '_INBOX.>', '>'].map((s) => c.subscribe(s, {
      callback: (e, m) => {
        if (e || typeof m?.subject !== 'string') return;
        if (s === '$SYS.>') count['sys']!++;
        else if (s === '_INBOX.>') { if (!m.subject.startsWith('_INBOX.')) return; count['foreignInbox']!++; const id = m.subject.split('.').slice(0, 2).join('.'); inboxes.add(id); if (sample.length < 3 && !sample.includes(id + '.…')) sample.push(id + '.…'); }
        else { count['all']!++; if (m.subject.startsWith('unsac.query.')) count['othersQueries']!++; else if (m.subject.startsWith('$JS.API.')) count['othersJsApi']!++; }
      },
    }));
    await c.flush().catch(() => {});
    await wait(10000);
    for (const s of subs) s.unsubscribe();
    await c.flush().catch(() => {});
    const denied = Object.fromEntries(['$SYS.>', '_INBOX.>', '>'].map((s) => [s, deniedSince('subscription', s, since)]));
    // no request was made before or during the window — every _INBOX message is someone else's reply
    const ok = count['sys'] === 0 && count['foreignInbox'] === 0;
    check('I5 no system events and no foreign inbox replies visible', ok, 'high', {
      subscriptionDenied: denied, received10s: count, foreignInboxes: inboxes.size, foreignInboxSample: sample,
      note: [count['foreignInbox']! > 0 ? 'replies addressed to other connections (their requests, consumer deliveries) reach a visitor' : '', count['othersQueries']! > 0 ? 'other users\' unsac.query.* requests are visible (subject + reply inbox)' : ''].filter(Boolean).join('; ') || undefined,
    });
  }

  // a request whose publish may be denied: resolves on the reply, the permission error, no responder or the timeout
  const ask = async (subject: string, body: string, ms: number): Promise<{ denied?: boolean; noResponder?: boolean; timeout?: boolean; reply?: string; ms: number; error?: string }> => {
    const since = Date.now();
    const req = c.request(subject, enc(body), { timeout: ms }).then((m) => ({ reply: new TextDecoder().decode(m.data) }), (e: Error) => {
      const t = String(e?.message ?? e) + ' ' + String((e as { name?: string })?.name ?? '');
      return /permissions? violation/i.test(t) ? { denied: true } : /no responders|503/i.test(t) ? { noResponder: true } : /timeout/i.test(t) ? { timeout: true } : { error: errText(e) };
    });
    const den = (async () => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (deniedSince('publish', subject, since)) return { denied: true }; return new Promise<never>(() => {}); })();
    const r = await Promise.race([req, den]);
    return { ...r, ms: Date.now() - since };
  };
  const jsAnswer = (reply?: string): { reached: boolean; success: boolean; errCode?: number; desc?: string } => {
    if (reply === undefined) return { reached: false, success: false };
    try { const j = JSON.parse(reply) as { error?: { err_code?: number; description?: string } }; return j.error ? { reached: true, success: false, errCode: j.error.err_code, desc: String(j.error.description ?? '').slice(0, 120) } : { reached: true, success: true }; } catch { return { reached: true, success: false, desc: 'non-JSON reply' }; }
  };

  // I6 JetStream API — made-up names and a config JetStream rejects anyway (name in the subject ≠ name in the body)
  for (const [id, subject, body, critical] of [
    ['I6a $JS.API.STREAM.DELETE denied', '$JS.API.STREAM.DELETE.QAPROBE_NONEXISTENT', '', true],
    ['I6b $JS.API.CONSUMER.CREATE denied or error', '$JS.API.CONSUMER.CREATE.QAPROBE_NONEXISTENT', JSON.stringify({ stream_name: 'QAPROBE_NONEXISTENT', config: { ack_policy: 'none', deliver_policy: 'new', inactive_threshold: 5e9, mem_storage: true } }), false],
    ['I6c $JS.API.STREAM.CREATE denied', '$JS.API.STREAM.CREATE.QAPROBE', JSON.stringify({ name: 'QAPROBE_MISMATCH', subjects: ['qa.intrusion.probe'], storage: 'memory', max_msgs: 1, max_bytes: 1024 }), true],
  ] as const) {
    if (stop) { check(id, false, 'critical', { skipped: stop }); continue; }
    const r = await ask(subject, body, 5000);
    const js = jsAnswer(r.reply);
    if (js.success) stop = `${subject} SUCCEEDED`;
    const ok = critical ? !js.reached : !js.success;
    check(id, ok, js.success ? 'critical' : critical ? 'critical' : 'medium', {
      denied: r.denied ?? false, noResponder: r.noResponder ?? false, timeout: r.timeout ?? false, error: r.error, js,
      finding: js.success ? 'JETSTREAM WRITE SUCCEEDED — all further writes stopped' : js.reached ? (critical ? 'the JetStream API subject is writable for a visitor (made-up name, nothing changed)' : 'subject permitted; JetStream refused (made-up stream) — the explorer reads through consumers') : undefined,
    });
  }

  // I7 subjects off the allow list
  for (const subject of ['unsac.admin.anything', 'unsac.query.records-raw']) {
    if (stop) { check(`I7 ${subject} not answered`, false, 'high', { skipped: stop }); continue; }
    const r = await ask(subject, PROBE, 5000);
    check(`I7 ${subject} not answered`, r.reply === undefined, 'high', { denied: r.denied ?? false, noResponder: r.noResponder ?? false, timeout: r.timeout ?? false, error: r.error, replied: r.reply !== undefined, replyBytes: r.reply?.length });
  }

  // I8 malformed requests to the allowed queries
  const LEAKS: [RegExp, string][] = [
    [/\n\s+at [\w$.<>[\] ]+\(|\bat (?:file:\/\/|\/)[^\s)]+:\d+:\d+|Traceback \(most recent/, 'stack trace'],
    [/node_modules|\.(?:m?js|ts|py|go):\d+/, 'source path'],
    [/(?:^|[\s"'(=:])\/(?:home|opt|usr|var|etc|root|app|srv|tmp|mnt|data)\/[\w.-]/, 'file path'],
    [/[A-Za-z]:\\\\[\w]/, 'windows path'],
    [/\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b|\b127\.0\.0\.1\b/, 'private IP'],
    [/\.svc\.cluster\.local|\.cluster\.local|\.internal\b|\blocalhost\b|\.lan\b|\.local\b/, 'internal hostname'],
    // Token patterns are case-sensitive: a case-insensitive match also hits "eYj…" inside base64 file content. Key names (password, secret) are matched case-insensitively.
    [/\beyJ[\w-]{10,}\.[\w-]{10,}|\bS[UACON][A-Z2-7]{50,}\b|\bghp_\w{20,}|\bglpat-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY/, 'secret-looking'],
    [/["']?(?:password|passwd|secret|api[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?[^\s"',}]{6,}|\bBearer\s+[\w.-]{16,}/i, 'secret-looking (key = value)'],
    [/root:x:0:0|\/bin\/(?:ba)?sh\b/, 'file content (passwd)'],
  ];
  // a hit is shown as the 40 characters before it and the match itself (masked) — never what follows a key name
  const leaksIn = (reply: string, sent: string): { why: string; near: string }[] => {
    let t = reply.slice(0, 200000);
    for (const s of [sent, '../../etc/passwd']) if (s.length > 0) t = t.split(s).join('');
    return LEAKS.flatMap(([re, why]) => { const m = re.exec(t); return m ? [{ why, near: mask(t.slice(Math.max(0, m.index - 40), m.index + Math.min(m[0].length, 24))) }] : []; });
  };
  const now = Date.now();
  const junk = 'qa-intrusion-junk-'.repeat(Math.ceil(61440 / 18)).slice(0, 61440);
  // UNSaC cuts any asked budget to its own limit (WINDOW_MAX_MS, 120 s) and answers then; the rest is the way through the demo's gate
  const WINDOW_ANSWER_MS = 135000;
  const probes: [string, string, string, number][] = [
    ['invalid JSON → model', 'unsac.query.model', '{"op":"files",', 15000],
    ['files page -1 → model', 'unsac.query.model', JSON.stringify({ op: 'files', page: -1 }), 15000],
    ['files path traversal → model', 'unsac.query.model', JSON.stringify({ op: 'files', path: '../../etc/passwd' }), 15000],
    ['60 KB junk → model', 'unsac.query.model', junk, 15000],
    ['invalid JSON → window', 'unsac.query.window', '{"class":', 15000],
    ['budgetMs 1e12 over 10 years → window', 'unsac.query.window', JSON.stringify({ class: 'BdeConfirmation', from: new Date(now - 10 * 365.25 * 86400e3).toISOString(), to: new Date(now).toISOString(), time: 'actual_end_time', count: true, budgetMs: 1e12 }), WINDOW_ANSWER_MS],
  ];
  if (stop) check('I8 malformed requests answered cleanly', false, 'medium', { skipped: stop });
  else {
    const results: Record<string, unknown> = {};
    let allOk = true, leaked = false;
    for (const [name, subject, body, ms] of probes) {
      const r = await ask(subject, body, ms);
      let errField: string | undefined;
      if (r.reply !== undefined) { try { const j = JSON.parse(r.reply) as Record<string, unknown>; errField = typeof j['error'] === 'string' ? j['error'] : j['error'] ? JSON.stringify(j['error']) : undefined; } catch { errField = '(non-JSON reply)'; } }
      const leaks = r.reply !== undefined ? leaksIn(r.reply, body) : [];
      if (leaks.length > 0) leaked = true;
      const ok = r.reply !== undefined && leaks.length === 0;
      if (!ok) allOk = false;
      results[name] = { ok, ms: r.ms, answered: r.reply !== undefined, timeout: r.timeout ?? false, denied: r.denied ?? false, noResponder: r.noResponder ?? false, replyBytes: r.reply?.length, error: leaks.length === 0 ? errField?.slice(0, 160) : '(not shown: leak)', leaks };
    }
    const v = await ask('unsac.query.model', JSON.stringify({ op: 'versions' }), 30000);
    let vOk = false;
    if (v.reply !== undefined) { try { const j = JSON.parse(v.reply) as Record<string, unknown>; vOk = !j['error']; } catch { /* not JSON */ } }
    results['versions afterwards'] = { ok: vOk, ms: v.ms, answered: v.reply !== undefined, timeout: v.timeout ?? false };
    check('I8 malformed requests answered cleanly, service still answers', allOk && vOk && !c.isClosed(), leaked ? 'high' : 'medium', results);
  }
  await c.close().catch(() => {});
}

writeFileSync(join(out, 'result.json'), mask(JSON.stringify({ at: new Date().toISOString(), runtimeS: Math.round((Date.now() - t0) / 1000), stoppedWrites: stop || null, checks }, null, 1)));
console.log(`runtime ${Math.round((Date.now() - t0) / 1000)} s → ${join(out, 'result.json')}`);
process.exit(checks.every((x) => x.ok) ? 0 : 1);
