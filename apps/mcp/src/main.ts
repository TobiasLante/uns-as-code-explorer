#!/usr/bin/env node
// UNS-as-Code Explorer — MCP server over stdio (feat/mcp). Headless: no Electron, no window, the desktop main process is not used.
//   uns-explorer-mcp [mcp] --model <folder|git URL>@<tag|branch> [--site <site>] [--broker wss://…] [--access-key-file <file>] [--creds <file>]
//                         [--cache <dir>]   (access key also from UNS_EXPLORER_ACCESS_KEY; secrets never as an argument)
//                         [--replay <recording.jsonl>]   instead of --broker: a recording in the fixtures/hub form, deterministic (skill evals)
//                         [--http [port]]   0.2.19 (18.11.2026): instead of stdio, Streamable HTTP on http://127.0.0.1:<port>/mcp (default 38795, the
//                                           port of the plugin's .mcp.json and of the desktop app — so evals reach a replay as they reach the app;
//                                           the app must not run then). 0 = any free port, printed to stderr as "listening on <url>"
// Read only: it never publishes to the broker and never writes to the model git. stdout is the MCP protocol; every note goes to stderr.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_MCP_PORT, startHttpHost } from '@uns-explorer/mcp/http';
import type { ConnectOptions, Connector } from '@uns-explorer/connector-api';
import { createNatsConnector } from '@uns-explorer/connector-nats';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createUnsContext } from '@uns-explorer/mcp';
import type { FillPort, HistoryPort, ModelRef } from '@uns-explorer/mcp';
import { fetchRemote, loadModel, openRepo, parseModelSource } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createServer } from './server.ts';

const VERSION = '0.1.0';
const log = (...a: unknown[]) => { process.stderr.write(`[uns-explorer-mcp] ${a.map(String).join(' ')}\n`); };
// nothing may write to stdout but the protocol
console.log = (...a: unknown[]) => log(...a);
console.info = console.log;

export interface Args { model: string; ref?: string; site?: string; broker?: string; replay?: string; accessKeyFile?: string; creds?: string; cache: string; http?: number }

export function parseArgs(argv: string[]): Args {
  const a = argv[0] === 'mcp' ? argv.slice(1) : argv;
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 && i + 1 < a.length ? a[i + 1] : undefined; };
  for (const secret of ['--access-key', '--password', '--token']) if (a.includes(secret)) throw new Error(`${secret} is not taken as an argument (it would show in the process list) — use --access-key-file or UNS_EXPLORER_ACCESS_KEY`);
  const m = get('--model');
  if (m === undefined) throw new Error('--model <folder|git URL>@<tag|branch> is needed');
  // the ref after the LAST "@" (a folder or https URL carries none of its own)
  const at = m.lastIndexOf('@');
  // 0.2.19 F5 (18.11.2026, owner: nothing hardcoded): no default site — absent, the model's only site is taken (main)
  const out: Args = { model: at > 0 ? m.slice(0, at) : m, cache: get('--cache') ?? join(homedir(), '.cache', 'uns-explorer-mcp', 'models') };
  if (at > 0) out.ref = m.slice(at + 1);
  const site = get('--site');
  if (site !== undefined) out.site = site;
  const b = get('--broker'), k = get('--access-key-file'), c = get('--creds'), r = get('--replay');
  if (b !== undefined && r !== undefined) throw new Error('--broker and --replay exclude each other: read a live broker or a recording');
  if (b !== undefined) out.broker = b;
  if (r !== undefined) out.replay = r;
  if (k !== undefined) out.accessKeyFile = k;
  if (c !== undefined) out.creds = c;
  // 0.2.19: --http [port] — the port optional (the next argument when it is a number)
  const hi = a.indexOf('--http');
  if (hi >= 0) {
    const p = a[hi + 1];
    if (p === undefined || p.startsWith('--')) out.http = DEFAULT_MCP_PORT;
    else if (/^\d+$/.test(p) && Number(p) < 65536) out.http = Number(p);
    else throw new Error(`--http ${p}: a port number is needed (or none for ${DEFAULT_MCP_PORT})`);
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const src = parseModelSource(args.model);
  if (src.kind === 'broker') throw new Error('the model that comes over the broker is read by the Explorer app only: name a model folder or git URL with --model');
  let repo;
  let ref = args.ref;
  if (src.kind === 'folder') repo = openRepo(src.dir, { localFirst: true });
  else {
    const r = await fetchRemote(src, args.cache);
    if (r.offline) log(`model git offline (${r.offline.reason}): the cached clone is used`);
    repo = openRepo(r.dir);
    ref ??= src.ref;
  }
  if (ref === undefined) throw new Error('name the release tag or branch: --model <…>@<tag|branch>');
  const version = (await repo.tags()).find((t) => t.name === ref) ?? (await repo.branch(ref));
  if (version === undefined) throw new Error(`${ref} is no tag or branch of ${args.model}`);
  const model = await loadModel(repo, version);
  // 0.2.19 F5: without --site the model's only site; several (or none) ⇒ say which there are
  const names = model.sites.map((s) => s.name);
  if (args.site === undefined && names.length !== 1) throw new Error(names.length === 0 ? 'the model has no site' : `the model has ${names.length} sites (${names.join(', ')}): name one with --site`);
  const siteName = args.site ?? names[0]!;
  if (!names.includes(siteName)) throw new Error(`site ${siteName} is not in the model (${names.join(', ')})`);
  if (model.compat && !model.compat.ok) log(`this Explorer is older than the model: ${model.compat.lines.join(' · ')}`);
  const standard = model.standard?.json['version'];
  const mref: ModelRef = { branch: ref, commit: version.commit.slice(0, 7), standard: typeof standard === 'string' ? standard : '' };

  const connector: Connector = args.broker !== undefined ? createNatsConnector() : ({} as Connector);
  const session = createSession({ connector, decoders: [jsonDecoder], separator: '.' });
  if (args.broker !== undefined) {
    const opts: ConnectOptions = { url: args.broker };
    const key = args.accessKeyFile !== undefined ? readFileSync(args.accessKeyFile, 'utf8').trim() : process.env['UNS_EXPLORER_ACCESS_KEY']?.trim();
    if (key) opts.accessKey = key;
    if (args.creds !== undefined) opts.credsFile = args.creds;
    await session.start(opts);
    log(`connected to ${args.broker}; the records fill in while the broker is scanned`);
  }
  session.setModel(model, siteName);
  // 0.7.2-j J5c: where record_history reads the versions of a record subject — live: the connector (BUSINESS keeps up to 100 per subject);
  // a replay: every message of that subject in the recording, consecutive equal Nats-Msg-Id folded like the connector does
  let history: HistoryPort | undefined;
  if (args.broker !== undefined && connector.historyOf !== undefined) history = async (subject) => (await connector.historyOf!(subject)) ?? [];
  if (args.replay !== undefined) {
    const bySubject = new Map<string, { seq: number; receivedAt: number; msgId: string; payload: Uint8Array; repeats: number }[]>();
    history = async (subject) => bySubject.get(subject) ?? [];
    for (const line of readFileSync(args.replay, 'utf8').split('\n')) {
      if (line.trim() === '') continue;
      const m = JSON.parse(line) as { seq?: number; time: string; subject: string; headers?: Record<string, string | string[]>; data: string; encoding?: string };
      const h = m.headers?.['Nats-Msg-Id'];
      const msgId = (Array.isArray(h) ? h[0] : h) ?? '';
      const list = bySubject.get(m.subject) ?? [];
      const last = list.at(-1);
      if (last !== undefined && msgId !== '' && last.msgId === msgId) last.repeats++;
      else list.push({ seq: m.seq ?? list.length, receivedAt: Date.parse(m.time), msgId, payload: m.encoding === 'base64' ? Buffer.from(m.data, 'base64') : Buffer.from(m.data, 'utf8'), repeats: 0 });
      bySubject.set(m.subject, list);
    }
  }
  if (args.replay !== undefined) {
    // a recording ({stream, seq, time, subject, headers, data, encoding}) goes into the session as the tests do: receivedAt = time
    let n = 0;
    for (const line of readFileSync(args.replay, 'utf8').split('\n')) {
      if (line.trim() === '') continue;
      const m = JSON.parse(line) as { stream?: string; time: string; subject: string; data: string; encoding?: string };
      const payload = m.encoding === 'base64' ? Buffer.from(m.data, 'base64') : Buffer.from(m.data, 'utf8');
      session.ingest({ topic: m.subject, payload, receivedAt: Date.parse(m.time), ...(m.stream !== undefined ? { meta: { stream: m.stream } } : {}) });
      n++;
    }
    log(`replay ${args.replay}: ${n} messages`);
  } else if (args.broker === undefined) log('no broker: model only (joined records and follow stay empty)');
  log(`model ${mref.branch} @${mref.commit} (standard ${mref.standard}), site ${siteName}`);

  // F4: the scan of the broker as the loading port (no broker: none — a replay is read whole before the server answers)
  const loading = args.broker !== undefined ? () => { const sc = connector.info().scan; return sc === undefined ? undefined : sc.state === 'done' ? { state: 'done' as const } : { state: 'scanning' as const, done: sc.done, streams: sc.streams }; } : undefined;
  // 0.2.19 F5 (18.11.2026): what a record answer loads before it answers — live only (a replay is read whole): the record by its key
  // (session.loadRecords → connector.readLast), a source whole, the newest first (session.loadSource → connector.readNewest)
  const fill: FillPort | undefined = args.broker !== undefined ? {
    record: async (sourceId, id) => session.loadRecords([{ sourceId, id }]),
    source: async (sourceId, o) => session.loadSource(sourceId, o),
    indexed: async (n, v) => session.loadIndexed(n, v),
  } : undefined;
  // 0.2.21 F10: the model's git history — the limits in force at a time
  const modelHistory = repo.history !== undefined ? (path: string, max: number) => repo.history!(mref.branch, path, max) : undefined;
  const ctx = createUnsContext(session, mref, { ...(history !== undefined ? { history } : {}), ...(loading !== undefined ? { loading } : {}), ...(fill !== undefined ? { fill } : {}), ...(modelHistory !== undefined ? { modelHistory } : {}) });
  if (args.http !== undefined) {
    // 0.2.19: the loopback HTTP host of the desktop app, on this context
    const host = await startHttpHost({ context: () => ctx, port: args.http, version: VERSION });
    log(`listening on http://127.0.0.1:${host.port}/mcp`);
    const stopHttp = async () => { await host.close().catch(() => undefined); if (args.broker !== undefined) await session.stop().catch(() => undefined); process.exit(0); };
    process.on('SIGINT', () => { void stopHttp(); });
    process.on('SIGTERM', () => { void stopHttp(); });
    return;
  }
  const server = createServer(ctx, VERSION);
  await server.connect(new StdioServerTransport());
  const stop = async () => { await server.close().catch(() => undefined); if (args.broker !== undefined) await session.stop().catch(() => undefined); process.exit(0); };
  process.stdin.on('close', () => { void stop(); });
  process.on('SIGINT', () => { void stop(); });
  process.on('SIGTERM', () => { void stop(); });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('main.ts')) {
  main().catch((e: unknown) => { log((e as Error).message); process.exit(1); });
}
