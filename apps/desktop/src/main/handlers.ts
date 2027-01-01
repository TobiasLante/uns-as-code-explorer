// What the main process answers to the page. Electron registers these with ipcMain; the UI smoke test calls them directly.
import { questionPaths } from './question-paths.ts';
import { createAvroDecoder } from '@uns-explorer/decoder-avro';
import { checkUpdate, LATEST_API } from './update.ts';
import { ConnectError } from '@uns-explorer/connector-api';
import type { ConnectOptions, Connector } from '@uns-explorer/connector-api';
import { createNatsConnector } from '@uns-explorer/connector-nats';
import { createMqttConnector } from '@uns-explorer/connector-mqtt';
import { createKafkaConnector } from '@uns-explorer/connector-kafka';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { topicRows, semanticRows, followRecordLoading, warmFollow, topicDetail, entityDetail, machineJoins, brokenJoinsAsync, recordVersions } from '@uns-explorer/views';
import { profileGraph, profileIndex, mappingIndex, coverage, modelMap, propertySource } from '@uns-explorer/ontology';
import type { FollowStep, JoinGroup } from '@uns-explorer/views';
import { explainDecision, machineOf, releaseTagOf } from '@uns-explorer/decisions';
import type { BrokerMessage, Explanation } from '@uns-explorer/decisions';
import type { JsonObject } from '@uns-explorer/model-git';
import { openRepo, loadModel, parseModelSource, fetchRemote, alternativesOf, brokerRepo, BROKER_STATE } from '@uns-explorer/model-git';
import type { ModelAsk } from '@uns-explorer/model-git';
import { instanceContext } from './instance-context.ts';
import type { Model, ModelRepo, ReleaseTag } from '@uns-explorer/model-git';
import { modelGapsAsync, recordGapsAsync } from '@uns-explorer/gaps';
import type { Gap, ObservedTopic } from '@uns-explorer/gaps';
import type { ClaudeAssetKind, ClaudeAssetResult, CompareQuestion, ConnectRequest, ConnectResult, ExplorerApi, ExportsResult, McpStatus, McpTool } from './api.ts';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { compareQuestions, recordRequest, systemExports, writeExport } from './compare.ts';
import { createPeriodStore, loadAll, type PeriodRecord, type PeriodStore } from './period-store.ts';
import { cfmBridgeFiles } from './cfm-bridge.ts';
import { signalsExport, signalsStepDetail } from './signals-export.ts';
import { periodOf, recordFilesAsync, signalRows, SIGNAL_HEAD } from './record-files.ts';
import { caseWindowAsync, isErp, claimCheck, factCheckAsync, withKeyShortfall, withRecordCounts, historianSpan, userExportsAsync, userKeysAsync, useCaseSystems, recordTimeFields, recordViaSources, exportNotes, siteExportSearch, asOfPeriod, exportPool } from './export-lane.ts';
import type { CompareInputs } from './compare-run.ts';
import type { ExportFile } from './compare.ts';
import { csv } from './compare.ts';
import bridgeSpec from './cfm-bridge.json' with { type: 'json' };
import { CFM, CLAUDE_CODE_MISSING, editionOf, idsInFiles, installClaudeCode, prepareLanes, signInClaudeCode, startCompare } from './compare-run.ts';
import type { CompareRun, CompareRunState } from './compare-run.ts';
import type { spawn as spawnFn } from 'node:child_process';
import { openSecret, readStored, sealSecret, writeStored } from './settings.ts';
import type { StoredConnect, StoredSettings } from './settings.ts';
import type { BrokerKind, Crypt, McpSettings, PublicConnect, PublicSettings } from './settings-types.ts';
import { createUnsContext } from '@uns-explorer/mcp';
import type { FillPort, HistoryPort, UnsContext } from '@uns-explorer/mcp';
import type { McpCall, McpHost } from '@uns-explorer/mcp/http';
import type { ContextAt } from '@uns-explorer/mcp/server';
import { recipeViews, workRecordViews } from './process-views.ts';
import { githubBlobLink, httpsOrigin, sameBroker, stripLogin, urlHasLogin } from './url-policy.ts';
/** how long one computation of the model's gaps is kept for Claude's model_gaps (own morning run 24.11.2026: three calls timed out) */
export const GAPS_KEEP_MS = 120_000;
/** how old the gaps of the Gaps tab may be: on a hub each computation reads every record and topic */
export const GAPS_FRESH_MS = 15_000;

/** where the app keeps what it remembers: the settings file, the clones of model git URLs, the keychain (Electron safeStorage).
 *  Without them (the UI smoke test) nothing is saved and only local folders are read. connectorFor / fetchModel: the tests' broker
 *  and model git (default: the real connectors, fetchRemote). */
export interface HandlerEnv {
  /** owner 21.11.2026 („present geht gar nicht“): the window to full screen and back — the page's own fullscreen request is a permission,
   *  and every permission stays denied (guard.ts) */
  fullScreen?: (on?: boolean) => boolean;
  settingsFile?: string; cacheDir?: string; crypt?: Crypt; defaultsFile?: string; appVersion?: string; fetcher?: typeof fetch;
  connectorFor?: (kind: BrokerKind) => Connector;
  /** 02.12.2026 company networks: before an outgoing connection, the system's route for that URL (proxy, certificates) — net-route.ts */
  netRoute?: (url: string) => Promise<void>;
  fetchModel?: typeof fetchRemote;
  /** 0.2.19 (18.11.2026): the MCP host (mcp-host.ts, given by main.ts — node:http stays out of the tablet's bundle); with it the host starts
   *  with the handlers, on the app's own session and model. Without it (tests, the tablet) mcpStatus says it is not available */
  mcp?: McpPort;
  /** 0.2.19 rc4: the folder with the files for Claude (dist/claude — main.ts gives it next to its bundle; default: dist/claude of the
   *  app folder, for the tests from src) and the save dialog (main.ts: Electron's; without it — the tablet — nothing is saved) */
  claudeDir?: string;
  saveDialog?: (kind: ClaudeAssetKind, defaultName: string) => Promise<string | undefined>;
  /** 0.2.19 (18.11.2026): the folder picker for the system exports (main.ts: Electron's; without it — the tablet — nothing is saved) */
  dirDialog?: () => Promise<string | undefined>;
  /** 0.2.21 (owner 18.11.2026: "der explorer muss … automatisch installieren"): opens a file with the system (main.ts: Electron's shell.openPath —
   *  the extension file: Claude Desktop asks to install it); tempDir: where that file is put (main.ts: the app's temp folder) */
  openFile?: (path: string) => Promise<string>;
  tempDir?: string;
  /** 0.2.21: Compare's Claude Code sessions (main.ts: findClaude, Node's spawn, a folder in the app's profile); without it — the tablet —
   *  Compare says it runs in the desktop app */
  claude?: { find: () => string | undefined; spawn: typeof spawnFn; workDir: string; python?: () => Promise<{ cmd: string; version: string } | undefined> };
}
/** 0.2.19 rc4: the files for Claude the app carries (build.mjs writes them to dist/claude) */
export const CLAUDE_ASSETS = { extension: 'uns-explorer.mcpb', skill: 'unsac-context.zip' } as const;
const isClaudeAsset = (k: unknown): k is ClaudeAssetKind => typeof k === 'string' && Object.hasOwn(CLAUDE_ASSETS, k);
/** 0.2.21: the unsac-context skill as one text (SKILL.md without its front matter, then its references) — for the MCP server's instructions */
function skillGuideOf(claudeDir: string): string | undefined {
  const d = join(claudeDir, 'unsac-context');
  try {
    const body = readFileSync(join(d, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?\n---\n/, '').trim();
    const refs = readdirSync(join(d, 'references')).filter((f) => f.endsWith('.md')).sort().map((f) => `\n\n## references/${f}\n\n` + readFileSync(join(d, 'references', f), 'utf8').trim());
    return body + refs.join('');
  } catch { return undefined; }
}
function claudeDirOf(env: HandlerEnv): string {
  if (env.claudeDir !== undefined) return env.claudeDir;
  const candidates = [resolve('dist', 'claude'), resolve('apps', 'desktop', 'dist', 'claude')];
  return candidates.find((d) => existsSync(d)) ?? candidates[0]!;
}
/** the handlers: what the page may call, and claudeAsset — main.ts calls it with the path its save dialog gave.
 *  0.2.19 (18.11.2026): exportsFor — the system exports into the folder the folder picker gave; ingestForTest — recorded messages into
 *  the session (the tests, as apps/mcp's replay does). Neither is offered to the page (main.ts: MAIN_ONLY). */
export type Handlers = ExplorerApi & {
  claudeAsset(kind: ClaudeAssetKind, target: string): Promise<ClaudeAssetResult>;
  exportsFor(dir: string, opts?: { linked?: boolean }): Promise<ExportsResult>;
  ingestForTest(messages: { topic: string; payload: string; receivedAt: number; stream?: string }[]): Promise<{ ok: true; messages: number } | { ok: false; message: string }>;
  /** 0.2.22 Q-EQ test hook: told when a run fills its question's record (main process only) */
  setFillHookForTest(f: ((tool: string) => void) | undefined): Promise<void>;
};
/** 0.2.19 (18.11.2026): the handlers main.ts never registers for the page */
export const MAIN_ONLY = ['exportsFor', 'ingestForTest', 'setFillHookForTest'] as const;
/** 0.2.19: what main.ts gives from mcp-host.ts */
export interface McpPort {
  start(o: { context: ContextAt; port: number; version: string; guide?: string }): Promise<McpHost>;
  call(context: ContextAt, version: string, tool: string, args: Record<string, unknown>): Promise<unknown>;
  tools(version: string): Promise<McpTool[]>;
  defaultPort: number;
}
// The model used when none is saved and none is in the defaults next to the app: the model of the UNSaC on the connected broker
// (0.2.24) — a person sees the model, never the model git, so the start opens it once the broker is connected. No plant is named in
// the code: the site comes from the model (useModel).
export const DEFAULT_MODEL = { source: 'uns-as-code:', ref: BROKER_STATE } as const;
// the default before 0.2.24 (the model git on GitHub), saved by earlier versions; read as the new default
const OLD_DEFAULT_MODEL = 'https://github.com/TobiasLante/osf-schemas/tree/next';
const isOldDefault = (source: string): boolean => source.trim().replace(/\/+$/, '') === OLD_DEFAULT_MODEL;
// how long opening the broker's model waits for the connection the start makes at the same time
const BROKER_WAIT_MS = 60_000;
// 0.2.1 UX-WS1 (owner 28.10.2026: "NATS als Default-Einstellung"): with no broker saved and none in the defaults next to the app, the
// connect form holds the public demo broker — NATS over the websocket, anonymous, read only (the demo bridge behind Cloudflare)
export const DEFAULT_CONNECT = { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com' } as const;
// 0.2.3 UX-AK2 (owner 28.10.2026: "wss … soll als default kommen … den rest als default raus werfen"): the connect form ALWAYS holds
// the demo broker — neither the last connection nor a prepared download's broker fills it any more. The demo is also the first,
// built-in saved connection (never written to the file, not deletable); its access key is kept for it, encrypted, once it worked,
// and then the start connects by itself.
export const DEMO_CONNECTION = { name: 'UNS-as-Code demo', connect: { ...DEFAULT_CONNECT } } as const;
const isDemo = (url: string) => url.trim().replace(/\/+$/, '') === DEFAULT_CONNECT.url;

// 0.2.21 (owner 18.11.2026: "wir liefern den token für NATS mit … am 31.12. ungültig"): a prepared download may carry the demo's
// shared access key (demoAccessKey) — used for the demo broker only, when none is typed or stored; its expiry is the demo's end
function shippedDemoKey(file: string | undefined): string | undefined {
  if (file === undefined || !existsSync(file)) return undefined;
  try { const k = (JSON.parse(readFileSync(file, 'utf8')) as { demoAccessKey?: unknown }).demoAccessKey; return typeof k === 'string' && k.trim() !== '' ? k.trim() : undefined; } catch { return undefined; }
}
// 0.2.21 (owner 18.11.2026: "einmal schlüssel … freiwillig für updates … keine sales"): a download may carry an activation instead of a
// key — a code and the issuing endpoints; the first start gets a personal key for this installation (contract with opt-81, 18.11.)
function activationOf(file: string | undefined): { code: string; endpoints: string[] } | undefined {
  if (file === undefined || !existsSync(file)) return undefined;
  try {
    const a = (JSON.parse(readFileSync(file, 'utf8')) as { activation?: { code?: unknown; endpoints?: unknown } }).activation;
    if (typeof a?.code !== 'string' || a.code.trim() === '' || !Array.isArray(a.endpoints)) return undefined;
    const endpoints = a.endpoints.filter((u): u is string => typeof u === 'string');
    return endpoints.length > 0 ? { code: a.code.trim(), endpoints } : undefined;
  } catch { return undefined; }
}
/** an issuing endpoint is contacted over https only — or on this computer (the tests' fake) */
const issuerAllowed = (u: string): boolean => { try { const x = new URL(u); return x.protocol === 'https:' || (x.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(x.hostname)); } catch { return false; } };
/** why a request did not get through, as short as the error says it: the code and text of its cause (Node: UNABLE_TO_GET_ISSUER_CERT_LOCALLY,
 *  ENOTFOUND …; Electron's net.fetch: net::ERR_…) — a person can tell their IT what failed */
function netReason(e: unknown): string {
  const c = (e as { cause?: { code?: unknown; message?: unknown } } | undefined)?.cause;
  const parts = [c?.code, c?.message ?? (e as Error | undefined)?.message].filter((x): x is string => typeof x === 'string' && x !== '' && x !== 'fetch failed');
  return [...new Set(parts)].join(': ').slice(0, 160) || 'no answer';
}
const EMAIL = /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[^\s@<>]{2,}$/;
const uuid4 = (): string => globalThis.crypto.randomUUID();
/** 0.2.21: the version of the consent text in the activation dialog (index.html #act-consent) — changed together with the text */
export const CONSENT_VERSION = 'consent-2026-11-18b';

/** the expiry of a JWT in ms (display and the session's end — the broker checks the key) */
function expiryMs(key: string | undefined): number | undefined {
  const p = key?.split('.')[1];
  if (p === undefined) return undefined;
  try { const exp = (JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { exp?: unknown }).exp; return typeof exp === 'number' ? exp * 1000 : undefined; } catch { return undefined; }
}
/** 0.2.21 (owner 18.11.2026: "wieso ist die demo plant bis 27.11. offen"): of several demo keys the one valid longest (a key without an
 *  expiry counts as never ending) — an older key typed once no longer wins over the one shipped with the download */
function longestKey(keys: (string | undefined)[]): string | undefined {
  const ks = keys.filter((k): k is string => k !== undefined);
  return ks.sort((a, b) => (expiryMs(b) ?? Infinity) - (expiryMs(a) ?? Infinity))[0];
}
/** the expiry day (YYYY-MM-DD) of a JWT, display only */
function expiryOf(key: string | undefined): string | undefined {
  const p = key?.split('.')[1];
  if (p === undefined) return undefined;
  try { const exp = (JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { exp?: unknown }).exp; return typeof exp === 'number' ? new Date(exp * 1000).toISOString().slice(0, 10) : undefined; } catch { return undefined; }
}

// explorer-defaults.json next to the app (a prepared download): the same format as the settings file — its model only, never a
// secret (0.2.21: but the demo's shared key, see shippedDemoKey); a relative folder counts from its folder
function defaultsFrom(file: string): PublicSettings['model'] {
  const m = readStored(file).model;
  if (m === undefined) return undefined;
  const source = parseModelSource(m.source).kind === 'folder' ? resolve(dirname(file), m.source) : m.source;
  return { source, ...(m.ref !== undefined ? { ref: m.ref } : {}), ...(m.site !== undefined ? { site: m.site } : {}) };
}

/** finding 6: the fields of a connect request, each a non-empty string; anything else the page sends is dropped */
function connectRequest(x: unknown): ConnectRequest | undefined {
  if (typeof x !== 'object' || x === null) return undefined;
  const r = x as Record<string, unknown>;
  const kind = r['kind'];
  if ((kind !== 'nats' && kind !== 'mqtt' && kind !== 'kafka') || typeof r['url'] !== 'string') return undefined;
  const out: ConnectRequest = { kind, url: r['url'].trim() };
  for (const k of ['user', 'password', 'credsFile', 'caFile', 'registryUrl', 'accessKey', 'stored'] as const) {
    const v = r[k];
    if (typeof v === 'string' && v.trim() !== '') out[k] = k === 'stored' ? v : v.trim();
  }
  return out;
}

// finding 17: a login belongs into the fields (it would be stored and shown as plain text with the URL)
const LOGIN_IN_URL = 'the URL holds a login (user:password@ or token@) — put it into the User and Password fields or the access key: a URL is stored and shown as plain text';
const TOKEN_IN_URL = 'the URL holds a login or token — put the token into the Token field: a URL is stored and shown as plain text';

/** a typed secret: a non-empty string, trimmed; undefined for anything else */
const typedSecret = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

/** every call the page and the MCP server make, over one session: connect, model, status, Compare, exports, activation */
/** the preparation line's word on a work record that did not come. A hub that did not answer in time is said in a person's words, with
 *  what happens next: the record is asked again once both answers are in (QA review 0.3.1: the line showed the connector's text "not
 *  available on this broker (timeout) — it needs UNSaC with unsac.query.record" while UNS-as-Code was there, only busy)
 *  @param why  why the record did not come, as the work record tool says it */
export function recordStepDetail(why: string): string {
  return /did not answer .* in time/.test(why) ? 'not built yet: UNS-as-Code did not answer in time — asked again once both answers are in' : `not built: ${why}`;
}

/** the preparation line's word on a work record that came: its entries (or a site record's views) and, when UNS-as-Code calls it
 *  incomplete, what is missing and why (K1 night 3, 04.12.2026: "132 entries" while the walk had stopped after 60 s without the
 *  confirmations and orders — no hint on the screen) */
export function recordCountDetail(rec: Record<string, unknown>): string {
  const ne = Array.isArray(rec['entries']) ? rec['entries'].length : 0;
  const views = typeof rec['views'] === 'object' && rec['views'] !== null ? Object.keys(rec['views'] as object) : [];
  const base = ne > 0 || views.length === 0 ? `${ne.toLocaleString('en')} entries` : `views: ${views.join(', ')}`;
  if (rec['complete'] !== false) return base;
  const notes = Array.isArray(rec['notes']) ? rec['notes'].map(String) : [];
  const walk = notes.map((n) => /walk stopped after (\d+) ms(: the hub did not answer in time[^—]*)?\s*[—-]+\s*not complete:\s*(.+)$/.exec(n)).find((m) => m !== null);
  if (walk) return `${base} — not complete: ${walk[3]!.trim()} missing (${walk[2] !== undefined ? 'the plant\'s hub was busy, ' : ''}UNS-as-Code stopped after ${Math.round(Number(walk[1]) / 1000)} s)`;
  return notes.length > 0 ? `${base} — not complete: ${notes.join('; ')}` : `${base} — not complete (UNS-as-Code marked the record incomplete)`;
}

/** whether only a part of the broker is read so far: its scan still runs, or a stream was read from a sample. A source not seen in that part
 *  is "not seen" — that it sends nothing is said only of a broker read whole, or of a source asked for by name */
export const brokerReadInPart = (info: { scan?: { state: string } | undefined; partial?: readonly unknown[] | undefined } | undefined): boolean => info?.scan?.state === 'scanning' || (info?.partial?.length ?? 0) > 0;

/** The desktop app's functions behind the window and the MCP server: one connection, one session and one loaded model, and what both ask of
 *  them. `env` gives what differs between the app and a test (folders, dialogs, the Claude command) */
export function createHandlers(env: HandlerEnv = {}): Handlers {
  let fillHook: ((tool: string) => void) | undefined;
  let session: Session | undefined;
  let connected: Connector | undefined;
  let url = '';
  let sep: '.' | '/' = '.';
  let repo: { source: string; repo: ModelRepo } | undefined;
  let model: { model: Model; site: string } | undefined;
  // 0.2.21: the edition of the access key the connection used (display only)
  let edition: { name: string; until?: string } | undefined;
  let compareRun: CompareRun | undefined;
  // the questions once shown, per skill (stableQuestions)
  let shown: { model: unknown; site: string; byId: Map<string, CompareQuestion> } | undefined;
  // 0.2.21: a key activated this run that could not be stored (no keychain) — kept for this run only
  let activatedKey: string | undefined;
  // 0.2.21 (.69, 19.11.2026): which key the demo connection uses — the activation's, or a personal one typed for it (display only)
  let demoKey: { kind: 'activation' | 'personal' | 'shipped'; name?: string; until?: string } | undefined;
  /** the activation's key: this run's, else the stored one (when the keychain reads it); only while it is valid */
  async function activationKey(): Promise<string | undefined> {
    const enc = stored().activationKeyEnc;
    const k = activatedKey ?? (enc !== undefined && store !== undefined ? await openSecret(store.crypt, enc).catch(() => undefined) : undefined);
    return k !== undefined && (expiryMs(k) ?? 0) > Date.now() ? k : undefined;
  }
  const nameOf = (key: string): string | undefined => { try { const n = (JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')) as { name?: unknown }).name; return typeof n === 'string' ? n : undefined; } catch { return undefined; } };
  // 0.2.21 (owner 18.11.2026: "2 stunden laufzeit"): the demo session of an activated download — its key's end; ended once it passed
  let sessionEnd: number | undefined;
  let sessionTimer: ReturnType<typeof setTimeout> | undefined;
  let demoEnded = false;
  // audit 0.2.21 finding 3: a start in progress (between the check and the run) — a second one is refused
  let compareStarting = false;
  // owner 21.11.2026: „nach run both passiert lange nichts … das ist undurchsichtig“ — the preparation before the two sessions start, step
  // by step with its time (records loaded, work record built, exports pulled, historian, sessions prepared)
  type PrepStep = { text: string; startedAt: number; endedAt?: number; detail?: string };
  let prep: { startedAt: number; steps: PrepStep[]; done: boolean } | undefined;
  const step = (text: string): PrepStep => { const x: PrepStep = { text, startedAt: Date.now() }; if (prep !== undefined) { const last = prep.steps.at(-1); if (last !== undefined && last.endedAt === undefined) last.endedAt = x.startedAt; prep.steps.push(x); } return x; };
  // models at older release tags, for explaining a decision made under them
  const atRelease = new Map<string, Model>();
  const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  const obj = (v: unknown): JsonObject | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as JsonObject) : undefined);
  // the settings file as it is (secrets still encrypted). A change is read, made and written in one synchronous step after any
  // encryption, so two calls never write over each other; whatever the change does not touch is written back as it was — also a
  // secret this keychain cannot read now (finding 21)
  const store = env.settingsFile !== undefined && env.crypt !== undefined ? { file: env.settingsFile, crypt: env.crypt } : undefined;
  const stored = (): StoredSettings => (store ? readStored(store.file) : {});
  const update = (change: (s: StoredSettings) => void): boolean => {
    if (!store) return false;
    const s = readStored(store.file);
    change(s);
    try { writeStored(store.file, s); return true; } catch { return false; }
  };
  /** the keychain's text of a secret typed now; undefined when it cannot be stored (no keychain, or it failed) */
  const seal = async (plain: string): Promise<string | undefined> => (store ? sealSecret(store.crypt, plain).catch(() => undefined) : undefined);
  /** the saved connection the page names (the demo by its name): its kind, URL and stored secrets */
  const entryOf = (s: StoredSettings, name: string | undefined): StoredConnect | undefined => {
    if (name === undefined) return undefined;
    if (name === DEMO_CONNECTION.name) return { ...DEFAULT_CONNECT, ...(s.demoAccessKeyEnc !== undefined ? { accessKeyEnc: s.demoAccessKeyEnc } : {}) };
    return s.connections?.find((c) => c.name === name)?.connect;
  };
  /** finding 6: the stored password / access key for the fields the page left empty — only from the connection it names, only for
   *  the kind and URL that connection was saved with; { message } when one is stored but the keychain cannot read it */
  async function storedSecrets(req: ConnectRequest): Promise<{ password?: string; accessKey?: string } | { message: string }> {
    const e = entryOf(stored(), req.stored);
    if (!store || e === undefined || !sameBroker(e, req)) return {};
    const out: { password?: string; accessKey?: string } = {};
    for (const [field, enc, what] of [['password', e.passwordEnc, 'password'], ['accessKey', e.accessKeyEnc, 'access key']] as const) {
      if (req[field] !== undefined || enc === undefined) continue;
      const plain = await openSecret(store.crypt, enc);
      if (plain === undefined) return { message: `the stored ${what} of “${req.stored}” cannot be read: the keychain is not available — enter it in the form` };
      out[field] = plain;
    }
    return out;
  }
  /** finding 3: the token for a model source — a typed one only over https (to the source's origin), the stored one only for the
   *  origin it was given for; { message } for a typed token the source would carry as plain text */
  const tokenOriginOf = (m: NonNullable<StoredSettings['model']>): string | undefined => m.tokenOrigin ?? httpsOrigin(m.source);
  async function tokenFor(source: string, typed: string | undefined, useStored: boolean): Promise<{ token?: string; tokenOrigin?: string } | { message: string }> {
    if (parseModelSource(source).kind === 'folder') return {};
    if (urlHasLogin(source)) return { message: TOKEN_IN_URL };
    const origin = httpsOrigin(source);
    if (typed !== undefined) {
      return origin !== undefined ? { token: typed, tokenOrigin: origin } : { message: `a token is sent over https only — ${source.trim()} would carry it as plain text` };
    }
    const m = stored().model;
    if (!useStored || !store || origin === undefined || m?.tokenEnc === undefined || tokenOriginOf(m) !== origin) return {};
    const token = await openSecret(store.crypt, m.tokenEnc);
    return token !== undefined ? { token, tokenOrigin: origin } : {};
  }
  // a folder is opened as it is; a URL is cloned (first time) or fetched into the cache
  async function repoOf(source: string, auth: { token?: string; tokenOrigin?: string }): Promise<{ repo: ModelRepo; ref?: string; offline?: string }> {
    const src = parseModelSource(source);
    if (src.kind === 'folder') return { repo: openRepo(src.dir, { localFirst: true }) };   // 0.2.0 F1
    // 0.2.24: the model of the UNSaC on the broker (no clone, no history) — read once the connection
    // stands (the start connects and opens the model at the same time)
    if (src.kind === 'broker') return { repo: brokerRepo(await brokerAsk()), ref: BROKER_STATE };
    if (env.cacheDir === undefined) throw new Error('this build reads local folders only');
    // tokenOrigin: Captain B (model-git sends the token to this origin only, only over https)
    const opts: Parameters<typeof fetchRemote>[2] & { tokenOrigin?: string } = auth.token !== undefined ? { token: auth.token, tokenOrigin: auth.tokenOrigin } : {};
    await env.netRoute?.(source);
    const r = await (env.fetchModel ?? fetchRemote)(src, env.cacheDir, opts);
    return { repo: openRepo(r.dir), ...(src.ref !== undefined ? { ref: src.ref } : {}), ...(r.offline ? { offline: `${r.offline.reason}: ${r.offline.message}` } : {}) };
  }
  // the model query of the live connection: a connection that is still being made (none yet, or its queries not ready: "not connected")
  // is waited for up to BROKER_WAIT_MS — the start connects and opens the model at the same time
  async function brokerAsk(): Promise<ModelAsk> {
    const notYet = (r: unknown) => typeof r === 'object' && r !== null && (r as { unavailable?: unknown }).unavailable === 'not connected';
    const ask: ModelAsk = async (req) => {
      for (let waited = 0; ; waited += 500) {
        const c = connected;
        const r = c?.queryModel !== undefined ? await c.queryModel(req) : { unavailable: 'not connected' };
        if (!notYet(r) || waited >= BROKER_WAIT_MS) return notYet(r) ? { unavailable: 'not connected — the model comes from UNS-as-Code over the broker: connect first' } : r;
        await new Promise((res) => setTimeout(res, 500));
      }
    };
    return ask;
  }
  async function versionOf(r: ModelRepo, name: string): Promise<ReleaseTag | undefined> {
    return (await r.tags()).find((t) => t.name === name) ?? (await r.branch(name));
  }
  let offline: { model: { model: Model; site: string }; session: Session } | undefined;
  let heroPick: { model: { model: Model; site: string }; id: string; live: boolean } | undefined;
  // 0.7.2-j J5c: a record's versions, asked once per record and connection for 30 s (the source panel redraws every second)
  const historyCache = new Map<string, { at: number; conn: Connector; out: Awaited<ReturnType<ExplorerApi['recordHistory']>> }>();
  // 0.2.18 R0218-MAPPINGS-FAST: the part of mappings() that comes from the model alone, kept per model and site
  let mappingsOf: { model: Model; site: string; sources: ReturnType<typeof mappingIndex>; coverage: ReturnType<typeof coverage>; props: Record<string, { name: string; role?: string }[]> } | undefined;
  // the gaps read every record and topic, so one computation is shared by all who ask while it runs and kept for a while after. It belongs to
  // the session, connection, model and site it was made for: after a reconnect or another model it answers nobody
  let gapsRun: { p: Promise<Gap[]>; doneAt: number | undefined; session: Session | undefined; conn: Connector | undefined; model: Model | undefined; site: string | undefined } | undefined;
  /** the model gaps, not older than keepMs: Gaps shows them fresh, Claude's tools ask often and take older ones */
  function gapsWithin(keepMs: number): Promise<Gap[]> {
    const cur = session?.model();
    const g = gapsRun;
    if (g !== undefined && g.session === session && g.conn === connected && g.model === cur?.model && g.site === cur?.site && (g.doneAt === undefined || Date.now() - g.doneAt < keepMs)) return g.p;
    const run: NonNullable<typeof gapsRun> = { p: computeGaps(), doneAt: undefined, session, conn: connected, model: cur?.model, site: cur?.site };
    gapsRun = run;
    run.p.then(() => { run.doneAt = Date.now(); }, () => { if (gapsRun === run) gapsRun = undefined; });
    return run.p;
  }
  const gapsForTools = (): Promise<Gap[]> => gapsWithin(GAPS_KEEP_MS);
  async function computeGaps(): Promise<Gap[]> {
    const cur = session?.model();
    const index = session?.records();
    if (session === undefined || cur === undefined || index === undefined) return [];
    // 0.2.13 UX-G2: when the scan is done, every IT source the scan did not see is asked for by its subject filter (once per model) —
    // a small kind between the sample points is read, and "sends nothing" is said only for what the broker was asked for
    const info = connected?.info();
    const asked = info?.scan?.state === 'done' ? await session.completeSources() : undefined;
    // 0.3.0 (QA journey on rc1, ~285 k topics: stalls up to 3 s while Compare prepared — the gaps are made for the tools then): the topics
    // read once, in steps with the event loop let through, for both the observed topics and the programs that ran
    const topics: ObservedTopic[] = [];
    // the programs that ran: the values of every topic whose attribute is program_ref (a property or an attribute moved away)
    const programs: string[] = [];
    let tn = 0;
    await session.settleTopics?.();
    for (const t of session.topics()) {
      if (++tn % 5000 === 0) await new Promise<void>((r) => setImmediate(r));
      const r = t.resolution;
      if (r === undefined) continue;
      const o: ObservedTopic = { topic: t.topic, resolution: r };
      if (t.last?.ok) o.lastValue = t.last.value;
      const at = t.samples.at(-1)?.receivedAt;
      if (at !== undefined) o.at = at;
      topics.push(o);
      const attr = r.kind === 'property' ? r.property.name : r.kind === 'moved' ? r.attribute : undefined;
      if (attr !== 'program_ref') continue;
      for (const x of t.samples) { const v = x.value; const inner = v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v ? v['value'] : v; if (typeof inner === 'string') programs.push(inner); }
    }
    // the gaps over ~200 k records took 4 s in one go — the event loop is let through between the steps
    await new Promise<void>((r) => setImmediate(r));
    const partial = partialBySource();
    // machine references (contract edges to element_id, else Link fields of the same name) whose value resolves to no instance: unresolved
    // 0.3.0 (QA journey on rc2: a 1.3 s stall right after the work record, when the gaps are made for the tools): every step lets the
    // event loop through — the records' machine names, the index's lists the record gaps follow (made ahead), the passes over the topics
    const broken = await brokenJoinsAsync(session);
    await new Promise<void>((r) => setImmediate(r));
    // one line per machine name the model does not know, the most frequent first, with the sources that carry it
    const byName = new Map<string, { count: number; sources: Set<string> }>();
    for (const b of broken) { const e = byName.get(b.value) ?? { count: 0, sources: new Set<string>() }; e.count += b.count; e.sources.add(`${b.sourceId}.${b.field}`); byName.set(b.value, e); }
    const names = [...byName].sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1));
    const joins: Gap[] = names.length === 0 ? [] : [{
      kind: 'join-broken', severity: 'break', title: `${names.length} machine names in the business records are unresolved — no element_id of the model (${broken.reduce((n, b) => n + b.count, 0).toLocaleString('en')} records, joined nowhere)`,
      evidence: [`git ${cur.model.tag.name} instances (element_id = codes of the partOf chain), codes, machine-identity map (erpMachineRef, aliases); the deciding field of each record: an edge to element_id, else a Link value`, `broker records (${index.all().length})`],
      items: names.map(([n, e]) => `${n}: ${e.count} records — ${[...e.sources].sort().join(', ')}`),
    }];
    const checked = asked === undefined ? undefined : Object.fromEntries(Object.entries(asked).map(([k, v]) => [k, v.now]));
    // 0.3.0 (QA compare runs, profiled: 4–6 s in one go over ~250 k records while Compare answered): the record gaps let the event loop through
    await warmFollow(session);
    const rgaps = await recordGapsAsync({ model: cur.model, site: cur.site, index, programs, partial });
    return [...await modelGapsAsync({ model: cur.model, site: cur.site, topics, connectedUrl: url, partial: brokerReadInPart(info), ...(checked ? { checked } : {}) }), ...rgaps, ...joins];
  }
  // the kinds the connector read only in part (a big hub: the newest share), by the source their records resolve to
  function partialBySource(): Record<string, { read: number; total: number }> {
    const partial: Record<string, { read: number; total: number }> = {};
    if (!session) return partial;
    // the topics once, not a copy of every topic per partly read kind (QA compare runs: ~270 k topics, seconds)
    const ts = session.topics();
    for (const p of connected?.info().partial ?? []) {
      // the topics are sorted: the kind's topics are one stretch of them, found by a binary search (run 4, profiled: a scan of ~180 k
      // topics per partly read kind held the app 1.0–1.3 s)
      const pre = p.kind + '.';
      let lo = 0, hi = ts.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m]!.topic < pre) lo = m + 1; else hi = m; }
      let t: (typeof ts)[number] | undefined;
      for (let i = lo; i < ts.length && ts[i]!.topic.startsWith(pre); i++) if (ts[i]!.resolution?.kind === 'record') { t = ts[i]; break; }
      if (t?.resolution?.kind !== 'record') continue;
      const e = partial[t.resolution.source.sourceId] ?? { read: 0, total: 0 };
      e.read += p.read; e.total += p.subjects;
      partial[t.resolution.source.sourceId] = e;
    }
    return partial;
  }
  // the model without a broker: an empty session, made once per model in use
  function offlineSession(): Session | undefined {
    if (!model) return undefined;
    if (offline?.model !== model) {
      const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
      s.setModel(model.model, model.site);
      offline = { model, session: s };
    }
    return offline.session;
  }
  // 0.2.19 (18.11.2026, owner: the MCP server open while the app runs): the context of the app's session and model — the broker
  // connection of the app (never one of its own), or the model alone without a broker; made again when the session or the model changes
  let modelSource = '';
  let mcpCtx: { session: Session; model: { model: Model; site: string }; ctx: UnsContext } | undefined;
  let warmed: UnsContext | undefined;
  /** 0.2.22: the MCP context's fill (index first, else the window) for the app's own views — at most 5 s waited */
  async function loadFirst(tool: string, args: Record<string, unknown>): Promise<void> {
    if (session === undefined) return;
    const c = mcpContext();
    if (c?.fill === undefined) return;
    await Promise.race([c.fill(tool, args).catch(() => []), new Promise((r) => setTimeout(r, 5000))]);
  }
  function mcpContext(): UnsContext | undefined {
    const s = session ?? offlineSession();
    if (s === undefined || model === undefined) return undefined;
    if (mcpCtx?.session === s && mcpCtx.model === model) return mcpCtx.ctx;
    const m = model.model, standard = m.standard?.json['version'];
    const conn = s === session ? connected : undefined;
    const history: HistoryPort | undefined = conn?.historyOf !== undefined ? async (subject) => (await conn.historyOf!(subject)) ?? [] : undefined;
    const loading = conn !== undefined ? () => { const sc = conn.info().scan; return sc === undefined ? undefined : sc.state === 'done' ? { state: 'done' as const } : { state: 'scanning' as const, done: sc.done, streams: sc.streams }; } : undefined;
    const fill: FillPort | undefined = conn !== undefined ? { record: async (sourceId, id) => s.loadRecords([{ sourceId, id }]), source: async (sourceId, o) => s.loadSource(sourceId, o), indexed: async (n, v) => s.loadIndexed(n, v) } : undefined;
    // 0.2.21 F10: the model's git history — the limits in force at a time
    const r0 = repo?.repo;
    const modelHistory = r0?.history !== undefined ? (path: string, max: number) => r0.history!(m.tag.name, path, max) : undefined;
    // 0.2.22 F22 (owner 20.11.: window figures summed in UNSaC central): the window query over the live connection
    const window = conn?.queryWindow !== undefined ? (req: Record<string, unknown>) => conn.queryWindow!(req) : undefined;
    // 0.2.22 F23: a machine's signals over a window from UNSaC (unsac.query.signals)
    const signals = conn?.querySignals !== undefined ? (req: Record<string, unknown>) => conn.querySignals!(req) : undefined;
    // 0.2.22 context layer: UNSaC's work record query (ISA-95 Work Record)
    const record = conn?.queryRecord !== undefined ? (req: Record<string, unknown>) => conn.queryRecord!(req) : undefined;
    const ctx = createUnsContext(s, { branch: m.tag.name, commit: m.tag.commit.slice(0, 7), standard: typeof standard === 'string' ? standard : '' },
      { ...(history !== undefined ? { history } : {}), ...(loading !== undefined ? { loading } : {}), ...(fill !== undefined ? { fill } : {}), ...(modelHistory !== undefined ? { modelHistory } : {}), ...(window !== undefined ? { window } : {}), ...(signals !== undefined ? { signals } : {}), ...(record !== undefined ? { record } : {}), ...(s === session ? { gaps: () => gapsForTools() } : {}) });
    mcpCtx = { session: s, model, ctx };
    return ctx;
  }
  // 0.2.19 (18.11.2026, owner: "an/aus — vom user wählbar"): the plant context for Claude switched off — every tool (the host and "try a
  // tool") answers so; the host stays up, so Claude needs no reconnect. Kept in the settings (mcp.contextOn), on by default
  // owner 22.11.2026: no plant-context switch in the app any more — the context is on at every start (a switch-off from before is dropped);
  // only the Claude Desktop way "one after the other" turns it off for its step 1 and on again
  let contextOff = false;
  if (stored().claudeContextOff === true) update((st) => { delete st.claudeContextOff; });
  const contextAt: ContextAt = () => (contextOff ? 'off' : mcpContext());
  const mcpVersion = env.appVersion ?? '0';
  const skillGuide = (): string | undefined => skillGuideOf(claudeDirOf(env));
  let unsavedMcp: McpSettings | undefined;   // without a settings file (smoke test): the setting for this run only
  const mcpConfig = (): McpSettings => stored().mcp ?? unsavedMcp ?? { enabled: true, port: env.mcp?.defaultPort ?? 0 };
  let mcpHost: McpHost | undefined;
  let mcpError: string | undefined;
  let mcpCalls: McpCall[] = [];
  let mcpRestart: Promise<void> = Promise.resolve();
  function restartMcp(): Promise<void> {
    mcpRestart = mcpRestart.then(async () => {
      if (mcpHost !== undefined) { mcpCalls = mcpHost.calls(); await mcpHost.close().catch(() => undefined); mcpHost = undefined; }
      mcpError = undefined;
      const c = mcpConfig();
      if (env.mcp === undefined || !c.enabled) return;
      try { mcpHost = await env.mcp.start({ context: contextAt, port: c.port, version: mcpVersion, ...(skillGuide() !== undefined ? { guide: skillGuide()! } : {}) }); } catch (e) { mcpError = (e as Error).message; }
    });
    return mcpRestart;
  }
  if (env.mcp !== undefined) void restartMcp();
  async function mcpStatus(): Promise<McpStatus> {
    await mcpRestart;
    const c = mcpConfig();
    const out: McpStatus = { available: env.mcp !== undefined, enabled: c.enabled, running: mcpHost !== undefined, port: mcpHost?.port ?? c.port, contextOn: !contextOff, calls: mcpHost?.calls() ?? mcpCalls };
    if (env.mcp === undefined) out.error = 'the MCP server runs in the desktop app only';
    else if (mcpError !== undefined) out.error = mcpError;
    if (model !== undefined) out.model = { source: modelSource, ref: model.model.tag.name, commit: model.model.tag.commit.slice(0, 7), site: model.site };
    if (session !== undefined) out.broker = url;
    return out;
  }
  /** the demo session's key has ended: say so, close the connection (the broker closes it too) */
  async function endSession(): Promise<void> {
    if (sessionEnd === undefined) return;
    demoEnded = true;
    await disconnect();
  }
  async function disconnect(): Promise<void> {
    const s = session;
    session = undefined;
    connected = undefined;
    url = '';
    edition = undefined;
    demoKey = undefined;
    sessionEnd = undefined;
    if (sessionTimer !== undefined) { clearTimeout(sessionTimer); sessionTimer = undefined; }
    if (s !== undefined) await s.stop();
  }
  // counts the connect calls: two that overlap both pass disconnect() while nothing is open yet, so the one that is not the newest when its
  // start returns must stop its own session instead of overwriting the newer one
  let connectSeq = 0;
  const self: Handlers = {
    async connect(raw: ConnectRequest): Promise<ConnectResult> {
      const mine = ++connectSeq;
      const req = connectRequest(raw);
      if (req === undefined) return { ok: false, reason: 'other', message: 'a connection needs a broker kind and a URL' };
      if (urlHasLogin(req.url)) return { ok: false, reason: 'other', message: LOGIN_IN_URL };
      // 0.2.21 (.69, 19.11.2026: an old personal key kept in the profile beat the 2-hour key): in a download with an activation the demo
      // broker uses the activation's key — a personal key only when typed for this connection, never a stored one silently
      const actDemo = isDemo(req.url) && req.kind === 'nats' && req.credsFile === undefined && activationOf(env.defaultsFile) !== undefined;
      // no key yet (the activation window was closed) or its 2 hours are over: Connect gets one first, as the reconnect does — the broker
      // would only refuse the connection
      if (actDemo && req.accessKey === undefined && await activationKey() === undefined) {
        const a = await self.activate({});
        if (!a.ok) return { ok: false, reason: 'auth', message: a.message };
      }
      // finding 6: a stored secret comes from the main process, never from the page
      const secrets = actDemo ? {} : await storedSecrets(req);
      if ('message' in secrets) return { ok: false, reason: 'auth', message: secrets.message };
      await disconnect();
      // one connector instance per connection: close() is final (UX-P3 review)
      const connector: Connector = env.connectorFor?.(req.kind) ?? (req.kind === 'mqtt' ? createMqttConnector() : req.kind === 'kafka' ? createKafkaConnector() : createNatsConnector());
      const separator = req.kind === 'mqtt' ? '/' : '.';
      // 0.2.0 A1: with a schema registry, Avro first (Confluent wire format), then JSON
      const s = createSession({ connector, decoders: req.registryUrl ? [createAvroDecoder({ registry: req.registryUrl }), jsonDecoder] : [jsonDecoder], separator });
      const opts: ConnectOptions = { url: req.url };
      await env.netRoute?.(req.url);
      const password = req.password ?? secrets.password;
      const demoFallback = isDemo(req.url) && req.kind === 'nats' && req.credsFile === undefined;
      const accessKey = req.accessKey ?? (actDemo ? await activationKey() : demoFallback ? longestKey([secrets.accessKey, activatedKey, shippedDemoKey(env.defaultsFile)]) : secrets.accessKey);
      if (req.user !== undefined) opts.user = req.user;
      if (password !== undefined) opts.password = password;
      if (req.credsFile !== undefined) opts.credsFile = req.credsFile;
      if (accessKey !== undefined) opts.accessKey = accessKey;
      if (req.caFile !== undefined) opts.caFile = req.caFile;
      try {
        await s.start(opts);
      } catch (e) {
        // 0.2.20-rc5 (owner 18.11.2026: "sagen, dass der broker zu ist"): the demo at its connection cap is said in plain words
        if (e instanceof ConnectError && e.reason === 'full' && isDemo(req.url)) return { ok: false, reason: 'full', message: 'The demo broker is full right now — please try again later.' };
        // 0.3.1 update: a websocket that fails says only "connection closed" — the same host asked over Node's fetch names the reason
        if (e instanceof ConnectError && /^wss?:/.test(req.url) && e.reason === 'other') {
          const why = await fetch(req.url.replace(/^ws/, 'http'), { method: 'HEAD', signal: AbortSignal.timeout(8000) }).then(() => undefined, (x: unknown) => netReason(x));
          return { ok: false, reason: e.reason, message: why === undefined ? e.message : `${e.message} (${why})` };
        }
        if (e instanceof ConnectError) return { ok: false, reason: e.reason, message: e.message };
        return { ok: false, reason: 'other', message: (e as Error).message };
      }
      if (mine !== connectSeq) { await s.stop().catch(() => undefined); return { ok: false, reason: 'other', message: 'a newer connection was started' }; }
      if (model !== undefined) s.setModel(model.model, model.site);
      session = s;
      connected = connector;
      url = req.url;
      edition = req.kind === 'nats' ? editionOf(accessKey) : undefined;
      demoKey = !demoFallback || accessKey === undefined ? undefined
        : actDemo && req.accessKey === undefined ? { kind: 'activation', ...(expiryMs(accessKey) !== undefined ? { until: new Date(expiryMs(accessKey)!).toISOString() } : {}) }
        : { kind: req.accessKey === undefined && accessKey === shippedDemoKey(env.defaultsFile) ? 'shipped' : 'personal', ...(nameOf(accessKey) !== undefined ? { name: nameOf(accessKey)! } : {}), ...(expiryOf(accessKey) !== undefined ? { until: expiryOf(accessKey)! } : {}) };
      // an activated download's key holds a 2-hour session: the badge names the demo's end the issuer gave (LAN test 19.11.)
      const demoEnd = stored().demoEnd;
      if (edition !== undefined && demoFallback && activationOf(env.defaultsFile) !== undefined && demoEnd !== undefined) edition = { ...edition, until: demoEnd };
      // an activated download's demo session ends with its key: said, and the connection closed — never a silent reconnect
      demoEnded = false;
      if (actDemo && req.accessKey === undefined) {
        sessionEnd = expiryMs(accessKey);
        if (sessionEnd !== undefined) { sessionTimer = setTimeout(() => { void endSession(); }, Math.max(0, sessionEnd - Date.now())); sessionTimer.unref?.(); }
      }
      // 0.2.3 UX-AK2: a key typed for the demo is kept for the demo (the form always opens on it); other brokers live in the saved
      // connections. Finding 21: when it cannot be stored, what is stored stays.
      if (isDemo(req.url) && req.accessKey !== undefined) {
        const enc = await seal(req.accessKey);
        if (enc !== undefined) update((st) => { st.demoAccessKeyEnc = enc; });
      }
      sep = separator;
      return { ok: true, url };
    },
    disconnect,
    async topics(expanded: string[], platform = false) {
      if (!session) return [];
      const rows = topicRows(session, sep, new Set(expanded), Date.now());
      // unsac is the platform's own traffic, not the UNS: hidden unless asked for (the session still reads it, e.g. for receipts)
      return platform ? rows : rows.filter((r) => r.key !== 'unsac' && !r.key.startsWith('unsac' + sep));
    },
    async status() {
      // 0.2.0 L1: what the broker connection does now (reconnecting after the broker cut it, with why)
      const link = connected?.info().link;
      // 0.2.7 UX-SC1: connected first, then the scan of what the broker holds — its progress for the Topics tab
      const scan = connected?.info().scan;
      // 0.2.13 UX-G2: once the scan is done, the sources it did not see are asked for in the background (Follow and the Model Explorer
      // get them too, not only Gaps); asked once per model
      if (scan?.state === 'done' && model !== undefined) void session?.completeSources().catch(() => undefined);
      // 0.2.21 F12: then the IT sources for Claude, once per context (the first questions find them loaded)
      if (scan?.state === 'done' && model !== undefined) { const c = mcpContext(); if (c !== undefined && c !== warmed) { warmed = c; void c.warm?.().catch(() => undefined); } }
      if (sessionEnd !== undefined && Date.now() >= sessionEnd) await endSession();
      const st = { ...(demoEnded ? { demoSession: { ended: true } } : {}), connected: session !== undefined, url, topics: session?.topicCount() ?? 0, messages: session?.tree.root.total ?? 0, ...(link ? { link } : {}), ...(scan ? { scan } : {}), ...(edition ? { edition } : {}), ...(demoKey ? { demoKey } : {}), ...(connected?.info().index ? { index: connected.info().index } : {}) };
      if (!model) return st;
      // the documented compact models of the git (no profiles): named, never a problem
      const models = (model.model.models ?? []).map((x) => ({ path: x.path, modelId: x.modelId, ...(typeof x.json['displayName'] === 'string' ? { name: x.json['displayName'] } : {}) }));
      return { ...st, model: { tag: model.model.tag.name, commit: model.model.tag.commit, site: model.site, ...(model.model.tag.git ? { git: model.model.tag.git } : {}), ...(modelSource !== undefined ? { source: modelSource } : {}), ...(model.model.compat ? { compat: model.model.compat } : {}), models } };
    },
    async dismissWhatsNew(version: string) { if (typeof version === 'string') update((s) => { s.whatsNewSeen = version; }); },
    // 0.2.21: the first start of a download with an activation — a personal key for this installation, from the first endpoint that answers
    async activate(o: { email?: string; consent?: boolean } = {}): Promise<{ ok: true; until?: string } | { ok: false; message: string }> {
      const act = activationOf(env.defaultsFile);
      if (act === undefined) return { ok: false, message: 'this download has no activation' };
      let install = stored().installId;
      if (install === undefined) { install = uuid4(); const id = install; update((s) => { s.installId = id; }); }
      const body: Record<string, unknown> = { code: act.code, install, app: env.appVersion ?? '0', os: process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux' };
      const email = typeof o?.email === 'string' ? o.email.trim() : '';
      // the e-mail only with consent (updates and demo notices, no sales)
      // consentVersion: which consent text was shown (the issuer keeps it as the proof, with the time and the install)
      if (o?.consent === true && EMAIL.test(email)) { body['email'] = email; body['consent'] = true; body['consentVersion'] = CONSENT_VERSION; }
      const f = env.fetcher ?? fetch;
      let last = 'The key service cannot be reached right now — check the internet connection and try again.';
      for (const url of act.endpoints) {
        if (!issuerAllowed(url)) continue;
        await env.netRoute?.(url);
        let res: Response;
        // 0.3.2 (owner's laptop: "cannot be reached" while Windows reached the service): the reason goes into the message
        try { res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) }); } catch (e) { last = `The key service cannot be reached right now (${netReason(e)}) — check the internet connection and try again.`; continue; }
        const j = await res.json().catch(() => ({})) as { key?: unknown; until?: unknown; retryAfter?: unknown };
        if (res.status === 200 && typeof j.key === 'string' && j.key.split('.').length === 3) {
          const enc = await seal(j.key);
          const demoEnd = typeof (j as { demoUntil?: unknown }).demoUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test((j as { demoUntil: string }).demoUntil) ? (j as { demoUntil: string }).demoUntil : undefined;
          activatedKey = j.key;
          update((s) => { if (enc !== undefined) s.activationKeyEnc = enc; s.activated = true; if (demoEnd !== undefined) s.demoEnd = demoEnd; });
          return { ok: true, ...(typeof j.until === 'string' ? { until: j.until } : {}) };
        }
        // opt-81 19.11.: 403 "revoked" — the demo's administrator blocked this installation; 400 — the request was not understood
        if (res.status === 403 && (j as { error?: unknown }).error === 'revoked') return { ok: false, message: 'This installation was blocked by the demo\'s administrator — ask the person who gave you the download.' };
        if (res.status === 403) return { ok: false, message: 'The activation code of this download is no longer valid — get the current download.' };
        if (res.status === 400) return { ok: false, message: 'The key service could not read the request — update the Explorer to the current download.' };
        if (res.status === 410) return { ok: false, message: 'The demo has ended — the demo broker no longer gives keys.' };
        if (res.status === 429) { const m = Math.max(1, Math.ceil((typeof j.retryAfter === 'number' ? j.retryAfter : 600) / 60)); return { ok: false, message: `Too many activations from this network right now — try again in ${m} minutes.` }; }
        last = `The key service answered ${res.status} — try again later.`;
      }
      return { ok: false, message: last };
    },
    async demoReconnect(): Promise<{ ok: true } | { ok: false; message: string }> {
      const a = await self.activate({});
      if (!a.ok) return a;
      const c = await self.connect({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: DEMO_CONNECTION.name });
      return c.ok ? { ok: true } : { ok: false, message: c.message };
    },
    // 0.2.21 (.69, 19.11.2026): "Use the demo activation" — the key kept for the demo is dropped; the activation's key is used from now on
    async useDemoActivation(): Promise<{ ok: true; needed: boolean } | { ok: false; message: string }> {
      if (activationOf(env.defaultsFile) === undefined) return { ok: false, message: 'this download has no activation' };
      if (!update((s) => { delete s.demoAccessKeyEnc; }) && store) return { ok: false, message: 'the settings file cannot be written' };
      return { ok: true, needed: (await activationKey()) === undefined };
    },
    async dismissDemoNotice(day: string) { if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) update((s) => { s.demoNoticeSeen = day; }); },
    // 0.2.0 U1: one question to GitHub's latest release, unless switched off; never throws
    async update() {
      const off = stored().updateCheck === false;
      if (off || env.appVersion === undefined) return { off, available: undefined };
      await env.netRoute?.(LATEST_API);
      return { off, available: await checkUpdate(env.appVersion, env.fetcher) };
    },
    async setUpdateCheck(on: boolean) { update((s) => { if (on === false) s.updateCheck = false; else delete s.updateCheck; }); },
    // 0.2.0 C1: several named broker connections; a name that exists is replaced in place
    async saveConnection(name: string, raw: ConnectRequest) {
      const n = typeof name === 'string' ? name.trim() : '';
      if (n === '') return { ok: false as const, message: 'give the connection a name' };
      const connect = connectRequest(raw);
      if (connect === undefined || connect.url === '') return { ok: false as const, message: 'a connection needs a URL' };
      if (urlHasLogin(connect.url)) return { ok: false as const, message: LOGIN_IN_URL };
      // each secret: a typed one is stored (encrypted); an empty field keeps the stored one of the connection the page names (finding
      // 6: only for the same kind and URL); neither forgets it. Finding 21: a typed one that cannot be stored leaves the stored one.
      // the text typed for each stored field, and its keychain text (undefined: not storable now)
      const typedFor: Record<'passwordEnc' | 'accessKeyEnc', string | undefined> = { passwordEnc: connect.password, accessKeyEnc: connect.accessKey };
      const sealed: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(typedFor)) if (v !== undefined) sealed[k] = await seal(v);
      const notStored = Object.entries(typedFor).some(([k, v]) => v !== undefined && sealed[k] === undefined);
      const secret = (s: StoredSettings, k: 'passwordEnc' | 'accessKeyEnc'): string | undefined => {
        const from = entryOf(s, connect.stored);
        const kept = from !== undefined && sameBroker(from, connect) ? from[k] : undefined;
        return typedFor[k] !== undefined ? sealed[k] ?? kept : kept;
      };
      // owner 28.10.2026 ("ich kann den token nicht speichern"): Save under the demo's name keeps its key; the demo's URL is fixed, it
      // is never written as a saved connection — finding 6: and a key with another URL is never kept as the demo's
      if (n === DEMO_CONNECTION.name) {
        if (!isDemo(connect.url)) return { ok: false as const, message: `“${n}” is the built-in demo at ${DEFAULT_CONNECT.url} — save this broker under another name` };
        if (!update((s) => { const k = secret(s, 'accessKeyEnc'); if (k !== undefined) s.demoAccessKeyEnc = k; else delete s.demoAccessKeyEnc; }) && store) return { ok: false as const, message: 'the settings file cannot be written' };
        return { ok: true as const, ...(notStored ? { secretsStored: false as const } : {}) };
      }
      const written = update((s) => {
        const c: StoredConnect = { kind: connect.kind, url: connect.url };
        if (connect.user !== undefined) c.user = connect.user;
        const passwordEnc = secret(s, 'passwordEnc');
        if (passwordEnc !== undefined) c.passwordEnc = passwordEnc;
        if (connect.credsFile !== undefined) c.credsFile = connect.credsFile;
        if (connect.caFile !== undefined) c.caFile = connect.caFile;
        if (connect.registryUrl !== undefined) c.registryUrl = connect.registryUrl;
        const accessKeyEnc = secret(s, 'accessKeyEnc');
        if (accessKeyEnc !== undefined) c.accessKeyEnc = accessKeyEnc;
        const list = [...(s.connections ?? [])];
        const i = list.findIndex((x) => x.name === n);
        if (i >= 0) list[i] = { name: n, connect: c }; else list.push({ name: n, connect: c });
        s.connections = list;
      });
      if (!written && store) return { ok: false as const, message: 'the settings file cannot be written' };
      return { ok: true as const, ...(notStored ? { secretsStored: false as const } : {}) };
    },
    async deleteConnection(name: string) {
      if (stored().connections?.some((c) => c.name === name)) update((s) => { s.connections = (s.connections ?? []).filter((c) => c.name !== name); });
    },
    // finding 6: what the page may know — never a secret, only whether one is stored (and for which origin a token is)
    async settings(): Promise<PublicSettings> {
      const saved = stored();
      const keychain = store !== undefined && await store.crypt.available().catch(() => false);
      const publicConnect = (c: StoredConnect): PublicConnect => {
        // finding 17: an old saved URL with a login in it is shown without it
        const o: PublicConnect = { kind: c.kind, url: stripLogin(c.url) };
        if (c.user !== undefined) o.user = c.user;
        if (c.credsFile !== undefined) o.credsFile = c.credsFile;
        if (c.caFile !== undefined) o.caFile = c.caFile;
        if (c.registryUrl !== undefined) o.registryUrl = c.registryUrl;
        if (c.passwordEnc !== undefined) o.hasPassword = true;
        if (c.accessKeyEnc !== undefined) o.hasAccessKey = true;
        return o;
      };
      const shipped = shippedDemoKey(env.defaultsFile) ?? activatedKey;
      const activation = activationOf(env.defaultsFile);
      const actKey = activation !== undefined ? await activationKey() : undefined;
      const demo: PublicConnect = { ...DEFAULT_CONNECT, ...((activation !== undefined ? actKey !== undefined : saved.demoAccessKeyEnc !== undefined || shipped !== undefined) ? { hasAccessKey: true as const } : {}) };
      // 0.2.21: the day the demo's key ends — the stored one (when the keychain reads it), else the shipped one
      const storedDemo = saved.demoAccessKeyEnc !== undefined && keychain && store !== undefined ? await openSecret(store.crypt, saved.demoAccessKeyEnc).catch(() => undefined) : undefined;
      // an activated download: its key holds a 2-hour session; the demo's end is what the issuer named
      const sessionKey = actKey;
      const demoUntil = activation !== undefined ? saved.demoEnd ?? expiryOf(actKey) : expiryOf(longestKey([storedDemo, shipped]));
      // 0.2.24: the model saved as the old default (the public git on GitHub) is now the model of UNS-as-Code over the broker — unless
      // a token was saved with it: that person reads the git with their own access, on purpose
      const m = saved.model !== undefined && saved.model.tokenEnc === undefined && isOldDefault(saved.model.source) ? { source: DEFAULT_MODEL.source, ref: DEFAULT_MODEL.ref, ...(saved.model.site !== undefined ? { site: saved.model.site } : {}) } : saved.model;
      const origin = m !== undefined && m.tokenEnc !== undefined ? tokenOriginOf(m) : undefined;
      const model: PublicSettings['model'] = m !== undefined
        ? { source: /^https?:\/\//i.test(m.source) ? stripLogin(m.source) : m.source, ...(m.ref !== undefined ? { ref: m.ref } : {}), ...(m.site !== undefined ? { site: m.site } : {}), ...(origin !== undefined ? { hasToken: true as const, tokenOrigin: origin } : {}) }
        : (env.defaultsFile !== undefined ? defaultsFrom(env.defaultsFile) : undefined) ?? { ...DEFAULT_MODEL };
      return {
        ...(saved.whatsNewSeen !== undefined ? { whatsNewSeen: saved.whatsNewSeen } : {}),
        ...(saved.updateCheck === false ? { updateCheck: false } : {}),
        connect: demo,
        connections: [{ name: DEMO_CONNECTION.name, connect: { ...demo } }, ...(saved.connections ?? []).filter((c) => c.name !== DEMO_CONNECTION.name).map((c) => ({ name: c.name, connect: publicConnect(c.connect) }))],
        model,
        // the start connects by itself to the demo when its key is kept — and the keychain can read it
        ...(activation !== undefined ? (sessionKey !== undefined ? { autoConnect: true, session: { until: new Date(expiryMs(sessionKey)!).toISOString() } } : {})
          : (saved.demoAccessKeyEnc !== undefined && keychain) || shipped !== undefined ? { autoConnect: true } : {}),
        keychain,
        ...(demoUntil !== undefined ? { demoUntil } : {}),
        ...(saved.demoNoticeSeen !== undefined ? { demoNoticeSeen: saved.demoNoticeSeen } : {}),
        ...(activation !== undefined ? { activation: { needed: sessionKey === undefined, ...(saved.activated === true ? { again: true } : {}) } } : {}),
      };
    },
    async openModel(source: string, token?: string, useStoredToken?: boolean) {
      let opened: Awaited<ReturnType<typeof repoOf>>;
      try {
        const auth = await tokenFor(source, typedSecret(token), useStoredToken === true);
        if ('message' in auth) return { ok: false as const, message: auth.message };
        opened = await repoOf(source, auth);
      } catch (e) {
        const reason = (e as { reason?: unknown }).reason;
        return { ok: false as const, message: `${source} cannot be read${typeof reason === 'string' ? ` (${reason})` : ''}: ${(e as Error).message}` };
      }
      try {
        const versions = await opened.repo.tags();
        // the branch of the link first; a git without release tags is read at its default branch
        const names = opened.ref !== undefined ? [opened.ref] : versions.length === 0 ? ['main', 'master'] : [];
        let head: ReleaseTag | undefined;
        for (const n of names) if (head === undefined) head = await opened.repo.branch(n);
        if (opened.ref !== undefined && head === undefined) return { ok: false as const, message: `no branch ${opened.ref} in ${source}` };
        if (head !== undefined) versions.unshift(head);
        if (versions.length === 0) return { ok: false as const, message: `no release tag unsac/<x.y.z> and no branch main or master in ${source}` };
        repo = { source, repo: opened.repo };
        const sites = [...new Set((await opened.repo.list(versions[0]!.name, 'sites')).map((p) => p.split('/')[1]!))].sort();
        return { ok: true as const, tags: versions, sites, ...(opened.offline !== undefined ? { offline: opened.offline } : {}) };
      } catch (e) {
        // a broker without a model is said in plain words — what it needs and what works instead
        if (source === DEFAULT_MODEL.source) return { ok: false as const, message: `No UNS-as-Code model from this broker (${(e as Error).message.replace(/^no UNS-as-Code model on this broker \((.*)\)$/, '$1')}). The model comes from UNS-as-Code (UNSaC 0.8.1 or newer) on the broker — the UNS-as-Code demo has one. Your own model: Connect → Model, a folder or a git you can read.` };
        return { ok: false as const, message: `${source} is no readable git repository: ${(e as Error).message}` };
      }
    },
    async useModel(source: string, tag: string, site: string, token?: string, useStoredToken?: boolean) {
      try {
        const typed = typedSecret(token), keep = useStoredToken === true;
        const auth = await tokenFor(source, typed, keep);
        if ('message' in auth) return { ok: false as const, message: auth.message };
        const r = repo?.source === source ? repo.repo : (await repoOf(source, auth)).repo;
        const t = await versionOf(r, tag);
        if (t === undefined) return { ok: false as const, message: `${tag} is no release tag or branch of ${source}` };
        const m = await loadModel(r, t);
        // 0.2.19 (18.11.2026): the site comes from the model — none named: its only site; several: refused, naming them; a site the
        // model lacks is never used
        const names = m.sites.map((x) => x.name).sort();
        if (site === '') {
          if (names.length !== 1) return { ok: false as const, message: names.length === 0 ? `${tag} of ${source} has no site` : `${tag} of ${source} has several sites — pick one: ${names.join(', ')}` };
          site = names[0]!;
        } else if (!names.includes(site)) {
          return { ok: false as const, message: `${site} is no site of ${tag} — its sites: ${names.join(', ') || 'none'}` };
        }
        model = { model: m, site };
        modelSource = source;
        session?.setModel(m, site);
        // remembered with its token (finding 3): a typed one bound to this source's origin; the stored one kept (with its own origin)
        // when the page asked for it or typed one for a folder; neither: forgotten. Finding 21: a typed one that cannot be stored now
        // leaves the stored one as it was.
        const origin = httpsOrigin(source);
        const enc = typed !== undefined && origin !== undefined ? await seal(typed) : undefined;
        const notStored = typed !== undefined && origin !== undefined && enc === undefined;
        update((s) => {
          const old = s.model;
          const oldOrigin = old !== undefined ? tokenOriginOf(old) : undefined;
          const kept = old?.tokenEnc !== undefined ? { tokenEnc: old.tokenEnc, ...(oldOrigin !== undefined ? { tokenOrigin: oldOrigin } : {}) } : {};
          const tok = enc !== undefined && origin !== undefined ? { tokenEnc: enc, tokenOrigin: origin } : keep || typed !== undefined ? kept : {};
          s.model = { source, ...(tag !== '' ? { ref: tag } : {}), site, ...tok };
        });
        return { ok: true as const, problems: m.problems.length, commit: t.commit, ...(notStored ? { secretsStored: false as const } : {}) };
      } catch (e) {
        return { ok: false as const, message: (e as Error).message };
      }
    },
    async semantic(expanded: string[]) {
      // not connected: the plant from the git alone (an empty session with the model) — the page marks it offline
      const s = session ?? offlineSession();
      return s ? semanticRows(s, new Set(expanded)) : [];
    },
    async topic(topic: string) { return session ? topicDetail(session, topic, Date.now()) : undefined; },
    async profiles() { return model ? profileIndex(model.model) : []; },
    async profile(profileId: string) { return model ? profileGraph(model.model, model.site, profileId) : undefined; },
    async mappings() {
      if (!model) return { sources: [], coverage: [], live: [], props: {} };
      // "<profileId>/<attribute>" of every attribute some topic on the broker delivers right now
      const live = new Set<string>();
      for (const t of session?.topics() ?? []) if (t.resolution?.kind === 'property') live.add(`${t.resolution.profile.profileId}/${t.resolution.property.name}`);
      // business records: every attribute a record on the broker carries (its data keys are the attribute names) — 0.2.18
      // R0218-MAPPINGS-FAST: the index keeps those names per source, the records are not walked (~30,000 each second on the demo)
      const cur = model;
      const index = session?.records();
      if (index !== undefined) for (const src of cur.model.sites.find((x) => x.name === cur.site)?.sources ?? []) {
        const ref = src.json['profileRef'];
        if (typeof ref === 'string') for (const k of index.fieldsOf(src.sourceId)) live.add(`${ref}/${k}`);
      }
      // what comes from the model alone, once per model and site
      if (mappingsOf?.model !== cur.model || mappingsOf.site !== cur.site) {
        // finding 15: own entries, also for a profile id like "__proto__" or "constructor" (an assignment would set the prototype)
        const props: Record<string, { name: string; role?: string }[]> = Object.fromEntries(cur.model.profiles.map((p) => [p.profileId, p.properties.map((x) => ({ name: x.name, ...(typeof x['valueType'] === 'string' ? { role: x['valueType'] } : {}) }))]));
        mappingsOf = { model: cur.model, site: cur.site, sources: mappingIndex(cur.model, cur.site), coverage: coverage(cur.model, cur.site), props };
      }
      return { sources: mappingsOf.sources, coverage: mappingsOf.coverage, live: [...live], props: mappingsOf.props };
    },
    async modelMap() { return model ? modelMap(model.model, model.site) : undefined; },
    // 0.3.0 Process context and Use Cases: the site's recipes and work record specifications, read from the model in use
    async recipes() { return model ? recipeViews(model.model, model.site) : []; },
    async workRecords() { return model ? workRecordViews(model.model, model.site) : []; },
    // 0.3.0 the class view: the class's file as the model holds it — read from the model git when there is one, else the profile's JSON
    // as UNS-as-Code sent it over the broker (the same content) — with where it lives (path, version, commit)
    // 0.3.0 view C: the questions of the site (its work record specifications) with the classes each collects
    async questions() { return model ? questionPaths(model.model, model.site) : []; },
    async profileFile(profileId: string) {
      if (!model) return undefined;
      const tag = model.model.tag;
      const p = model.model.profiles.find((x) => x.profileId === profileId);
      if (!p) return undefined;
      const text = repo ? await repo.repo.read(tag.name, p.path).catch(() => undefined) : undefined;
      return { path: p.path, text: text ?? JSON.stringify(p.json, null, 2), version: tag.name, commit: tag.commit };
    },
    async property(profileId: string, name: string) {
      if (!model) return undefined;
      const tag = model.model.tag;
      const p = model.model.profiles.find((x) => x.profileId === profileId);
      const text = p && repo ? await repo.repo.read(tag.name, p.path).catch(() => undefined) : undefined;
      const s = propertySource(model.model, profileId, name, text);
      if (!s) return undefined;
      // a link only where that commit is on GitHub: a model fetched from a GitHub URL
      const src = repo ? parseModelSource(repo.source) : undefined;
      const gh = src?.kind === 'url' ? /^https:\/\/github\.com\/([^/]+)\/([^/]+?)\.git$/.exec(src.cloneUrl) : null;
      const where = { version: tag.name, commit: tag.commit };
      // finding 14: each path segment encoded — a path from the model never leads to another github.com page
      const link = gh ? githubBlobLink(gh[1]!, gh[2]!, tag.commit, s.path, s.line) : undefined;
      if (link !== undefined) return { ...s, ...where, link };
      return { ...s, ...where, noLink: gh ? 'the file path in the model is no plain path' : src?.kind === 'broker' ? 'the model comes from UNS-as-Code over the broker' : src?.kind === 'url' ? 'the model git is not on GitHub' : 'the model is a local git: its release commits are not on GitHub' };
    },
    async instances() {
      const m = model;
      const site = m?.model.sites.find((x) => x.name === m.site);
      return (site?.instances ?? []).map((i) => ({ id: i.id, partOf: i.partOf, ...(typeof i['code'] === 'string' ? { code: i['code'] } : {}), ...(typeof i['name'] === 'string' ? { name: i['name'] } : {}),
        ...(typeof i['equipmentLevel'] === 'string' ? { level: i['equipmentLevel'] } : {}), ...(typeof i['class'] === 'string' ? { profileId: i['class'] } : {}) }));
    },
    // 0.3.0 the instance view: machine limits, recipes that can bind and work records, from the model files alone
    async instanceContext(id: string) { return model ? instanceContext(model.model, model.site, id) : undefined; },
    async entity(id: string) {
      // not connected: the instance from the model alone (an empty session with the model)
      const s = session ?? offlineSession();
      return s ? entityDetail(s, id) : undefined;
    },
    async source(sourceId: string) {
      // a business source of the model: what it reads, how it maps, which edges the contract gives it, and its newest records
      const m = model;
      const site = m?.model.sites.find((x) => x.name === m.site);
      const src = site?.sources.find((x) => x.sourceId === sourceId);
      if (!m || !src) return undefined;
      const j = src.json;
      const o = (v: unknown): JsonObject => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as JsonObject : {});
      const conn = o(j['connection']), poll = o(j['polling']), resp = o(j['response']);
      const recs = (session?.records()?.all() ?? []).filter((r) => r.sourceId === sourceId).sort((a, b) => b.receivedAt - a.receivedAt);
      const newest = recs[0];
      const columns = (Array.isArray(j['columnMappings']) ? j['columnMappings'] : []).map(o).map((c) => {
        const field = typeof c['smAttribute'] === 'string' ? c['smAttribute'] : '';
        const v = newest && field !== '' && Object.hasOwn(newest.data, field) ? newest.data[field] : undefined;
        // 0.2.8 UX-C6: a fixed value (const) and a code list (valueMap) are shown with their column
        const fixed = c['const'] === undefined || c['const'] === null || typeof c['const'] === 'object' ? undefined : String(c['const']);
        const vm = c['valueMap'] !== null && typeof c['valueMap'] === 'object' && !Array.isArray(c['valueMap']) ? c['valueMap'] as JsonObject : undefined;
        return { column: c['column'] !== undefined ? String(c['column']) : fixed !== undefined ? `= ${fixed}` : '', field,
          ...(vm ? { values: Object.fromEntries(Object.entries(vm).map(([k, x]) => [k, String(x)])) } : {}),
          ...(v !== undefined && v !== null ? { value: typeof v === 'string' ? v : JSON.stringify(v) } : {}) };
      });
      // 0.2.15 R0215-FIRSTOF (core 6.2.0): a firstOf edge — one line per alternative, in priority order (alternative = its place)
      const edges = (Array.isArray(j['edges']) ? j['edges'] : []).map(o).flatMap((e): { type: string; column: string; target: string; alternative?: number }[] =>
        alternativesOf(e)?.map((a, i) => ({ type: String(e['type'] ?? ''), column: a.fkColumn, target: a.targetIdProp, alternative: i + 1 }))
        ?? [{ type: String(e['type'] ?? ''), column: String(e['fkColumn'] ?? ''),
          target: Array.isArray(e['targetIdProp']) ? e['targetIdProp'].map(String).join(', ') : String(e['targetIdProp'] ?? '') }]);
      const prof = m.model.profiles.find((p) => p.profileId === j['profileRef']);
      return {
        sourceId, file: src.path, sourceType: String(j['sourceType'] ?? ''), profileId: String(j['profileRef'] ?? ''),
        ...(prof && typeof prof.json['displayName'] === 'string' ? { profileName: prof.json['displayName'] } : {}),
        ...(typeof j['description'] === 'string' ? { description: j['description'] } : {}),
        // where it reads: the address only — the auth of a source is never shown
        read: `${String(conn['method'] ?? 'GET')} ${String(conn['baseUrl'] ?? '')}${String(conn['path'] ?? '')}`,
        ...(typeof poll['intervalMs'] === 'number' ? { intervalMs: poll['intervalMs'] } : {}),
        ...(typeof resp['idProperty'] === 'string' ? { idProperty: resp['idProperty'] } : {}),
        columns, edges, count: recs.length, connected: session !== undefined,
        records: recs.slice(0, 8).map((r) => ({ key: `${r.sourceId}/${r.id}`, id: r.id, topic: r.topic, at: r.receivedAt, eventType: r.eventType, json: JSON.stringify(r.data, null, 2) })),
      };
    },
    async hero() {
      // the Connect page shows the real model: one machine's profile from the git and its place in the plant tree, live when connected
      const m = model;
      const site = m?.model.sites.find((x) => x.name === m.site);
      if (!m || !site) return undefined;
      const s = session ?? offlineSession();
      if (!s) return undefined;
      let best: ReturnType<typeof entityDetail>;
      let bestN = -1;
      // the machine stays once it shows live values, until another model is used (no jumping during a demo)
      if (heroPick?.model === m && (heroPick.live || session === undefined)) best = entityDetail(s, heroPick.id);
      if (!best) for (const i of site.instances) {
        if (typeof i['class'] !== 'string' || !site.sources.some((x) => x.json['instanceRef'] === i.id)) continue;
        const d = entityDetail(s, i.id);
        const n = d ? d.attributes.filter((a) => a.value !== undefined).length : -1;
        if (d && n > bestN) { best = d; bestN = n; }
      }
      if (!best) return undefined;
      if (heroPick?.model !== m || heroPick.id !== best.id || !heroPick.live) heroPick = { model: m, id: best.id, live: best.attributes.some((a) => a.value !== undefined) };
      const prof = m.model.profiles.find((p) => p.profileId === best!.profileId);
      if (!prof) return undefined;
      // an excerpt of the profile file: its head and its first properties as they stand in the git
      const j = prof.json;
      const head: JsonObject = {};
      for (const k of ['profileId', 'displayName', 'version', 'parentType']) if (j[k] !== undefined) head[k] = j[k]!;
      const isa = j['isa95'];
      if (isa !== null && typeof isa === 'object' && !Array.isArray(isa)) {
        const short: JsonObject = {};
        for (const k of ['objectModel', 'equipmentLevel']) if (isa[k] !== undefined) short[k] = isa[k]!;
        head['isa95'] = short;
      }
      head['properties'] = prof.properties.slice(0, 4).map((p) => {
        const o: JsonObject = { name: p.name };
        for (const k of ['valueType', 'dataType', 'unit', 'delivery']) if (p[k] !== undefined) o[k] = p[k]!;
        return o;
      });
      const names = new Map(site.instances.map((i) => [i.id, typeof i['name'] === 'string' ? i['name'] : i.id]));
      return {
        file: prof.path, tag: m.model.tag.name, commit: m.model.tag.commit.slice(0, 7), more: Math.max(0, prof.properties.length - 4),
        excerpt: JSON.stringify(head, null, 2), path: best.path.map((id) => ({ id, name: names.get(id) ?? id })), profileName: best.profileName ?? prof.profileId,
        // measured values (PV) first: they show that the plant is live
        values: best.attributes.filter((a) => a.value !== undefined).sort((a, b) => Number(b.role === 'PV') - Number(a.role === 'PV')).slice(0, 3).map((a) => ({ name: a.name, value: a.value!, ...(a.unit ? { unit: a.unit } : {}) })),
        connected: session !== undefined, url: session !== undefined ? url : '', problems: m.model.problems.map((x) => x.path),
      };
    },
    async joins(id: string) {
      // 0.2.22 (owner 20.11.2026: index „passt“ — Follow and the Model Explorer read through it): what names this machine, loaded first —
      // the pointer index when the broker has one, else the window — at most 5 s waited, the rest goes on
      await loadFirst('joinedRecords', { element: id });
      // the business records that name this instance; not connected: the model alone, so no records
      const s = session ?? offlineSession();
      const j = s ? machineJoins(s, id) : undefined;
      if (!j || !model) return undefined;
      const m = model;
      // the columns of a group: the first two identifiers and the first two measured numbers of its profile that the records carry
      const groups = j.groups.map((g) => {
        const props = m.model.profiles.find((p) => p.profileId === g.profileId)?.properties ?? [];
        const used = new Set(g.records.map((r) => r.field.field));
        const has = (n: string, num: boolean) => g.records.some((r) => Object.hasOwn(r.data, n) && (num ? typeof r.data[n] === 'number' : r.data[n] !== undefined && r.data[n] !== null && r.data[n] !== ''));
        const ids = props.filter((p) => p['valueType'] === 'ID' && !used.has(p.name) && has(p.name, false)).slice(0, 2).map((p) => p.name);
        const nums = props.filter((p) => p['valueType'] === 'PV' && has(p.name, true)).slice(0, 2).map((p) => p.name);
        return { ...g, columns: [...ids, ...nums] } as JoinGroup & { columns: string[]; partial?: { read: number; total: number } };
      });
      // a source the connector read only in part: the counts are of the records read
      const partial = partialBySource();
      const site = m.model.sites.find((x) => x.name === m.site);
      const withPartial = groups.map((g) => {
        const parts = (site?.sources ?? []).filter((x) => x.json['profileRef'] === g.profileId).map((x) => partial[x.sourceId]).filter((x): x is { read: number; total: number } => x !== undefined);
        return parts.length === 0 ? g : { ...g, partial: { read: parts.reduce((n, x) => n + x.read, 0), total: parts.reduce((n, x) => n + x.total, 0) } };
      });
      return { ...j, groups: withPartial, live: session !== undefined };
    },
    async orders(article: string) {
      const recs = session?.records()?.all() ?? [];
      return recs.filter((r) => r.label === 'ProductionOrder' && (article === '' || str(r.data['article_ref']).includes(article)))
        .sort((a, b) => b.receivedAt - a.receivedAt)
        .map((r) => ({ sourceId: r.sourceId, id: r.id, status: str(r.data['status']), article: str(r.data['article_ref']), machine: str(r.data['machine_ref']), at: r.receivedAt }));
    },
    // UX-F2 (0.2.14, owner 11.11.2026): what Follow misses is asked from the broker by id (a record the app has not loaded)
    async follow(sourceId: string, id: string): Promise<FollowStep[]> { await loadFirst('follow', { sourceId, id }); return (session && await followRecordLoading(session, sourceId, id, 2)) ?? []; },
    // 0.7.2-j J5c (owner 17.11.2026, plan history): every version of one record on the broker — undefined when the connector keeps
    // no history (MQTT, Kafka) or no model is loaded: then the record detail shows no Versions section
    async recordHistory(sourceId: string, id: string) {
      const conn = connected, m = model;
      const read = conn?.historyOf?.bind(conn);
      if (conn === undefined || m === undefined || read === undefined) return undefined;
      const k = `${sourceId}\u0000${id}`;
      const hit = historyCache.get(k);
      if (hit !== undefined && hit.conn === conn && Date.now() - hit.at < 30000) return hit.out;
      const rv = await recordVersions(m.model, m.site, sourceId, id, async (subject) => (await read(subject)) ?? []);
      const show = (v: unknown) => (v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));
      const out = 'why' in rv ? { versions: [], why: rv.why }
        : { versions: rv.versions.map((v) => ({ seq: v.seq, at: v.at, eventType: v.eventType, repeats: v.repeats, changed: Object.entries(v.changed).map(([field, [b, a]]) => ({ field, before: show(b), after: show(a) })) })) };
      if (historyCache.size > 200) historyCache.clear();
      historyCache.set(k, { at: Date.now(), conn, out });
      return out;
    },
    async decisions() {
      // 0.7.2-j J5: element_id is the element id (before -j the instance id) — shown as the instance it names in the current model
      const cur = session?.model();
      const machineId = (raw: string) => machineOf(cur?.model, cur?.site ?? '', raw)?.id ?? raw;
      return (session?.topics() ?? []).filter((t) => t.resolution?.kind === 'decision' && t.last?.ok)
        .map((t) => { const p = obj(t.last?.ok ? t.last.value : undefined) ?? {}; return { topic: t.topic, ruleId: str(p['ruleId']), value: str(p['value']), machine: machineId(str(p['element_id'])), at: t.samples.at(-1)?.receivedAt ?? 0 }; })
        .sort((a, b) => b.at - a.at);
    },
    async explain(topic: string): Promise<Explanation | undefined> {
      const t = session?.topic(topic);
      const cur = session?.model();
      const payload = t?.last?.ok ? obj(t.last.value) : undefined;
      if (session === undefined || t === undefined || cur === undefined || payload === undefined || repo === undefined) return undefined;
      const tags = await repo.repo.tags();
      const rel = releaseTagOf(str(payload['releaseVersion']), tags);
      let modelAtRelease: Model | undefined;
      if (rel !== undefined) {
        modelAtRelease = rel.name === cur.model.tag.name ? cur.model : atRelease.get(rel.name);
        if (modelAtRelease === undefined) { modelAtRelease = await loadModel(repo.repo, rel); atRelease.set(rel.name, modelAtRelease); }
      }
      const receipts: BrokerMessage[] = session.topics().filter((x) => x.topic.startsWith('unsac.receipt.') && x.last?.ok && obj(x.last.value))
        .map((x) => ({ topic: x.topic, payload: obj(x.last?.ok ? x.last.value : undefined)!, receivedAt: x.samples.at(-1)?.receivedAt ?? 0 }));
      // the program running at that moment: the last program_ref value of the same machine
      // 0.7.2-j J5: element_id names the instance by its id (before -j) or its element id — compared as the resolved instance, never as a string
      const machine = machineOf(cur.model, cur.site, str(payload['element_id']))?.id;
      const prog = session.topics().find((x) => (x.resolution?.kind === 'moved' || x.resolution?.kind === 'property') && 'instance' in x.resolution && x.resolution.instance.id === machine && x.topic.endsWith('.program_ref'));
      const pv = prog?.last?.ok ? obj(prog.last.value)?.['value'] : undefined;
      const ctx = { site: cur.site, tags, currentModel: cur.model, receipts, ...(modelAtRelease ? { modelAtRelease } : {}), ...(typeof pv === 'string' ? { article: pv } : {}) };
      return explainDecision({ topic, payload, receivedAt: t.samples.at(-1)?.receivedAt ?? 0 }, ctx);
    },
    async gaps(): Promise<Gap[]> {
      return gapsWithin(GAPS_FRESH_MS);
    },
    // 0.2.19 (18.11.2026): the MCP / Claude tab — the host's state, the model and broker it answers from, the last calls (arguments only)
    mcpStatus,
    async setMcp(raw: { enabled: boolean; port: number }): Promise<McpStatus | { error: string }> {
      const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : true;
      const port = Number(raw?.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: `${String(raw?.port)} is no port (1–65535)` };
      if (!update((s) => { s.mcp = { enabled, port }; }) && store) return { error: 'the settings file cannot be written' };
      if (!store) unsavedMcp = { enabled, port };
      await restartMcp();
      return mcpStatus();
    },
    async mcpTools(): Promise<McpTool[]> { return env.mcp ? env.mcp.tools(mcpVersion) : []; },
    async mcpTry(tool: string, args: Record<string, unknown>): Promise<unknown> {
      if (env.mcp === undefined) return { error: 'the MCP server runs in the desktop app only' };
      if (typeof tool !== 'string' || typeof args !== 'object' || args === null || Array.isArray(args)) return { error: 'a tool name and its arguments are needed' };
      try { return await env.mcp.call(contextAt, mcpVersion, tool, args); } catch (e) { return { error: (e as Error).message }; }
    },
    // 0.2.19 (18.11.2026): the header switch "Plant context for Claude" — saved; the next call answers accordingly
    async setClaudeContext(on: boolean): Promise<McpStatus> {
      const off = on === false;
      update((s) => { if (off) s.claudeContextOff = true; else delete s.claudeContextOff; });
      contextOff = off;
      return mcpStatus();
    },
    // 0.2.19 (18.11.2026): the compare card — the questions from the session and the model; the system exports where the person picks
    async compareQuestions(): Promise<CompareQuestion[]> { return stableQuestions(); },
    // 0.2.20 A3: linked true — the same raw files plus element_id / element_how, _provenance.csv and _README.txt (the bridge)
    async saveExports(linked?: boolean): Promise<ExportsResult | { canceled: true }> {
      if (env.dirDialog === undefined) return { ok: false, message: 'saving the system exports runs in the desktop app only' };
      const dir = await env.dirDialog();
      return dir === undefined ? { canceled: true } : exportsFor(dir, { linked: linked === true });
    },
    exportsFor,
    // 0.2.21 (owner 18.11.2026: "zwei session"): Compare — two Claude Code sessions at once, without and with the plant context
    async claudeCode(): Promise<{ found: boolean; path?: string; message?: string }> {
      if (env.claude === undefined) return { found: false, message: 'Compare runs in the desktop app' };
      const p = env.claude.find();
      return p === undefined ? { found: false, message: CLAUDE_CODE_MISSING } : { found: true, path: p };
    },
    async compareStart(question: string): Promise<{ ok: true } | { ok: false; message: string }> {
      if (env.claude === undefined) return { ok: false, message: 'Compare runs in the desktop app' };
      const q = typeof question === 'string' ? question.trim().slice(0, 2000) : '';
      if (q === '') return { ok: false, message: 'pick a question or type one' };
      const ended = (l: { status: string }) => ['done', 'failed', 'stopped'].includes(l.status);
      if (compareStarting || (compareRun !== undefined && !Object.values(compareRun.state().lanes).every(ended))) return { ok: false, message: 'a comparison is running — stop it first' };
      compareStarting = true;
      prep = { startedAt: Date.now(), steps: [], done: false };
      try { return await startRun(q); } finally { compareStarting = false; if (prep !== undefined) { const last = prep.steps.at(-1); if (last !== undefined && last.endedAt === undefined) last.endedAt = Date.now(); prep.done = true; } }
    },
    async compareState(): Promise<CompareRunState | undefined> { return compareRun?.state(); },
    async compareProgress(): Promise<{ startedAt: number; steps: { text: string; ms: number; running: boolean; detail?: string }[]; done: boolean } | undefined> {
      if (prep === undefined) return undefined;
      const now = Date.now();
      return { startedAt: prep.startedAt, done: prep.done, steps: prep.steps.map((x) => ({ text: x.text, ms: (x.endedAt ?? now) - x.startedAt, running: x.endedAt === undefined && !prep!.done, ...(x.detail !== undefined ? { detail: x.detail } : {}) })) };
    },
    // 0.2.21 (owner 19.11.2026: "fehler prominent … python vorher prüfen im set-up"): what a live comparison needs, each with its fix
    async readiness(): Promise<{ checks: { id: string; ok: boolean; text: string; fix?: string }[] }> {
      const checks: { id: string; ok: boolean; text: string; fix?: string }[] = [];
      const cc = env.claude?.find();
      checks.push(cc !== undefined ? { id: 'claude', ok: true, text: `Claude Code found (${cc})` }
        : { id: 'claude', ok: false, text: 'Claude Code not installed', fix: 'Set-up → "Install Claude Code…", then sign in once in the browser with your Claude account' });
      const py = await env.claude?.python?.().catch(() => undefined);
      checks.push(py !== undefined ? { id: 'python', ok: true, text: `Python runs as "${py.cmd}" (${py.version}) — Claude for Manufacturing's scripts can compute` }
        : { id: 'python', ok: false, text: 'No Python that runs (a Microsoft Store stub does not count)', fix: 'install Python 3 from python.org (tick "Add to PATH"), then press "Check again" — without it Claude for Manufacturing counts by hand' });
      const st = await mcpStatus();
      checks.push(st.running ? { id: 'mcp', ok: true, text: `the MCP server runs on port ${st.port}` } : { id: 'mcp', ok: false, text: 'the MCP server is off', fix: 'Set-up → switch "serve the MCP server" on and Apply' });
      checks.push(model !== undefined ? { id: 'model', ok: true, text: `model ${model.model.tag.name} (${model.site}) loaded` } : { id: 'model', ok: false, text: 'no model loaded', fix: 'Connect → load the model (the start loads next by itself)' });
      checks.push(session !== undefined ? { id: 'broker', ok: true, text: `connected to ${url}` } : { id: 'broker', ok: false, text: 'no broker connected', fix: 'Connect → connect to the demo broker' });
      return { checks };
    },
    async compareStop(): Promise<void> { compareRun?.stop(); },
    async present(on?: boolean): Promise<{ on: boolean }> { return { on: env.fullScreen?.(typeof on === 'boolean' ? on : undefined) ?? false }; },
    // 0.2.21: one click — the extension saved to a file and opened: Claude Desktop asks to install it (its server carries the skill)
    async claudeDesktopSetup(): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
      if (env.openFile === undefined || env.tempDir === undefined) return { ok: false, message: 'setting up Claude Desktop runs in the desktop app' };
      const target = join(env.tempDir, CLAUDE_ASSETS.extension);
      const r = await claudeAsset('extension', target);
      if (!r.ok) return r;
      const err = await env.openFile(target).catch((e: Error) => e.message);
      return err === '' ? { ok: true, path: target } : { ok: false, message: `Claude Desktop did not open the extension: ${err} — install it under Set-up → "Save Claude Desktop extension…"` };
    },
    // 0.2.21: sign in once — a visible window with the Claude Code the Explorer found (its path from the search, never from the page)
    async claudeSignIn(): Promise<{ ok: true } | { ok: false; message: string }> {
      if (env.claude === undefined) return { ok: false, message: 'signing in runs in the desktop app' };
      const p = env.claude.find();
      return p === undefined ? { ok: false, message: CLAUDE_CODE_MISSING } : signInClaudeCode(env.claude.spawn, process.platform, p);
    },
    async claudeInstall(): Promise<{ ok: true } | { ok: false; message: string }> {
      if (env.claude === undefined) return { ok: false, message: 'installing Claude Code runs in the desktop app' };
      return installClaudeCode(env.claude.spawn, process.platform);
    },
    /** test hook (Q-EQ): told when a run fills its question's record */
    async setFillHookForTest(f: ((tool: string) => void) | undefined) { fillHook = f; },
    async ingestForTest(messages: { topic: string; payload: string; receivedAt: number; stream?: string }[]) {
      const s = session ?? offlineSession();
      if (s === undefined) return { ok: false as const, message: 'no model loaded' };
      if (!Array.isArray(messages)) return { ok: false as const, message: 'messages: a list' };
      const enc = new TextEncoder();
      for (const m of messages) s.ingest({ topic: m.topic, payload: enc.encode(m.payload), receivedAt: m.receivedAt, ...(m.stream !== undefined ? { meta: { stream: m.stream } } : {}) });
      return { ok: true as const, messages: messages.length };
    },
    // 0.2.19 rc4 (owner 18.11.2026 on Windows: "claude" not found): the Claude Desktop extension and the skill, copied where the person saves
    // them — the one file of that kind to the one path given, nothing else
    claudeAsset,
    async saveClaudeAsset(kind: ClaudeAssetKind): Promise<ClaudeAssetResult | { canceled: true }> {
      if (!isClaudeAsset(kind)) return { ok: false, message: 'unknown file: the extension or the skill' };
      if (env.saveDialog === undefined) return { ok: false, message: 'saving the files for Claude runs in the desktop app only' };
      const target = await env.saveDialog(kind, CLAUDE_ASSETS[kind]);
      return target === undefined ? { canceled: true } : claudeAsset(kind, target);
    },
  };
  return self;
  // the run itself (compareStart holds the start flag around it)
  // 0.2.23-rc1 (own six-question run 24.11.2026: the NCR question picked for the lot of sgm-05 ran for a lot of cnc-03): the questions are
  // made from the live data, and a new inspection lot replaced the question of its skill between the pick and Run both. A question once
  // shown stays the question of its skill until the model or the site changes — the person asks what they picked
  // 0.2.21 the bridge to Claude for Manufacturing's compute engine: the plant lane's records named as the engine reads them, machines
  // resolved by the model (as resolve_name does); the summed output from UNSaC's window query (0.2.22 V, where the data is) when the broker
  // has it. Started without waiting; its outcome (files, or the error) is kept, so a bridge never waited for fails no run
  type BridgeOutcome = { files: ExportFile[]; notes: string[] } | { failed: Error } | undefined;
  function startBridge(s: Session): Promise<BridgeOutcome> {
    const ctx = mcpContext();
    if (ctx === undefined || model === undefined) return Promise.resolve(undefined);
    const conn = s === session ? connected : undefined;
    const hist = conn?.historyOf !== undefined ? async (subject: string) => ((await conn.historyOf!(subject)) ?? []).map((h) => ({ receivedAt: h.receivedAt, payload: h.payload })) : undefined;
    const win = conn?.queryWindow !== undefined ? (req: Record<string, unknown>) => conn.queryWindow!(req) : undefined;
    return cfmBridgeFiles(s, model.model, model.site, (name) => ctx.elementOf(name), hist, win).catch((e: unknown) => ({ failed: e as Error }));
  }
  /** the bridge's files once it is done; its error is thrown here, where the sessions' folders are made */
  async function takeBridge(ready: Promise<BridgeOutcome>): Promise<{ files: ExportFile[]; notes: string[] } | undefined> {
    const outcome = await ready;
    if (outcome !== undefined && 'failed' in outcome) throw outcome.failed;
    return outcome;
  }
  async function stableQuestions(): Promise<CompareQuestion[]> {
    if (model === undefined) return [];
    const fresh = await compareQuestions(session ?? offlineSession(), model.model, model.site);
    if (shown === undefined || shown.model !== model.model || shown.site !== model.site) shown = { model: model.model, site: model.site, byId: new Map() };
    const byId = shown.byId;
    return fresh.map((q) => { const old = byId.get(q.id); if (old !== undefined) return old; byId.set(q.id, q); return q; });
  }
  // the signals view of a work record: one signals query per machine as the record asks it (every page), one file for both lanes
  async function addSignalsView(ctx: UnsContext, requests: { element: string; request: Record<string, unknown> }[], files: ExportFile[]): Promise<void> {
    if (requests.length === 0 || ctx.machineSignals === undefined) return;
    const sigNotes: string[] = [];
    const sigStep = step(`Machine signals from UNS-as-Code (${requests.length} machine${requests.length === 1 ? '' : 's'})`);
    const rows: unknown[][] = [];
    for (const m of requests) {
      const rq = m.request;
      const a = await ctx.machineSignals(String(rq['element'] ?? m.element), { from: Date.parse(String(rq['from'])), to: Date.parse(String(rq['to'])), ...(typeof rq['bucketMin'] === 'number' ? { bucketMin: rq['bucketMin'] } : {}) });
      for (const u of a.unknown) sigNotes.push(`machine-signals-window.csv: ${m.element}: ${u.reason}`);
      const w = a.result?.window;
      if (w !== undefined) rows.push(...signalRows(a.result!.elementId, w as never));
    }
    const f = { name: 'machine-signals-window.csv', rows: rows.length, text: csv(SIGNAL_HEAD, rows) };
    const i = files.findIndex((x) => x.name === f.name); if (i >= 0) files[i] = f; else files.push(f);
    files.push({ name: 'machine-signals-window-notes.txt', rows: sigNotes.length, text: sigNotes.join('\n') + '\n' });
    // a machine without signals is said in the preparation, not only in the notes file
    sigStep.detail = signalsStepDetail(rows.length, sigNotes.map((n) => n.replace(/^machine-signals-window\.csv: /, '')));
  }
  // the historian export of the left lane: the machines the exported records name, under that raw name, over the span chosen by historianSpan (up to now for a machine anchor, otherwise at most 48 h)
  async function historianExport(ctx: UnsContext, window: { from: number; to: number }, machines: string[], anchorType: string): Promise<ExportFile[]> {
    if (ctx.machineSignals === undefined) return [];
    step(`Historian export of ${Math.min(20, machines.length)} machine name${machines.length === 1 ? '' : 's'} (left side)`);
    const { from, to } = historianSpan(window, anchorType, Date.now());
    const bucketMin = Math.max(15, Math.ceil((to - from) / 60000 / 48 / 15) * 15);
    const rows: unknown[][] = [];
    const hNotes: string[] = [];
    for (const raw of machines.slice(0, 20)) {
      // the historian knows its machines under its own tag only (the last part of the element id, sgm-006): a user who searches
      // another system's spelling (sgm-06) finds nothing there and is told nothing more — no name mapping of the model reaches this
      // lane (own 8D run 21.11.: the note "sgm-06 is the same machine as sgm-006" handed the left lane the model's mapping)
      const el = ctx.elementOf(raw);
      if (el === undefined || el.split('.').at(-1)!.toLowerCase() !== raw.trim().toLowerCase()) { hNotes.push(`${raw}: the historian has no tag of that name`); continue; }
      const a = await ctx.machineSignals(el, { from, to, bucketMin });
      const w = a.result?.window;
      if (w !== undefined) rows.push(...signalRows(raw, w as never)); else hNotes.push(`${raw}: no signals in the time span`);
    }
    const out: ExportFile[] = [{ name: 'historian-machine-signals.csv', rows: rows.length, text: csv(SIGNAL_HEAD, rows) }];
    if (hNotes.length > 0) out.push({ name: 'historian-notes.txt', rows: hNotes.length, text: hNotes.join('\n') + '\n' });
    return out;
  }
  // Whatever a run opened on disk (the period store, the large system exports, the exports a work record replaced) is removed on every way
  // out of it — an early return or a throw as well as the normal end; closing and dropping twice does no harm.
  async function startRun(q: string): Promise<{ ok: true } | { ok: false; message: string }> {
    const held: { period?: PeriodStore; exports: () => ExportFile[]; discarded: ExportFile[] } = { exports: () => [], discarded: [] };
    try { return await startRunBody(q, held); } finally { held.period?.close(); dropExports([...held.exports(), ...held.discarded]); }
  }
  async function startRunBody(q: string, held: { period?: PeriodStore; exports: () => ExportFile[]; discarded: ExportFile[] }): Promise<{ ok: true } | { ok: false; message: string }> {
    if (env.claude === undefined) return { ok: false, message: 'Compare runs in the desktop app' };
    // owner 21.11.2026 („brauchen wir das plant context für claude oben rechts?“): the live comparison needs it on — it switches it on
    // itself instead of refusing (the switch is only for the Claude Desktop ways and is hidden in the live view)
    if (contextOff) { update((st) => { delete st.claudeContextOff; }); contextOff = false; }
    const claude = env.claude.find();
    if (claude === undefined) return { ok: false, message: CLAUDE_CODE_MISSING };
    const s = session ?? offlineSession();
    if (s === undefined || model === undefined) return { ok: false, message: 'nothing loaded: load a model and connect to the broker first' };
    if (env.mcp !== undefined && mcpHost === undefined) return { ok: false, message: 'the MCP server is not running — switch it on under Set-up' };
    // README run 19.11.2026 (a 32 s stall with ~200 k records): the heavy steps one at a time, the event loop let through in between
    const breathe = () => new Promise<void>((r) => setImmediate(r));
    // 0.2.23-rc1 (own six-question run 24.11.2026: out of memory after six questions): a period a comparison exports is read for this run
    // only — its records go into the exports, not into the session, and are freed with the run (the session keeps what the views use)
    // so a comparison never holds the whole period in memory: the ~200 k records of a period go to a file on disk while they are
    // read (period-store.ts); each is read back only where a file is written (the same records, the same files)
    const period = createPeriodStore();
    held.period = period;
    const readPeriod = (id: string, from: number) => (s.readSource !== undefined
      ? s.readSource(id, { from }, (r) => period.put(r))
      : s.loadSource(id, { from })).catch(() => undefined);
    // 0.2.22 Q-EQ (owner 20.11.: „gleiche daten“): the question's record filled completely by key (index) BEFORE the exports — both lanes
    // get the same complete records; the plant lane adds only the model
    const qObj = (await stableQuestions()).find((x) => x.en === q || x.de === q);
    const ctx0 = qObj?.anchor !== undefined ? mcpContext() : undefined;
    // own 8D run eightd-1: one fill (the MCP budget, 25 s) left the order's 789 lots still loading — 30 of them reached the exports; before a
    // run the fill goes on while something is still loading (at most four rounds)
    if (qObj?.anchor !== undefined && ctx0?.fill !== undefined) {
      step('Loading the records of the question from the broker');
      fillHook?.(qObj.anchor.tool);
      for (let round = 0; round < 4; round++) {
        const left = await ctx0.fill(qObj.anchor.tool, qObj.anchor.args).catch(() => []);
        await breathe();
        if (!left.some((u) => /still loading/.test(u.reason))) break;
      }
    }
    // own morning run 23.11.2026 on PROD: the site's exports held only what the Explorer had read (confirmations 15:12–19:30, no early shift)
    // — a user exports each system over the report's period; the period is the one UNSaC's work record asks its window sums for
    const siteSpec = (bridgeSpec as unknown as { workRecords?: Record<string, { spec: string; anchorType: string }> }).workRecords?.[qObj?.id ?? ''];
    const siteCtx = siteSpec?.anchorType === 'Site' ? mcpContext() : undefined;
    const m0 = model;
    // the systems read over the report's period, with where it starts: their exports hold more than the newest records
    const readSince = new Map<string, string>();
    if (siteSpec !== undefined && siteCtx?.workRecord !== undefined && s === session) {
      const head = (await siteCtx.workRecord({ spec: siteSpec.spec, anchor: { type: 'Site', id: m0.site } })).result;
      // only the systems of the classes the record sums (the morning: the confirmations) — every system since yesterday ran the laptop out
      // of memory (own run 23.11.: a whole day of each source, heap exhausted); a source belongs to a class when its records carry that label
      const period = periodOf(head);
      if (period !== undefined && period.classes.length > 0) {
        await s.records()?.settle?.();
        const srcIds = [...new Set((s.records()?.all() ?? []).filter((r) => r.label !== undefined && period.classes.includes(r.label)).map((r) => r.sourceId))];
        const st = step(`${period.classes.join(', ')} since ${new Date(period.from).toISOString().slice(0, 16)}Z (the report's period, left and right)`);
        let n = 0;
        const cut: string[] = [];
        for (const id of srcIds) { const r = await readPeriod(id, period.from); n += r?.read ?? 0; if (r?.complete === true) readSince.set(id, new Date(period.from).toISOString()); else cut.push(id); await breathe(); }
        // 0.2.23-rc1: a period that did not come whole is said, both sides read the same files
        st.detail = `${n.toLocaleString('en')} records read from ${srcIds.length} system${srcIds.length === 1 ? '' : 's'}${cut.length > 0 ? ` — not read to the end: ${cut.join(', ')}` : ''}`;
      }
    }
    step('Collecting what each system holds');
    // Both Compare lanes are built from ONE snapshot of the session's records, taken now. Read twice from the live session (this lane
    // now, the export lane minutes later) a record that changed in between gave the two answers two different figures. Period records
    // received after this moment are left out for the same reason.
    // The question's records were just loaded, whole sources of them: the index puts them in order in steps before the snapshot reads them —
    // in one piece that held the window for up to a second.
    await s.records()?.settle?.();
    const snapshotAt = Date.now();
    const snapshot = s.records()?.all() ?? [];
    const files = await systemExports(s, model.model, model.site, undefined, asOfPeriod(period.values(), snapshotAt), snapshot);
    held.exports = () => files;
    // the bridge to Claude for Manufacturing's compute engine waits on UNSaC's window query as the work record waits on its record query.
    // One after the other, a busy hub cost 125 s each ("Prepared in 320 s", QA review 0.3.1); the bridge needs only the records loaded
    // above, so it is asked now, beside the work record, and taken where the two sessions are prepared
    const bridgeReady = startBridge(s);
    // 0.2.22 context layer (owner 20.11.: „99% nach ISA-95“): the question's ISA-95 Work Record from UNSaC — its sources' records (complete
    // for the anchor) replace those exports in BOTH lanes, its signals view is the signal file, the record itself goes to the model lane
    let recordPlant: ExportFile[] = [];
    let recordDone = false;
    // the plant lane's files that come from the work record — the others are the whole system exports (own 8D run 21.11.: 19,853 customer
    // orders were labelled "records of the work record")
    const fromRecord = new Set<string>();
    // 0.2.22 rc8 (owner 21.11.2026: „claude for manufacturing ursprung gegen unser konzept“, „nicht stillschweigend“): the left lane gets
    // the exports a user pulls (per system the records with the key, the historian's signals under the raw machine names), shown openly
    let plainFiles: ExportFile[] | undefined;
    held.exports = () => [...files, ...(plainFiles ?? [])];
    let recordOf: Record<string, unknown> | undefined;
    // why UNSaC gave no work record while preparing (QA review rc2: a hub TIMEOUT — the evaluation then said "no work record" while the
    // plant lane's own work_record call minutes later got it)
    let recordWhy: string | undefined;
    // the preparation's record step: told again when the record comes only after the answers (QA review nightly 29.11.: the line kept saying
    // "not built: TIMEOUT" while the answers were checked against the record asked again)
    let recordStep: PrepStep | undefined;
    let recipe: CompareInputs['recipe'] = [];
    // a file the work record gives replaces the system export of the same name (the replaced one is dropped with the run); else it is added
    const placeRecordFile = (f: ExportFile): void => {
      const i = files.findIndex((x) => x.name === f.name);
      if (i >= 0) held.discarded.push(files[i]!);
      if (i >= 0) files[i] = f; else files.push(f);
    };
    const wrSpec = (bridgeSpec as unknown as { workRecords?: Record<string, { spec: string; anchorType: string }> }).workRecords?.[qObj?.id ?? ''];
    const wrId = qObj?.anchor !== undefined ? String(qObj.anchor.args['order'] ?? qObj.anchor.args['id'] ?? qObj.anchor.args['element'] ?? '') : model.site;
    const ctxR = wrSpec !== undefined ? ctx0 ?? mcpContext() : undefined;
    if (wrSpec !== undefined && ctxR?.workRecord !== undefined && wrId !== '') {
      const wrStep = step('UNS-as-Code builds the ISA-95 work record (right side)');
      recordStep = wrStep;
      const wr = await ctxR.workRecord(recordRequest(wrSpec, wrId, qObj));
      if (wr.result === undefined) {
        recordWhy = wr.unknown.map((u) => u.reason).join('; ') || 'no answer';
        wrStep.detail = recordStepDetail(recordWhy);
      }
      // owner 24.11.2026 („das sieht nicht gut aus“): a site's record holds views (names, window sums, signals), no entries — "0 entries" read as
      // a failure; the detail names what the record holds
      if (wr.result !== undefined) {
        wrStep.detail = recordCountDetail(wr.result);
      }
      if (wr.result !== undefined) {
        // the record may have come together with the bridge's window answer: their work never adds up to one long piece
        await breathe();
        const rf = await recordFilesAsync(wr.result);
        for (const f of rf.both) { placeRecordFile(f); fromRecord.add(f.name); }
        // the signals view: one signals query per machine as the record asks it (every page), one file for both lanes
        await addSignalsView(ctxR, rf.signalRequests, files);
        // the model's own findings ready before Claude asks for them (model_gaps)
        void gapsForTools().catch(() => undefined);
        recordPlant = [...rf.plant, { name: 'work-record-notes.txt', rows: 0, text: [...rf.notes, ...wr.unknown.map((u) => u.reason)].join('\n') + '\n' }];
        recordDone = true;
        recordOf = wr.result as Record<string, unknown>;
        // owner 24.11.2026 („export nicht künstlich gut machen … schau im claude for manufacturing repo“): the left side reads as Claude for
        // Manufacturing does — the ERP by its connector, queried by the number in hand; the shop-floor systems as the period's file export.
        // The systems are the Use Case's (the same on both sides); no second search round by us, nothing from the work record
        const exStep = step('The exports a user pulls (left side): the ERP by the key, the shop-floor systems for the period');
        // The systems the export lane pulls are the Use Case's, from its specification; a walk cut short by a slow hub found no entries,
        // and the export lane got no system at all. Systems the record found beyond the specification are kept.
        const plantModel = model.model, plantSiteName = model.site;
        const plantSite = plantModel.sites.find((x) => x.name === plantSiteName);
        const specified = plantSite !== undefined ? useCaseSystems(plantSite, plantModel.profiles, wrSpec.spec) : [];
        const recordEntries = (recordOf['entries'] as { object?: { sourceId?: string } }[] | undefined) ?? [];
        const foundInRecord = recordEntries.flatMap((e) => (e.object?.sourceId !== undefined ? [e.object.sourceId] : []));
        const systems = [...new Set([...specified, ...foundInRecord])];
        const keys = await userKeysAsync(snapshot, wrSpec.anchorType, wrId);
        const caseWin = wrSpec.anchorType === 'Site' ? undefined : await caseWindowAsync(snapshot, keys);
        if (caseWin !== undefined) for (const id of systems.filter((x) => !isErp(x))) { await readPeriod(id, caseWin.from); await breathe(); }
        // userExports keeps the first version of a record it meets: the record's records, then the period's, then the snapshot's (exportPool)
        // the period's records of the case's systems only (userExports keeps no other), read from disk in portions with the event loop let
        // through in between — parsing every record of a day in one go stalled the app for 14 s
        // — counted per record passed, not per record kept: a period of 232 k records of systems this case does not export went through
        // in one go and held the app 1.4 s (QA journey 0.3.1, morning report)
        const periodPool: { sourceId: string; id: string; data: Record<string, unknown> }[] = [];
        const RECORDS_PER_READ = 2000;
        let piece: PeriodRecord[] = [], passed = 0;
        // the records of a piece are asked for together: what lies on disk is read beside the app
        const readPiece = async () => {
          const texts = await loadAll(piece);
          piece.forEach((r, i) => periodPool.push({ sourceId: r.sourceId, id: r.id, data: JSON.parse(texts[i]!) as Record<string, unknown> }));
          piece = [];
          await breathe();
        };
        for (const r of asOfPeriod(period.values(), snapshotAt)) {
          if (systems.includes(r.sourceId)) piece.push(r);
          if (++passed % RECORDS_PER_READ === 0) await readPiece();
        }
        await readPiece();
        const pool = exportPool(recordEntries, periodPool, snapshot);
        const span = qObj?.window;
        const asked = span !== undefined && plantSite !== undefined ? { from: Date.parse(span.from), to: Date.parse(span.to), timeField: recordTimeFields(plantSite, plantModel.profiles, wrSpec.spec), via: recordViaSources(plantSite, plantModel.profiles, wrSpec.spec), entries: recordEntries } : undefined;
        const ux = await userExportsAsync(systems, keys, Date.now(), pool, caseWin, asked);
        recipe = withRecordCounts(ux.recipe, recordOf);
        plainFiles = [...ux.files];
        exStep.detail = `${ux.files.reduce((a, f) => a + f.rows, 0).toLocaleString('en')} rows from ${ux.files.length} system${ux.files.length === 1 ? '' : 's'}`;
        // the site (morning report, machine names): a user exports every system, no key searched — the record's views (names, window sums, signals)
        // are UNSaC's and stay on the right (own runs 21.11.: those records hold views only, the export lane got an empty folder)
        if (wrSpec.anchorType === 'Site') {
          plainFiles = files.filter((f) => !f.name.startsWith('_') && !/^machine-signals-window/.test(f.name));
          recipe = plainFiles.map((f) => ({ system: f.name.replace(/\.csv$/, ''), search: siteExportSearch(readSince.get(f.name.replace(/\.csv$/, ''))), rows: f.rows, inRecord: 0 }));
          exStep.detail = `${plainFiles.reduce((a, f) => a + f.rows, 0).toLocaleString('en')} rows from ${plainFiles.length} system${plainFiles.length === 1 ? '' : 's'} (all the Explorer read)`;
        }
        // the historian export: the machines the exported records name, under that raw name, over the span chosen by historianSpan (up to now for a machine anchor, otherwise at most 48 h)
        if (ux.window !== undefined && ux.machines.length > 0 && ctxR.machineSignals !== undefined) plainFiles.push(...await historianExport(ctxR, ux.window, ux.machines, wrSpec.anchorType));
        // the prompt tells both sides to read the notes first — the left side gets its own: what a user knows of the exports they pulled,
        // per system how it was pulled and how many rows came (a query with no rows says so); nothing from the model or the work record.
        // With no system pulled there is nothing to describe and no notes file is written (an empty one was read out as plant data).
        const notes = exportNotes(recipe);
        if (notes !== undefined) plainFiles.push({ name: 'export-notes.txt', rows: recipe.length, text: notes });
      }
      await breathe();
    }
    // 0.2.22 SX (owner's 8D review: the signals decide D4; „gleiche daten“): for an order, its machines' signals over its window from UNSaC as
    // one file for BOTH lanes, with the notes of what is not there
    if (!recordDone && qObj?.anchor?.tool === 'orderContext' && ctx0?.machineSignals !== undefined && ctx0.orderContext !== undefined) {
      // 0.3.0 (QA journey on rc1): order_context follows the order over the index's lists — made ahead in steps, not on its first ask
      await warmFollow(s);
      const ocOrder = String(qObj.anchor.args['order']);
      // K1 night 2: the order's follow with the event loop let through — in one go it held the main process over a second
      const oc = (ctx0.orderContextAsync !== undefined ? await ctx0.orderContextAsync(ocOrder) : ctx0.orderContext(ocOrder)).result;
      if (oc !== undefined) {
        // 0.3.0 (QA journey on rc1: 3 s stalls while Compare prepared): the order's records looked up in one pass over the records with
        // the event loop let through — before, a scan of every record (~225 k) for each of the order's ids
        const want = new Set((oc as { responses?: { ids?: string[] }[] }).responses?.flatMap((x) => x.ids ?? []) ?? []);
        const byId = new Map<string, ReturnType<NonNullable<ReturnType<Session['records']>>['all']>[number]>();
        let n = 0;
        // let the event loop through every few thousand records, so the window stays responsive while ~250 k records are scanned
        const RECORDS_PER_BREATH = 5000;
        for (const r of snapshot) { if (want.has(r.id) && !byId.has(r.id)) byId.set(r.id, r); if (++n % RECORDS_PER_BREATH === 0) await breathe(); }
        const sx = await signalsExport(oc as never, (id) => byId.get(id), (m, o) => ctx0.machineSignals!(m, o) as never);
        files.push(sx.file, { name: 'machine-signals-window-notes.txt', rows: sx.notes.length, text: sx.notes.join('\n') + '\n' });
        await breathe();
      }
    }
    // owner's 8D test 21.11.2026 on the laptop (right side: 9 calls timed out, no answer after 6 minutes, 101,082 rows given): with a work
    // record the right side gets the record's records and its signals view — not every system whole beside it (the old bulk load; its
    // scripts over 19,000 customer orders and 18,000 quants ran into the time limit). The site questions keep the whole systems.
    if (recordDone && wrSpec?.anchorType !== 'Site') {
      const keep = files.filter((f) => fromRecord.has(f.name) || /^machine-signals/.test(f.name));
      held.discarded.push(...files.filter((f) => !keep.includes(f)));
      files.length = 0; files.push(...keep);
    }
    await breathe();
    if (files.filter((f) => !f.name.startsWith('_')).every((f) => f.rows === 0)) return { ok: false, message: 'nothing loaded: the broker gave no records yet — connect and wait for the scan' };
    const check = qObj?.check ?? [];
    await breathe();
    let lanes: { plain: string; plant: string };
    let inputs: CompareInputs | undefined;
    try {
      // 0.2.21 the bridge to Claude for Manufacturing's compute engine: the plant lane's records named as the engine reads them, machines
      // resolved by the model (as resolve_name does)
      step('Preparing the two Claude sessions');
      const bridge = await takeBridge(bridgeReady);
      // context layer: the work record (with its notes) in the model lane, beside the bridge files
      if (bridge !== undefined) bridge.files.push(...recordPlant);
      lanes = await prepareLanes(join(env.claude.workDir, 'lanes'), files, join(claudeDirOf(env), 'unsac-context'), `http://127.0.0.1:${mcpHost?.port ?? mcpConfig().port}/mcp`, join(claudeDirOf(env), CFM), bridge, plainFiles);
      inputs = {
        plain: (plainFiles ?? files).filter((f) => !f.name.startsWith('_')).map((f) => ({ name: f.name, rows: f.rows, what: plainFiles !== undefined ? (f.name.startsWith('historian') ? 'historian export (raw machine names)' : wrSpec?.anchorType === 'Site' ? 'system export (all the Explorer read)' : 'system export (search by key)') : 'system export' })),
        plant: [...files.filter((f) => !f.name.startsWith('_')).map((f) => ({ name: f.name, rows: f.rows, what: fromRecord.has(f.name) ? 'records of the work record' : /^machine-signals-window/.test(f.name) && recordDone ? 'signals view of the work record' : 'system export (all the Explorer read)' })),
          ...(bridge?.files ?? []).map((f) => ({ name: f.name, rows: f.rows, what: f.name.startsWith('work-record') ? 'ISA-95 work record (paths)' : 'Claude for Manufacturing bridge' })),
          { name: 'MCP uns-explorer', rows: 0, what: 'UNS-as-Code tools: work_record, signals, limits, names' }],
        recipe,
        ...(recordOf !== undefined && wrSpec !== undefined ? { record: recordInput(wrSpec.spec, wrId, withKeyShortfall(recordOf, recipe)) } : {}),
      };
    } catch (e) { period.close(); dropExports([...files, ...(plainFiles ?? [])]); return { ok: false, message: `the sessions' folders could not be made: ${(e as Error).message}` }; }
    // the lanes hold their files now: the period's records and the large exports on disk are removed
    period.close();
    dropExports([...files, ...(plainFiles ?? [])]);
    const py = await env.claude.python?.().catch(() => undefined);
    step('Starting both Claude sessions');
    const r = startCompare({ claude, question: q, check, lanes, spawn: env.claude.spawn, ...(py !== undefined ? { python: py.cmd } : {}), ...(inputs !== undefined ? { inputs } : {}) });
    compareRun = r;
    // 0.2.22 rc8 (owner 21.11.2026 „ja“): both answers checked by the same rule — each ID against the work record, the rest against the hub
    // QA review rc2 (8D on the live demo broker): the record UNSaC could not build while preparing (a hub TIMEOUT) is asked again once both
    // answers are done — the plant lane's own work_record call got it then; the check runs against that record, or says why there is none
    if (ctxR !== undefined && wrSpec !== undefined && wrId !== '' && (recordOf !== undefined || recordWhy !== undefined)) {
      const cx = ctxR, spec = wrSpec;
      let rec: Record<string, unknown> = recordOf ?? {};
      let anchorEl: string | undefined;
      // 0.3.0 (QA journey on rc2: the app stalled 1.3 s right when an answer finished): each ID asked once per run (both answers name
      // most of the same IDs), the event loop let through between two IDs, the index's lists made ahead in steps (warmFollow) instead of on
      // the first follow
      const asked = new Map<string, Promise<boolean | 'anchor'>>();
      let warmed: Promise<void> | undefined;
      const exists0 = async (id: string): Promise<boolean | 'anchor'> => {
        await breathe();
        // a machine name the model resolves exists; the anchor machine under another name is the anchor (own breakdown run 21.11.: "cnc-001"
        // for the anchor cnc-01 was called unknown — a machine is no record)
        const el = cx.elementOf(id);
        if (el !== undefined) return el === anchorEl ? 'anchor' : true;
        await cx.fill?.('follow', { sourceId: '', id }).catch(() => []);
        await (warmed ??= warmFollow(s).catch(() => undefined));
        await breathe();
        const a = cx.follow('', id, 0);
        return a.result !== undefined || a.unknown.some((u) => /records have that key/.test(u.reason));
      };
      const exists = (id: string): Promise<boolean | 'anchor'> => { let p = asked.get(id); if (p === undefined) { p = exists0(id); asked.set(id, p); } return p; };
      // the record asked again once both answers are done; false when UNSaC still cannot build it (the check then says so)
      const askRecordAgain = async (st: Awaited<typeof r.done>): Promise<boolean> => {
        const again = await cx.workRecord!(recordRequest(spec, wrId, qObj));
        if (again.result === undefined) { r.annotate({ checking: false, claimsNote: `No work record to check the answers against: UNS-as-Code could not build it (${again.unknown.map((u) => u.reason).join('; ') || recordWhy}).` }); return false; }
        rec = again.result;
        if (recordStep !== undefined) recordStep.detail = `built after the answers: ${recordCountDetail(rec)}`;
        r.annotate({ checking: false, ...(st.inputs !== undefined ? { inputs: { ...st.inputs, record: recordInput(spec.spec, wrId, withKeyShortfall(rec, recipe)) } } : {}) });
        return true;
      };
      if (recordOf === undefined) r.annotate({ checking: true });
      void r.done.then(async (st) => {
        try {
          if (recordOf === undefined && !(await askRecordAgain(st))) return;
          anchorEl = typeof (rec['anchor'] as { id?: unknown } | undefined)?.id === 'string' ? cx.elementOf(String((rec['anchor'] as { id: string }).id)) : undefined;
          // each lane against its own files: an ID one side read in its exports is no invention of that side
          const givenTo = (lane: 'plain' | 'plant') => (ids: readonly string[]) => idsInFiles(lanes[lane], (st.inputs?.[lane] ?? []).filter((f) => f.rows > 0).map((f) => f.name), ids);
          const plain = await claimCheck(st.lanes.plain.text, rec, exists, undefined, givenTo('plain'));
          await breathe();
          const plant = await claimCheck(st.lanes.plant.text, rec, exists, undefined, givenTo('plant'));
          await breathe();
          // owner 22.11.2026: the core facts of the case from the record, and whether each answer states them — the same rule for both
          // 0.3.0 (QA journey on rc4: the app froze 24 s here — factCheck asks for the machine of every value of a 7,577-entry record): a lookup
          // in the model's name table, no resolve_name answer made per value
          const machineOf = (raw: string) => cx.elementOf(raw);
          // a type the record holds fewer of than the ERP gives by the same key is marked not whole, so it gives no count to score
          const recWithShortfall = withKeyShortfall(rec, recipe);
          // in slices, one answer after the other: both in one go held the app's window for as long as they take together
          const facts = { plain: await factCheckAsync(st.lanes.plain.text, recWithShortfall, machineOf), plant: await factCheckAsync(st.lanes.plant.text, recWithShortfall, machineOf) };
          r.annotate({ claims: { plain, plant }, facts });
        } catch (e) { r.annotate({ checking: false, claimsNote: `the check could not run: ${(e as Error).message}` }); }
      });
    }
    // owner 18.11.2026 "die videos zu 100% raus": a run is never recorded
    return { ok: true };
  }
  // what the evaluation pane says of a work record: its spec, anchor, counts, whether it is complete, its notes
  function recordInput(spec: string, anchor: string, rec: Record<string, unknown>): NonNullable<CompareInputs['record']> {
    return { spec, anchor, counts: (rec['counts'] ?? {}) as Record<string, number>, ...(typeof rec['complete'] === 'boolean' ? { complete: rec['complete'] } : {}), ...(Array.isArray(rec['notes']) ? { notes: (rec['notes'] as unknown[]).map(String) } : {}), ...(typeof rec['ms'] === 'number' ? { ms: rec['ms'] } : {}) };
  }
  // 0.2.19 (18.11.2026): the raw records per IT source and the machine signals as CSV, into dir only (made when missing)
  // 0.2.20 A3 (opts.linked): plus element_id / element_how per record, resolved by the MCP context's resolve_name (the same name table)
  // a large export lives in its own folder in the temp dir until it is copied: removed after the copy and on every way out (0.3.0)
  // 0.3.0 (QA journey on rc2: a stall right after the preparation, before the lanes start): removed without holding the app — a system's
  // whole export is a large file
  function dropExports(fs: readonly ExportFile[]): void { for (const f of fs) if (f.path !== undefined) void rm(dirname(f.path), { recursive: true, force: true }).catch(() => undefined); }
  async function exportsFor(dir: string, opts: { linked?: boolean } = {}): Promise<ExportsResult> {
    if (typeof dir !== 'string' || dir.trim() === '') return { ok: false, message: 'no folder to save into' };
    const s = session ?? offlineSession();
    if (s === undefined || model === undefined) return { ok: false, message: 'nothing loaded: load a model (and connect to the broker) first' };
    const ctx = opts.linked === true ? mcpContext() : undefined;
    if (opts.linked === true && ctx === undefined) return { ok: false, message: 'nothing loaded: load a model first' };
    const link = ctx !== undefined ? { resolve: (name: string) => ctx.elementOf(name), ref: { branch: model.model.tag.name, commit: model.model.tag.commit.slice(0, 7) } } : undefined;
    const files = await systemExports(s, model.model, model.site, link);
    if (files.filter((f) => !f.name.startsWith('_')).every((f) => f.rows === 0)) return { ok: false, message: 'nothing loaded: the broker gave no records or machine signals yet — connect and wait for the scan' };
    try {
      await mkdir(dir, { recursive: true });
      for (const f of files) await writeExport(f, join(dir, f.name));
    } catch (e) {
      return { ok: false, message: `not saved: ${(e as Error).message}` };
    } finally { dropExports(files); }
    return { ok: true, dir, files: files.map((f) => ({ name: f.name, rows: f.rows })) };
  }
  async function claudeAsset(kind: ClaudeAssetKind, target: string): Promise<ClaudeAssetResult> {
    if (!isClaudeAsset(kind)) return { ok: false, message: 'unknown file: the extension or the skill' };
    if (typeof target !== 'string' || target.trim() === '') return { ok: false, message: 'no place to save to' };
    try {
      writeFileSync(target, readFileSync(resolve(claudeDirOf(env), CLAUDE_ASSETS[kind])));
      return { ok: true, path: target };
    } catch (e) {
      return { ok: false, message: `not saved: ${(e as Error).message}` };
    }
  }
}
