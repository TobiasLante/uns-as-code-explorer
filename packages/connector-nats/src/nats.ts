import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { checkServerIdentity } from 'node:tls';
// 0.2.20-rc5 (owner 18.11.2026 via opt-81: "nats v3 ja"): nats.js v3 — 2.x reported a CONNECT the server refused at its cap only as a
// TIMEOUT after 5 s; v3 gives the server's text at once. TCP over @nats-io/transport-node, ws:// and wss:// over the WebSocket of
// @nats-io/nats-core (Electron's main process and the tablet's WebView both have one)
import { connect } from '@nats-io/transport-node';
import { credsAuthenticator, jwtAuthenticator, nanos, PermissionViolationError, wsconnect } from '@nats-io/nats-core';
import type { ConnectionOptions, NatsConnection, Subscription } from '@nats-io/nats-core';
import { AckPolicy, DeliverPolicy, jetstream, JetStreamApiError, jetstreamManager } from '@nats-io/jetstream';
import type { JetStreamManager, JsMsg, MsgRequest, StoredMsg } from '@nats-io/jetstream';
import type { Message } from '@uns-explorer/core';
import { ConnectError, isSafeSubject } from '@uns-explorer/connector-api';
import type { ConnectFailure, ConnectOptions, Connector, ConnectorInfo, HistoryEntry, StreamInfo } from '@uns-explorer/connector-api';

const UNREACHABLE = new Set(['CONNECTION_REFUSED', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ETIMEDOUT', 'TIMEOUT']);
/** 0.2.21 F18: the root of the pointer index of the UNS convention (index.<target class>.<key>.<record class>.<source>.<key>) — pointers, no topics */
export const INDEX_ROOT = 'index';
// A message's data is a view into the client's receive buffer — kept as it is, each one kept the
// whole buffer alive (~600 MB outside the heap with ~200 k records). What is kept gets its own copy of exactly its bytes.
// (a Node Buffer's slice() is a view too: a new Uint8Array of the bytes is the copy)
const own = (d: Uint8Array): Uint8Array => new Uint8Array(d);
const skipped = (subject: string) => subject.startsWith('_INBOX.') || subject.startsWith('_R_.') || subject.startsWith('$') || subject.startsWith(`${INDEX_ROOT}.`);
const AUTH = new Set(['AUTHORIZATION_VIOLATION', 'AUTHENTICATION_EXPIRED', 'AUTHENTICATION_TIMEOUT']);
// nats.js v3 names a failure by its class, the system's code sits on the cause
const AUTH_ERRORS = new Set(['AuthorizationError', 'UserAuthenticationExpiredError']);
/** the stored time in ms of a JetStream message (v3: nanoseconds as a bigint) */
const msOf = (nanosAt: bigint | number): number => Number(BigInt(nanosAt) / 1_000_000n);

// 0.2.20-rc5 (owner 18.11.2026 via opt-81: "eine vernünftige grenze … und sagen, dass der broker zu ist"): the server's refusal at its
// connection cap — an account cap ("maximum account active connections exceeded") or a server cap ("maximum connections exceeded")
const FULL = /maximum (?:account active )?connections exceeded/i;
/** the pause before the next try when the broker is full — no try every 2 s at a full broker */
export const FULL_BACKOFF_MS = 60_000;
const RECONNECT_MS = 2000;
/** the server's last -ERR on a connection, read when the next try is planned (the status event comes later, the pause is decided now) */
const lastErrorOf = (nc: NatsConnection | undefined): Error | undefined => (nc as unknown as { protocol?: { lastError?: Error } } | undefined)?.protocol?.lastError;
const fullMessage = (url: string) => `The broker ${url} is full right now — please try again later.`;

export function connectErrorReason(e: unknown): ConnectFailure {
  if (!(e instanceof Error)) return 'other';
  // the error and its causes (v3 wraps the system's error), the outer one first
  const chain: Error[] = [];
  for (let x: unknown = e; x instanceof Error && chain.length < 8; x = (x as { cause?: unknown }).cause) chain.push(x);
  if (chain.some((x) => FULL.test(x.message))) return 'full';
  for (const x of chain) {
    const code = (x as { code?: unknown }).code;
    if (typeof code === 'string') {
      if (UNREACHABLE.has(code)) return 'unreachable';
      if (AUTH.has(code)) return 'auth';
      if (code === 'SERVER_OPT_NA') return x.message === 'tls' ? 'tls' : 'other';
      if (/CERT|UNABLE_TO_VERIFY|ERR_TLS|ERR_SSL/.test(code)) return 'tls';
    }
    if (AUTH_ERRORS.has(x.name) || AUTH_ERRORS.has(x.constructor.name)) return 'auth';
    if (x.name === 'TimeoutError' || x.constructor.name === 'TimeoutError') return 'unreachable';
    // v3: TLS asked of a server without TLS ("server does not support 'tls'", "'tls' is not available on this server"; 2.x: SERVER_OPT_NA)
    if (/does not support 'tls'|^'tls' is not available/i.test(x.message)) return 'tls';
  }
  return 'other';
}

// UX-G2: two subject filters can match a common subject (a stream's subjects against the filter asked for)
function filtersOverlap(a: string, b: string): boolean {
  const x = a.split('.'), y = b.split('.');
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i], q = y[i];
    if (p === '>' || q === '>') return true;
    if (p === undefined || q === undefined) return false;
    if (p !== q && p !== '*' && q !== '*') return false;
  }
  return true;
}

function natsFilterMatches(filter: string, subject: string): boolean {
  const f = filter.split('.');
  const s = subject.split('.');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '>') return s.length > i;
    if (i >= s.length || (f[i] !== '*' && f[i] !== s[i])) return false;
  }
  return f.length === s.length;
}

// at most this many messages per stream are read on subscribe (BUSINESS on a hub holds one subject per record: 500 000)
export const NATS_HISTORY_LIMIT = 20000;
// 0.2.6 UX-BF2: how many messages of a bigger stream are looked at to learn its kinds (2 000 over wss to the demo: ~3 s, a few hundred KB)
const SAMPLE = 2000;
// UX-F2 (0.2.14): readLast reads one record per filter — a record has a subject per event type; a filter matching more is cut here
export const READ_LAST_MAX = 25;
// SEC-10 (audit 0.2.14 #10): a hostile or very busy broker kept the scan going and the memory filling — the scan ends after this long
// (state done, what it did not finish noted in partial), and while it runs at most this many live subjects are held (their last message)
export const SCAN_MS = 5 * 60 * 1000;
export const HELD_MAX = 50000;
/** how often the scan asks for each thing it reads (the stream list, a sample, a stream) before it goes on without it. Few tries: the live
 *  values are held until the scan is done */
export const SCAN_TRIES = 3;
/** the pause before the second try of a scan request; doubled before each further one */
export const SCAN_RETRY_MS = 1000;
/** messages of a stream's sample asked for at the same time */
const SAMPLE_PARALLEL = 32;
/** how far a read of a stream came: the last sequence and the number of messages handed on. Kept across tries */
interface ReadProgress { lastSeq: number; read: number }
// a refusal the broker would repeat: a missing permission, or an error reply other than "unavailable for the moment" (503, the status an
// account without JetStream gets too). Everything else (a cut connection, no answer in time) says nothing about the streams
const NO_JETSTREAM_FOR_ACCOUNT = 10039;
const refusedForGood = (e: unknown): boolean => {
  for (let x: unknown = e, i = 0; x instanceof Error && i < 8; x = (x as { cause?: unknown }).cause, i++) if (x instanceof PermissionViolationError || (x instanceof JetStreamApiError && (x.status !== 503 || x.code === NO_JETSTREAM_FOR_ACCOUNT))) return true;
  return false;
};

// 0.2.0 L1 (owner 28.10.2026): the hub cut the Explorer as a slow consumer — a long run of messages handled in microtasks never let the
// socket be read. Every this many messages the connector gives the event loop a turn, so nats.js keeps reading while the renderer is busy.
const BREATHE_EVERY = 64;
// 0.7.2-j J5c: the versions historyOf reads of one subject (BUSINESS keeps up to 100; a kit's unlimited stream is cut here)
const HISTORY_MAX = 1000;
// 0.2.19 F5 (18.11.2026): readNewest stops after this long (counting and reading one filter over all streams)
export const READ_NEWEST_MS = 60 * 1000;
/** 0.2.23-rc1 (own morning run 24.11.2026 on PROD: the report's period read forward from its start stopped at 60 s — 107,875 records, the
 *  night shift cut after 1,037 of its 10,719 confirmations): a time window is read to its end, bounded by its size (the window limit), not
 *  by the newest-read time; this only stops a broker that does not answer */
export const READ_WINDOW_MS = 10 * 60 * 1000;
/** how often a window's read is taken up again after the broker did not answer in time, without having come further */
const WINDOW_TRIES = 4;
const breathe = () => new Promise<void>((r) => setImmediate(r));

// 0.2.1 UX-WS1 (owner 28.10.2026: the public demo broker wss://nats-demo.uns-as-code.com sits behind Cloudflare, only a websocket gets
// through): ws:// and wss:// go over a WebSocket — the TCP client turned them into a TCP dial to 4222
const isWebsocket = (u: string) => /^wss?:\/\//i.test(u.trim());
const open = (o: ConnectionOptions, ws: boolean): Promise<NatsConnection> => (ws ? wsconnect(o) : connect(o));
// the handshake ended by the other side: the system's reset, a write into the closed socket, or a close without a reason
const cutOff = (e: unknown): boolean => {
  for (let x: unknown = e, i = 0; x instanceof Error && i < 8; x = (x as { cause?: unknown }).cause, i++) if (/^(?:ECONNRESET|EPIPE)$/.test(String((x as { code?: unknown }).code)) || x.message === 'connection closed') return true;
  return false;
};
// one address may answer for a name with several (localhost: ::1 and 127.0.0.1); more tries than addresses would wait for nothing
const ASK_AGAIN_DIALS = 4;
/** the user an access key (a bearer JWT) was made for. Its answers come in under this name, so a broker can let each key read its own only */
const userOfKey = (key: string): string | undefined => {
  try {
    const { sub } = JSON.parse(atob((key.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    return typeof sub === 'string' && /^U[A-Z2-7]{55}$/.test(sub) ? sub : undefined;
  } catch { return undefined; }
};
/** opens a connection. A server that refuses a login writes its reason (-ERR) and closes; when the close reaches this side as a reset,
 *  nats.js reports the reset alone and the reason ("maximum account active connections exceeded") is lost. A handshake that was cut off is
 *  therefore dialed once more with nats.js's hook for a failed first dial, which runs on its protocol handler: there the server's text is
 *  still held. The second dial's connection is used when it opens. */
async function dial(o: ConnectionOptions, ws: boolean): Promise<NatsConnection> {
  try { return await open(o, ws); } catch (e) {
    if (!cutOff(e)) throw e;
    let refusal: Error | undefined;
    const waitOnFirstConnect = function (this: { lastError?: Error } | undefined, failed?: { attempts?: number }): boolean {
      refusal = this?.lastError;
      return refusal === undefined && (failed?.attempts ?? ASK_AGAIN_DIALS) < ASK_AGAIN_DIALS;
    };
    // no pause between the addresses of this one more dial; an opened connection reconnects with the caller's pauses
    let opened = false;
    const reconnectDelayHandler = (): number => (opened ? o.reconnectDelayHandler?.() ?? RECONNECT_MS : 0);
    try { const nc = await open({ ...o, reconnectDelayHandler, waitOnFirstConnect } as ConnectionOptions, ws); opened = true; return nc; } catch { throw refusal ?? e; }
  }
}

/** 0.2.21 F14 (owner 19.11.2026: „20.000 von 530.000 ist ja nix“): a time window is bounded by its time — read whole up to this safety cap */
export const NATS_WINDOW_LIMIT = 200000;
/** 0.2.23-rc1: a window read into a sink (`deliver`), not kept — a safety cap only */
export const DELIVER_WINDOW_LIMIT = 5_000_000;
/** the window query of UNSaC central — its subject and how long an answer may take. UNSaC's scan has a budget of 60 s by default, up to
 *  120 s on request; a fixed shorter wait returned long windows with only part of the confirmations. The Explorer therefore waits longer
 *  than the longest budget, as for the work record */
export const WINDOW_SUBJECT = 'unsac.query.window';
export const WINDOW_TIMEOUT_MS = 125000;
/** the other UNSaC queries (signals, setpoints): how long an answer may take. UNSaC scans signals for up to 20 s and then sums them up; on a
 *  busy hub answers took up to 29 s (measured 26.12.2026), so 30 s gave up on answers that were on their way */
export const QUERY_TIMEOUT_MS = 60000;
/** UNSaC 0.7.11 U2 (opt-60 24.11.2026): the work record's walk has a budget of 60 s by default, up to 120 s on request — the Explorer waits
 *  longer than the longest budget, so it never gives up before UNSaC answers */
export const RECORD_TIMEOUT_MS = 125000;
/** 0.2.22 Q2: the signals query of UNSaC (opt-81) — a machine's signals over a window */
export const SIGNALS_SUBJECT = 'unsac.query.signals';
/** 0.2.22 context layer: UNSaC's work record query (ISA-95 Work Record, B2MML 0701) */
export const RECORD_SUBJECT = 'unsac.query.record';
/** 0.2.24: UNSaC's model query — the model over the broker instead of the model git (UNSaC 0.8.1 M1) */
export const MODEL_SUBJECT = 'unsac.query.model';
/** 0.2.22 L: readLast's direct gets at a time */
export const READ_LAST_PARALLEL = 32;

/** the read-only NATS connector: connects with the listener's login, scans the streams, reads history and live values. The only
 *  messages it sends are requests on UNSaC's fixed query subjects (unsac.query.*) — it never publishes data and never writes a stream */
export function createNatsConnector(options: { historyLimit?: number; windowLimit?: number; scanMs?: number; listRetryMs?: number; heldMax?: number; readNewestMs?: number; readWindowMs?: number; deliverLimit?: number; fullBackoffMs?: number } = {}): Connector {
  // the pause after the given try of a scan request, doubled each time
  const pauseAfter = (tries: number) => new Promise<void>((done) => setTimeout(done, (options.listRetryMs ?? SCAN_RETRY_MS) * 2 ** (tries - 1)));
  let nc: NatsConnection | undefined;
  // the largest message the broker takes (its INFO), 256 KiB before the connection says (the demo broker's limit)
  const maxPayload = (): number => nc?.info?.max_payload ?? 262144;
  // 0.2.0 L1: the history (JetStream API + consumers) runs on its own connection — on the live one, `>` would get every reply and every
  // history message a second time (BUSINESS on the hub: one 18 MB subject list), and the broker cuts the live connection as slow
  let options_: ConnectionOptions | undefined;
  const subs: Subscription[] = [];
  let url = '';
  let streams: StreamInfo[] = [];
  let partial: NonNullable<ConnectorInfo['partial']> = [];
  let closed = false;
  let link: NonNullable<ConnectorInfo['link']> | undefined;
  let scan: NonNullable<ConnectorInfo['scan']> | undefined;
  let ws = false;
  let readFilterImpl: ((filter: string) => Promise<{ subjects: number; read: number } | undefined>) | undefined;
  let readLastImpl: ((filters: string[]) => Promise<number | undefined>) | undefined;
  let historyOfImpl: ((subject: string) => Promise<HistoryEntry[] | undefined>) | undefined;
  // the server's last error when the connection was open last — nats.js keeps it after a reconnect, so only a newer one counts
  let okError: Error | undefined;
  const isFull = (): boolean => { const e = lastErrorOf(nc); return e !== undefined && e !== okError && FULL.test(e.message); };
  let readIndexImpl: ((filter: string) => Promise<{ subject: string; seq: number; at: string }[] | undefined>) | undefined;
  let queryWindowImpl: ((req: Record<string, unknown>, subject?: string) => Promise<unknown>) | undefined;
  const indexStreams: { name: string; direct: boolean; pointers: number }[] = [];
  let readNewestImpl: ((filter: string, opts?: { from?: number; deliver?: (m: Message) => void }) => Promise<{ subjects: number; read: number; complete?: boolean } | undefined>) | undefined;

  return {
    kind: 'nats',
    async connect(opts: ConnectOptions): Promise<void> {
      url = opts.url;
      ws = isWebsocket(opts.url);
      // SEC-17 (audit 0.2.14 #17): a CA file means TLS — over ws:// the login went out in clear text and the CA file was not used
      if (opts.caFile !== undefined && opts.url.split(',').some((u) => /^ws:\/\//i.test(u.trim()))) throw new ConnectError('tls', 'a CA file needs wss://');
      // 0.2.0 L1: reconnect for ever, the subscription comes back by itself; info().link says what the connection does
      // 0.2.20-rc5: refused at the cap while reconnecting → the next try after the full-broker pause, else after 2 s
      // audit 0.2.21 finding 4: the servers the broker announces are ignored — the login goes to the URL given only
      const o: ConnectionOptions = { servers: opts.url, ignoreClusterUpdates: true, timeout: 5000, reconnect: true, maxReconnectAttempts: -1, reconnectTimeWait: RECONNECT_MS, name: 'uns-explorer live',
        reconnectDelayHandler: () => (isFull() ? options.fullBackoffMs ?? FULL_BACKOFF_MS : RECONNECT_MS) };
      if (opts.user !== undefined) o.user = opts.user;
      if (opts.password !== undefined) o.pass = opts.password;
      if (!ws && (opts.url.startsWith('tls://') || opts.caFile !== undefined)) {
        const tls: Record<string, unknown> = opts.caFile !== undefined ? { caFile: opts.caFile } : {};
        const host = new URL(opts.url.split(',')[0]!.replace(/^[a-z]+:\/\//, 'tls://')).hostname.replace(/^\[|\]$/g, '');
        if (isIP(host) !== 0) {
          tls['checkServerIdentity'] = (_name: string, cert: Parameters<typeof checkServerIdentity>[1]) => checkServerIdentity(host, cert);
        }
        o.tls = tls;
      }
      // 0.2.3 UX-AK2 (owner 28.10.2026: a pasted key next to an old creds file was ignored silently): both given is said, not guessed
      if (opts.credsFile !== undefined && opts.accessKey !== undefined) {
        throw new ConnectError('other', 'give either the access key or a creds file, not both — empty one of the two fields');
      }
      if (opts.credsFile !== undefined) {
        let creds: string;
        try {
          creds = readFileSync(opts.credsFile, 'utf8');
        } catch (e) {
          throw new ConnectError('other', `cannot read ${opts.credsFile}: ${(e as Error).message}`);
        }
        o.authenticator = credsAuthenticator(new TextEncoder().encode(creds));
      } else if (opts.accessKey !== undefined) {
        // 0.2.2 UX-AK1 (owner 28.10.2026: no file to carry to every machine): the access key is a bearer JWT — one line, no seed to sign with
        o.authenticator = jwtAuthenticator(opts.accessKey.trim());
        const own = userOfKey(opts.accessKey.trim());
        if (own !== undefined) o.inboxPrefix = `_INBOX.${own}`;
      }
      options_ = o;
      try {
        nc = await dial(o, ws);
      } catch (e) {
        const why = connectErrorReason(e);
        if (why === 'full') throw new ConnectError('full', fullMessage(opts.url));
        throw new ConnectError(why, ws ? `websocket ${opts.url}: ${(e as Error).message}` : (e as Error).message);
      }
      link = { state: 'open' };
      okError = lastErrorOf(nc);
      const c = nc;
      void (async () => {
        for await (const st of c.status()) {
          if (closed) break;
          if (isFull() && st.type !== 'reconnect') link = { state: 'reconnecting', reason: fullMessage(url) };
          else if (st.type === 'disconnect') link = { state: 'reconnecting', reason: `the broker ${st.server} closed the connection` };
          else if (st.type === 'reconnect') { okError = lastErrorOf(c); link = { state: 'open' }; }
          else if (st.type === 'error' && link.state !== 'open') link = { ...link, reason: st.error.message };
        }
      })();
      void c.closed().then((err) => { link = { state: 'closed', ...(err instanceof Error ? { reason: err.message } : {}) }; });
    },
    async subscribeAll(onMessage: (m: Message) => void): Promise<void> {
      if (nc === undefined) return;
      const limit = options.historyLimit ?? NATS_HISTORY_LIMIT;
      const heldMax = options.heldMax ?? HELD_MAX;
      const toMessage = (subject: string, data: Uint8Array, receivedAt: number): Message => {
        const msg: Message = { topic: subject, payload: data, receivedAt };
        const match = streams.find((s) => s.subjects.some((f) => natsFilterMatches(f, subject)));
        if (match !== undefined) msg.meta = { stream: match.name };
        return msg;
      };
      // 0.2.7 UX-SC1: a server without JetStream holds no history — nothing to scan, the live values go straight on (asking for its
      // streams waited 5 s for an answer that never came, the live values held all that time)
      const history = nc.info?.jetstream === true;
      // SEC-10 (audit 0.2.14 #10): while the scan runs, the last live message of each subject is held, at most heldMax subjects (the
      // oldest go first, the newest stay) — every message was held, a busy or hostile broker filled the memory. In the order of the
      // last message of each.
      let held: Map<string, { data: Uint8Array; at: number }> | undefined = history ? new Map() : undefined;
      const conn = nc;
      // a broker may keep the whole of its subjects from a visitor (other users' answers pass there): then the streams' subjects are read
      let wholeRefused = false;
      let n = 0;
      const listen = (subject: string): void => {
        const sub = conn.subscribe(subject);
        subs.push(sub);
        void take(sub).catch((e: unknown) => { if (subject === '>' && e instanceof PermissionViolationError) wholeRefused = true; });
      };
      const take = async (sub: Subscription): Promise<void> => {
        for await (const m of sub) {
          if (++n % BREATHE_EVERY === 0) await breathe();
          // a message with a reply subject is a delivery or a request meant for another client
          // (on the demo ~500 a second while others read the history) — a UNS publish carries none; the live view takes publishes only
          if (skipped(m.subject) || (m.reply !== undefined && m.reply !== '')) continue;
          if (held !== undefined) {
            held.delete(m.subject);
            held.set(m.subject, { data: own(m.data), at: Date.now() });
            if (held.size > heldMax) held.delete(held.keys().next().value!);
          } else onMessage(toMessage(m.subject, own(m.data), Date.now()));
        }
      };
      listen('>');
      await nc.flush();
      // 0.2.24: UNSaC's queries need no JetStream — set up before the history part, so a broker without it answers them too
      const queryNc = nc;
      // 0.2.22 Q: the window query of UNSaC central (0.7.7) — request/reply on a fixed subject; no responder ⇒ unavailable, not a throw
      // whether UNSaC has answered a query on this connection: a later timeout is then a busy UNSaC, not a missing one
      let unsacAnswered = false;
      queryWindowImpl = async (req: Record<string, unknown>, subject = WINDOW_SUBJECT) => {
        const limitMs = subject === RECORD_SUBJECT ? RECORD_TIMEOUT_MS : subject === WINDOW_SUBJECT ? WINDOW_TIMEOUT_MS : QUERY_TIMEOUT_MS;
        try {
          const m = await queryNc.request(subject, new TextEncoder().encode(JSON.stringify(req)), { timeout: limitMs });
          const reply = JSON.parse(new TextDecoder().decode(m.data)) as unknown;
          unsacAnswered = true;
          return reply;
        } catch (e) {
          const msg = (e as Error).message ?? String(e);
          // a query UNSaC did not answer in time is no missing UNSaC when UNSaC has answered on this connection before (QA review 0.3.1: a
          // busy hub read as "not available on this broker"); it is told apart (timedOut). A timeout alone says nothing: this connection
          // subscribes to every subject, so the broker never says "no responders" and a broker without UNSaC times out too
          if (/timeout/i.test(msg)) return { unavailable: `no answer within ${Math.round(limitMs / 1000)} s`, ...(unsacAnswered ? { timedOut: true } : {}) };
          return { unavailable: /no responders|503/i.test(msg) ? `no responder on ${subject}` : msg };
        }
      };
      if (!history) return;
      // SEC-10: the scan ends at its deadline; what it did not finish is noted in partial (kind ">": the whole stream)
      const until = Date.now() + (options.scanMs ?? SCAN_MS);
      let cut = false;
      const late = (): boolean => { if (!cut && Date.now() >= until) cut = true; return cut; };
      scan = { state: 'scanning', streams: 0, done: 0, read: 0 };
      let hc: NatsConnection;
      try {
        hc = await dial({ ...options_, reconnect: false, name: 'uns-explorer history' }, ws);
      } catch {
        hc = nc;
      }
      const kept: { name: string; messages: number; subjects: number; firstSeq: number; lastSeq: number; direct: boolean }[] = [];
      // a list that failed is no empty broker: taken as one, the scan was done at once with nothing read and the plant looked empty
      for (let tries = 1; ; tries++) {
        // a list that broke off between two pages starts again
        kept.length = 0; indexStreams.length = 0;
        try {
          const jsm = await jetstreamManager(hc);
          const list: StreamInfo[] = [];
          for await (const si of jsm.streams.list()) {
            if (late()) break;
            // 0.2.7 UX-SC1: a stream named $… is the broker's own (the demo's MQTT sessions and retained values, $MQTT_*): not the UNS,
            // and a listener may not read it — asking for it waited for an answer that never came (owner 29.10.2026: "4 minuten")
            if (si.config.name.startsWith('$')) continue;
            // F18: a stream that holds only the pointer index is read by readIndex, never scanned as topics
            if ((si.config.subjects ?? []).length > 0 && (si.config.subjects ?? []).every((x) => x.startsWith(`${INDEX_ROOT}.`))) { indexStreams.push({ name: si.config.name, direct: si.config.allow_direct === true, pointers: si.state.num_subjects ?? si.state.messages }); continue; }
            list.push({ name: si.config.name, subjects: [...(si.config.subjects ?? [])] });
            kept.push({ name: si.config.name, messages: si.state.messages, subjects: si.state.num_subjects ?? 0, firstSeq: si.state.first_seq, lastSeq: si.state.last_seq, direct: si.config.allow_direct === true });
          }
          streams = list;
          break;
        } catch (e) {
          streams = [];
          if (closed || tries >= SCAN_TRIES || refusedForGood(e) || late()) break;
        }
        await pauseAfter(tries);
        if (closed) break;
        if (hc !== nc && hc.isClosed()) {
          try { hc = await dial({ ...options_, reconnect: false, name: 'uns-explorer history' }, ws); } catch { hc = nc; }
        }
      }
      if (wholeRefused && !closed) for (const subject of new Set(streams.flatMap((st) => st.subjects))) listen(subject);
      // UX-F2 (0.2.14, owner 11.11.2026: Follow loads a target it misses): a record by id, as soon as the streams are known (also during
      // the scan) — the subjects of the filter from the stream info, then the last message of each by direct get (the listener's right;
      // a stream without direct get: the stream's message get). ~40 ms each on the demo broker, a miss too: no consumer, no waiting.
      // Over the live connection like readFilter: its replies come in on _INBOX, which the live subscription skips.
      const liveNc = nc;
      let liveJsm: JetStreamManager | undefined;
      // 0.7.2-j J5c (owner 17.11.2026, plan history): every version of ONE record subject, in stream order, over the live connection;
      // consecutive versions with the same Nats-Msg-Id (the daily full walk re-sending an unchanged record) fold into one entry (repeats)
      historyOfImpl = async (subject: string) => {
        if (closed) return undefined;
        if (!isSafeSubject(subject) || /[*>]/.test(subject)) return [];   // SEC-1; one subject, no filter
        const out: HistoryEntry[] = [];
        for (const st of kept) {
          if (closed) return undefined;
          if (st.messages === 0 || !streams.find((x) => x.name === st.name)?.subjects.some((f) => filtersOverlap(f, subject))) continue;
          const c = await jetstream(liveNc).consumers.get(st.name, { filter_subjects: subject, deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: st.firstSeq }).catch(() => undefined);
          if (c === undefined) continue;
          try {
            for (let n = 0; n < HISTORY_MAX; n++) {
              const m = await c.next({ expires: 2000 });
              if (m === null) break;
              const storedAt = Date.parse(m.headers?.get('Uns-Stored-At') ?? '');
              const msgId = m.headers?.get('Nats-Msg-Id') ?? '';
              const last = out.at(-1);
              if (last !== undefined && msgId !== '' && last.msgId === msgId) last.repeats++;
              else out.push({ seq: m.seq, receivedAt: Number.isNaN(storedAt) ? msOf(m.info.timestampNanos) : storedAt, msgId, payload: own(m.data), repeats: 0 });
              if (m.info.pending === 0) break;
            }
          } finally { await c.delete().catch(() => false); }
        }
        return out;
      };
      // 0.2.19 F5 (18.11.2026, live demo: order_context found no order — the scan's sample of BUSINESS never reached the rare kind): one
      // filter read whole, the NEWEST first. Over the live connection like readLast, so also during the scan. A filter with at most `limit`
      // subjects: the last message of each (LastPerSubject). More: a LastPerSubject drain cut at the limit gives the OLDEST, so — as the scan
      // does for a sampled kind — it reads from where the newest share begins (StartSequence). That sequence is found exactly: the smallest
      // one from which the filter holds at most `limit` messages, by halving the stream's span; each count is ONE consumer create (its
      // num_pending, no waiting for a message) and its delete. read = the different subjects handed on.
      readNewestImpl = async (filter: string, ro: { from?: number; deliver?: (m: Message) => void } = {}) => {
        if (closed) return undefined;
        if (!isSafeSubject(filter)) return { subjects: 0, read: 0 };   // SEC-1: the filter goes into CONSUMER.CREATE
        // 0.2.23-rc1: a window handed to `deliver` is not kept — it is read to its end (the morning's period of ~38 h holds more than 200,000
        // messages); the window limit guards the memory of a window that stays in the session
        const limit = ro.from !== undefined ? (ro.deliver !== undefined ? options.deliverLimit ?? DELIVER_WINDOW_LIMIT : options.windowLimit ?? NATS_WINDOW_LIMIT) : options.historyLimit ?? NATS_HISTORY_LIMIT;
        const end = Date.now() + (ro.from !== undefined ? options.readWindowMs ?? READ_WINDOW_MS : options.readNewestMs ?? READ_NEWEST_MS);
        liveJsm ??= await jetstreamManager(liveNc);
        const jsm = liveJsm, ljs = jetstream(liveNc);
        // the messages under the filter from seq on
        const from = async (name: string, seq: number): Promise<number> => {
          const ci = await jsm.consumers.add(name, { filter_subject: filter, deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: seq, ack_policy: AckPolicy.None, mem_storage: true, inactive_threshold: nanos(30000) });
          await jsm.consumers.delete(name, ci.name).catch(() => false);
          return ci.num_pending;
        };
        // hand on what a reader delivers, up to max messages, not past the deadline; the reader is removed after use
        // 0.2.22 D: true when the reader got to the end (nothing pending), false when the limit, the deadline or a close stopped it
        const read = async (name: string, opts: Parameters<typeof ljs.consumers.get>[1], seen: Set<string>, place: { seq: number } = { seq: 0 }): Promise<boolean> => {
          const c = await ljs.consumers.get(name, opts);
          const it = await c.consume();
          const stop = setTimeout(() => { void it.close().catch(() => undefined); }, Math.max(0, end - Date.now()));
          let n = 0, drained = false;
          try {
            for await (const m of it as AsyncIterable<JsMsg>) {
              if (++n % BREATHE_EVERY === 0) await breathe();
              place.seq = m.seq;
              const storedAt = Date.parse(m.headers?.get('Uns-Stored-At') ?? '');
              if (!skipped(m.subject)) { (ro.deliver ?? onMessage)({ topic: m.subject, payload: own(m.data), receivedAt: Number.isNaN(storedAt) ? msOf(m.info.timestampNanos) : storedAt, meta: { stream: name, history: 'true' } }); seen.add(m.subject); }
              if (m.info.pending === 0) { drained = true; break; }
              if (n >= limit || Date.now() >= end || closed) break;
            }
          } finally {
            clearTimeout(stop);
            await it.close().catch(() => undefined);
            await c.delete().catch(() => false);
          }
          return drained;
        };
        // a time window, read from its start. A broker with a busy disk answers one request late now and then (QA journey v0.3.5: the report's
        // period came with 0 records after one 5 s timeout): the read goes on after the last message it got, a few times, inside the window's
        // time. How much there is to read comes with the reader's creation — an empty window needs no waiting for a message
        const readFromTime = async (name: string, start: number, seen: Set<string>): Promise<boolean> => {
          const place = { seq: 0 };
          for (let attempt = 1; ; attempt++) {
            const begin = place.seq > 0 ? { deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: place.seq + 1 } : { deliver_policy: DeliverPolicy.StartTime, opt_start_time: new Date(start).toISOString() };
            const before = place.seq;
            try {
              const probe = await jsm.consumers.add(name, { filter_subject: filter, ...begin, ack_policy: AckPolicy.None, mem_storage: true, inactive_threshold: nanos(30000) });
              await jsm.consumers.delete(name, probe.name).catch(() => false);
              if (probe.num_pending === 0) return true;
              return await read(name, { filter_subjects: filter, ...begin }, seen, place);
            } catch (e) {
              if (place.seq > before) attempt = 0;   // it moved on: the tries count anew
              if (attempt >= WINDOW_TRIES || Date.now() >= end || closed) throw e;
              await new Promise((r) => setTimeout(r, 500 * attempt));
            }
          }
        };
        // a filter with more than `limit` messages in one stream: read the newest share of it
        const readNewestShare = async (st: (typeof kept)[number], seen: Set<string>): Promise<void> => {
          // the smallest seq in [firstSeq, lastSeq + 1] from which at most `limit` messages lie under the filter (lastSeq + 1: none)
          let lo = st.firstSeq, hi = st.lastSeq + 1;
          while (lo < hi && Date.now() < end && !closed) {
            const mid = lo + Math.floor((hi - lo) / 2);
            if ((await from(st.name, mid)) <= limit) hi = mid; else lo = mid + 1;
          }
          await read(st.name, { filter_subjects: filter, deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: hi }, seen);
        };
        let subjects = 0, got = 0, complete = true;
        for (const st of kept) {
          if (closed) return undefined;
          if (Date.now() >= end) { complete = false; break; }
          if (st.messages === 0 || !streams.find((x) => x.name === st.name)?.subjects.some((f) => filtersOverlap(f, filter))) continue;
          const seen = new Set<string>();
          try {
            // F14: a time window — read from its start, forward, at most the limit
            if (ro.from !== undefined) { try { complete = (await readFromTime(st.name, ro.from, seen)) && complete; } finally { subjects += seen.size; got += seen.size; } continue; }
            const n = await countFrom(st.name, filter, ljs);
            if (n === 0) continue;
            subjects += n;
            if (n <= limit) await read(st.name, { filter_subjects: filter, deliver_policy: DeliverPolicy.LastPerSubject }, seen);
            else await readNewestShare(st, seen);
          } catch { complete = false; /* not readable: what came stays counted */ }
          if (ro.from === undefined) got += seen.size;
        }
        return closed ? undefined : { subjects, read: got, ...(ro.from !== undefined ? { complete } : {}) };
      };
      // F18: the pointers under one index filter — an ordered read of the index stream, all of them (the index holds one per subject)
      readIndexImpl = async (filter: string) => {
        if (closed) return undefined;
        const ix = indexStreams[0];
        if (ix === undefined) return undefined;
        if (!isSafeSubject(filter)) return [];
        const out: { subject: string; seq: number; at: string }[] = [];
        const c = await jetstream(liveNc).consumers.get(ix.name, { filter_subjects: filter, deliver_policy: DeliverPolicy.All });
        // nothing under the filter: no wait for a message that never comes
        if (((await c.info().catch(() => undefined))?.num_pending ?? 1) === 0) { await c.delete().catch(() => false); return []; }
        const it = await c.consume();
        const end = Date.now() + (options.readNewestMs ?? READ_NEWEST_MS);
        const stop = setTimeout(() => { void it.close().catch(() => undefined); }, Math.max(0, end - Date.now()));
        let n = 0;
        try {
          for await (const m of it as AsyncIterable<JsMsg>) {
            if (++n % BREATHE_EVERY === 0) await breathe();
            try { const p = JSON.parse(new TextDecoder().decode(m.data)) as { subject?: unknown; seq?: unknown; at?: unknown }; if (typeof p.subject === 'string' && isSafeSubject(p.subject)) out.push({ subject: p.subject, seq: typeof p.seq === 'number' ? p.seq : 0, at: typeof p.at === 'string' ? p.at : '' }); } catch { /* not a pointer */ }
            if (m.info.pending === 0 || Date.now() >= end || closed) break;
          }
        } finally { clearTimeout(stop); await it.close().catch(() => undefined); await c.delete().catch(() => false); }
        return closed ? undefined : out;
      };
      readLastImpl = async (filters: string[]) => {
        if (closed) return undefined;
        liveJsm ??= await jetstreamManager(liveNc);
        const jsm = liveJsm;
        // SEC-1 (audit 0.2.14 #1): an unsafe filter is skipped; so is a subject of the stream info that is not safe — the direct get
        // puts it into its request subject
        const safe = filters.filter(isSafeSubject);
        let read = 0;
        const one = async (filter: string) => {
          for (const st of kept) {
            if (closed) return;
            if (st.messages === 0 || !streams.find((x) => x.name === st.name)?.subjects.some((f) => filtersOverlap(f, filter))) continue;
            let subjects: string[];
            // 0.2.22 L (live 20.11.: 1 000 index subjects ~10 s, an info of ~40 ms before each get): an exact subject is asked directly —
            // the info only expands a wildcard filter
            if (!/(^|\.)(\*|>)(\.|$)/.test(filter)) subjects = [filter];
            else {
              try {
                subjects = Object.keys((await jsm.streams.info(st.name, { subjects_filter: filter })).state.subjects ?? {}).filter(isSafeSubject).slice(0, READ_LAST_MAX);
              } catch { continue; }
            }
            for (const subject of subjects) {
              if (closed) return;
              let m: StoredMsg | null;
              try {
                m = st.direct ? await jsm.direct.getMessage(st.name, { last_by_subj: subject }) : await jsm.streams.getMessage(st.name, { last_by_subj: subject });
              } catch { continue; }
              if (m === null) continue;   // gone since
              if (skipped(m.subject)) continue;
              // as in the scan: a value the demo bridge copied from the hub carries the time the hub stored it
              const storedAt = Date.parse(m.header?.get('Uns-Stored-At') ?? '');
              onMessage({ topic: m.subject, payload: own(m.data), receivedAt: Number.isNaN(storedAt) ? m.time.getTime() : storedAt, meta: { stream: st.name, history: 'true' } });
              read++;
            }
          }
        };
        // a few at a time: each is a round trip (0.2.22 L: 32 — the time is the broker's answer time, not its work)
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(READ_LAST_PARALLEL, safe.length) }, async () => { while (next < safe.length) await one(safe[next++]!); }));
        return closed ? undefined : read;
      };
      let js = jetstream(hc);
      // the broker closed the history connection: it is dialled again, so that one failed stream does not take the next with it. When that
      // fails too, the live connection reads the history
      const redial = async (): Promise<void> => {
        if (closed || hc === nc || !hc.isClosed()) return;
        try { hc = await dial({ ...options_, reconnect: false, name: 'uns-explorer history' }, ws); } catch { hc = conn; }
        js = jetstream(hc);
      };
      // a read of the scan that failed (the connection cut, no answer in time, the broker not ready for a moment) says nothing about what the
      // stream holds: given up at once, the scan was done without the stream and the plant looked empty but for its live values
      const retryRead = async <T>(ask: () => Promise<T>): Promise<T> => {
        for (let tries = 1; ; tries++) {
          try { return await ask(); } catch (e) { if (closed || tries >= SCAN_TRIES || refusedForGood(e) || late()) throw e; }
          await pauseAfter(tries);
          await redial();
        }
      };
      // the history messages it handed on; SEC-10: at most max, and not past `end` (a reader that waits for more is closed then).
      // With `progress`, a reader that stops before its end throws, and a retry with the same `progress` hands on only what is still missing
      const drain = async (name: string, opts: Parameters<typeof js.consumers.get>[1], max = Infinity, end = Infinity, subjects?: Set<string>, progress?: ReadProgress): Promise<number> => {
        // SEC-1 (audit 0.2.14 #1): the filter goes into the request subject of CONSUMER.CREATE
        const f = typeof opts === 'object' ? opts.filter_subjects : undefined;
        if (f !== undefined && ![f].flat().every(isSafeSubject)) throw new Error('not a safe subject filter');
        const c = await js.consumers.get(name, opts);
        const it = await c.consume();
        const stop = end === Infinity ? undefined : setTimeout(() => { cut = true; void it.close().catch(() => undefined); }, Math.max(0, end - Date.now()));
        let n = 0, read = progress?.read ?? 0, due = Infinity, ended = false;
        try {
          for await (const m of it as AsyncIterable<JsMsg>) {
            if (++n % BREATHE_EVERY === 0) await breathe();
            // 0.2.5 UX-BF1 (29.10.2026): a value the demo bridge copied from the hub carries the time the hub stored it
            const storedAt = Date.parse(m.headers?.get('Uns-Stored-At') ?? '');
            const receivedAt = Number.isNaN(storedAt) ? msOf(m.info.timestampNanos) : storedAt;
            // a retry reads from the start again: what an earlier try handed on is passed over
            const deliveredBefore = progress !== undefined && m.seq <= progress.lastSeq;
            if (!deliveredBefore && !skipped(m.subject)) { onMessage({ topic: m.subject, payload: own(m.data), receivedAt, meta: { stream: name, history: 'true' } }); read++; subjects?.add(m.subject); if (scan) scan.read++; }
            if (progress !== undefined && !deliveredBefore) { progress.lastSeq = m.seq; progress.read = read; }
            // 0.2.6 (29.10.2026): what was due when the reader started — not the last sequence of the stream list: on a busy stream the
            // last value of most subjects lies behind that by now (the demo's telemetry gave 39 of 93 subjects)
            if (due === Infinity) due = m.info.pending + 1;
            if (n >= due || m.info.pending === 0 || read >= max) { ended = true; break; }
            if (Date.now() >= end) { cut = true; break; }
          }
        } finally { clearTimeout(stop); }
        await it.close();
        // 0.2.3 UX-AK2 (28.10.2026): closing the reader left the consumer on the server for minutes (3 per session) — on the demo
        // bridge a few restarts looked like a consumer flood and the guard revoked the key. The history reader removes its own.
        await c.delete().catch(() => false);
        // a cut connection ends the reader without an error: when neither the deadline nor a close stopped it, the read is not whole and is
        // tried again
        if (progress !== undefined && !ended && !cut && !closed) throw new Error(`the read of ${name} ended before its end`);
        return read;
      };
      // 0.7.2-j J5c: the RECORDS under a filter — the subjects, not the messages (BUSINESS keeps up to 100 versions per subject): a
      // last-per-subject reader's pending is one per subject
      // 0.2.19 F5: on = the live connection's JetStream for readNewest (the scan's own is the history connection's)
      const countFrom = async (name: string, filter: string, on = js): Promise<number> => {
        if (!isSafeSubject(filter)) throw new Error('not a safe subject filter');   // SEC-1
        const c = await on.consumers.get(name, { filter_subjects: filter, deliver_policy: DeliverPolicy.LastPerSubject });
        const m = await c.next({ expires: 2000 });
        await c.delete().catch(() => false);
        return m === null ? 0 : m.info.pending + 1;
      };
      scan = { state: 'scanning', streams: kept.filter((s) => s.messages > 0).length, done: 0, read: 0 };
      // the small streams first: their topics are there in a moment, the big one (the demo's BUSINESS) is sampled after them
      for (const st of [...kept].sort((a, b) => a.subjects - b.subjects)) {
        if (closed) break;
        if (st.messages === 0) continue;
        // SEC-10: past the deadline a stream is noted, not read
        if (late()) { partial.push({ stream: st.name, kind: '>', read: 0, subjects: st.subjects }); continue; }
        scan.stream = st.name;
        let read = 0, notWhole = false;
        // SEC-10: every drain of the scan stops at the history limit and at the deadline
        const readOf = async (opts: Parameters<typeof drain>[1], subjects?: Set<string>): Promise<void> => {
          const progress: ReadProgress = { lastSeq: 0, read: 0 };
          try { await retryRead(() => drain(st.name, opts, limit, until, subjects, progress)); } finally { read += progress.read; }
        };
        try {
          if (st.subjects <= limit) {
            await readOf({ deliver_policy: DeliverPolicy.LastPerSubject });
            continue;
          }
          // 0.2.6 UX-BF2 (owner 29.10.2026, "B"): the kinds come from a sample of the stream, not from its subject list — on the demo
          // broker BUSINESS's list came in pages of ~13 MB, the broker cut the reader at its 8 MB pending limit and no history arrived.
          // Up to SAMPLE messages spread over the stream (direct get, the listener's right); a smaller stream is read whole, exactly.
          const span = st.lastSeq - st.firstSeq + 1;
          const points = span <= SAMPLE ? span : SAMPLE;
          const hits = new Map<number, string>();
          let openSeqs = Array.from({ length: points }, (_, i) => st.firstSeq + Math.floor(i * span / points));
          // a sample with a few points missing after the last try still shows the kinds: only an empty one is an error
          const sampleOrFail = (e: unknown) => { if (hits.size === 0) throw e; };
          await retryRead(async () => {
            const jsm = await jetstreamManager(hc);
            const at = (seq: number) => (st.direct
              ? jsm.direct.getMessage(st.name, { seq, next_by_subj: '>' })
              : jsm.streams.getMessage(st.name, { seq, next_by_subj: '>' } as unknown as MsgRequest));
            const failedSeqs: number[] = [];
            let next = 0, reason: unknown;
            await Promise.all(Array.from({ length: SAMPLE_PARALLEL }, async () => {
              while (next < openSeqs.length && !late()) {
                const seq = openSeqs[next++]!;
                try {
                  const m = await at(seq);
                  if (m !== null) hits.set(m.seq, m.subject);
                } catch (e) {
                  failedSeqs.push(seq);
                  // one error stands for all: a passing one goes before a refusal, so that the points are asked for again
                  if (reason === undefined || refusedForGood(reason)) reason = e;
                }
              }
            }));
            // only the points without an answer are asked again
            openSeqs = failedSeqs;
            if (failedSeqs.length > 0) throw reason;
          }).catch(sampleOrFail);
          const kinds = new Map<string, { seqs: number[]; subjects: Set<string> }>();
          for (const [seq, subject] of [...hits].sort((a, b) => a[0] - b[0])) {
            const k = subject.slice(0, subject.lastIndexOf('.'));
            const e = kinds.get(k) ?? { seqs: [], subjects: new Set<string>() };
            e.seqs.push(seq); e.subjects.add(subject);
            kinds.set(k, e);
          }
          const exact = span <= SAMPLE;
          const share = Math.max(1, Math.floor(limit / Math.max(1, kinds.size)));
          for (const [k, e] of kinds) {
            if (late()) break;
            const filter = k === '' ? '*' : k + '.*';
            // SEC-1: a kind of a subject with a blank or a control character is no filter to send — not read
            if (!isSafeSubject(filter)) continue;
            // whole stream read: its subjects are known; sampled: the kind's records (subjects) counted by the server — 0.7.2-j J5c: not its
            // messages, a record has up to 100 versions
            const subjects = exact ? e.subjects.size : await retryRead(() => countFrom(st.name, filter));
            if (subjects <= share) {
              await readOf({ filter_subjects: filter, deliver_policy: DeliverPolicy.LastPerSubject });
              continue;
            }
            // its newest share: exact on a whole stream, else from where the sample puts that share of the kind's records (share / subjects of
            // its messages — the versions per record cancel out)
            const from = exact ? e.seqs[Math.max(0, e.seqs.length - share)]! : e.seqs[Math.max(0, e.seqs.length - Math.max(1, Math.round(share * e.seqs.length / subjects)))]!;
            const seen = new Set<string>();
            await readOf({ filter_subjects: filter, deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: from }, seen);
            // 0.7.2-j J5c: read = the records handed on (distinct subjects), not the versions
            partial.push({ stream: st.name, kind: k, read: seen.size, subjects });
          }
        } catch (e) {
          // a stream this login may not read is passed over; any other failure after all tries leaves it read in part
          notWhole = !refusedForGood(e);
        } finally {   // finally: a small stream leaves by continue
          scan.done++;
          // SEC-10: the deadline stopped this stream, or it did not answer in any try — noted as a whole
          if (cut || notWhole) partial.push({ stream: st.name, kind: '>', read, subjects: st.subjects });
        }
        await redial();
      }
      scan = { state: 'done', streams: scan.streams, done: scan.done, read: scan.read };
      // UX-G2 (0.2.13): what is read after the scan (readFilter) goes over the live connection; the history connection closes
      const live = nc;
      js = jetstream(live);
      readFilterImpl = async (filter: string) => {
        if (closed) return undefined;
        // SEC-1 (audit 0.2.14 #1): an unsafe filter is never sent — nothing readable under it
        if (!isSafeSubject(filter)) return { subjects: 0, read: 0 };
        let subjects = 0, read = 0;
        for (const st of kept) {
          if (st.messages === 0 || !streams.find((x) => x.name === st.name)?.subjects.some((f) => filtersOverlap(f, filter))) continue;
          let n = 0;
          try { n = await countFrom(st.name, filter); } catch { continue; }
          if (n === 0) continue;
          subjects += n;
          const got = await drain(st.name, { filter_subjects: filter, deliver_policy: DeliverPolicy.LastPerSubject }, limit).catch(() => 0);
          read += got;
          if (got < n) partial.push({ stream: st.name, kind: filter, read: got, subjects: n });
        }
        return { subjects, read };
      };
      if (hc !== nc) await hc.close().catch(() => undefined);
      // the held live messages in order; what arrives while the loop breathes joins the end of the same map (a subject handed on
      // already comes again with its newer message), so no live message overtakes an older one
      const waiting = held ?? new Map<string, { data: Uint8Array; at: number }>();
      let i = 0;
      for (const [subject, b] of waiting) {
        waiting.delete(subject);
        onMessage(toMessage(subject, b.data, b.at));
        if (++i % BREATHE_EVERY === 0) await breathe();
      }
      held = undefined;
    },
    async readFilter(filter: string) { return readFilterImpl?.(filter); },
    async readLast(filters: string[]) { return closed ? undefined : readLastImpl?.(filters); },
    async historyOf(subject: string) { return closed ? undefined : historyOfImpl?.(subject); },
    async readIndex(filter: string) { return closed ? undefined : readIndexImpl?.(filter); },
    async queryWindow(req: Record<string, unknown>) { return closed || queryWindowImpl === undefined ? { unavailable: 'not connected' } : queryWindowImpl(req); },
    async querySignals(req: Record<string, unknown>) { return closed || queryWindowImpl === undefined ? { unavailable: 'not connected' } : queryWindowImpl(req, SIGNALS_SUBJECT); },
    async queryRecord(req: Record<string, unknown>) { return closed || queryWindowImpl === undefined ? { unavailable: 'not connected' } : queryWindowImpl(req, RECORD_SUBJECT); },
    // the reply's size is the connection's own limit (the UNSaC cuts its pages to it)
    async queryModel(req: Record<string, unknown>) { return closed || queryWindowImpl === undefined ? { unavailable: 'not connected' } : queryWindowImpl({ ...req, maxBytes: maxPayload() }, MODEL_SUBJECT); },
    async readNewest(filter: string, opts?: { from?: number; deliver?: (m: Message) => void }) { return closed ? undefined : readNewestImpl?.(filter, opts); },
    info(): ConnectorInfo {
      return { kind: 'nats', url, ...(link ? { link: { ...link } } : {}), ...(scan ? { scan: { ...scan } } : {}), streams: streams.map((s) => ({ name: s.name, subjects: [...s.subjects] })), partial: partial.map((p) => ({ ...p })), ...(indexStreams[0] ? { index: { stream: indexStreams[0].name, pointers: indexStreams[0].pointers } } : {}) };
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      link = { state: 'closed' };
      for (const s of subs) s.unsubscribe();
      if (nc !== undefined) await nc.close();
    },
  };
}
