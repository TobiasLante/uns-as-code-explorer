// 0.2.19 (18.11.2026, owner: "der user startet die app … claude mit dem skill verbindet sich automatisch"): the MCP server over Streamable
// HTTP on the loopback only (127.0.0.1, path /mcp), no token — the desktop app's host and apps/mcp --http. Stateless: each POST gets its own
// server and transport, so any number of Claude sessions may call at once. A foreign Host (DNS rebinding) or Origin (a web page) → 403.
import { createServer as httpServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './server.ts';
import type { ContextAt } from './server.ts';

export interface McpCall { at: number; tool: string; args: Record<string, unknown> }
export interface McpHost { port: number; close(): Promise<void>; calls(): McpCall[] }
export interface McpHostOptions {
  /** asked at each call: undefined = no model loaded; 'off' (0.2.19, 18.11.2026) = the plant context switched off in the app */
  context: ContextAt;
  /** 0 = any free port */
  port: number;
  version: string;
  /** 0.2.19 (18.11.2026): the listener never keeps the process alive on its own (the desktop app: its window does; apps/mcp --http: not set) */
  unref?: boolean;
  /** 0.2.21: the skill's working rules for the instructions (see ServerOptions.guide) */
  guide?: string;
}
const MAX_CALLS = 50;
/** how long an idle kept-alive connection of the MCP client stays open (Node's default, 5 s, is shorter than a client's think between calls) */
export const KEEP_ALIVE_MS = 120_000;
/** the port the plugin's .mcp.json names (UNS_EXPLORER_MCP_PORT overrides it there) */
export const DEFAULT_MCP_PORT = 38795;

const refuse = (res: ServerResponse, status: number, message: string) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
};

export function startHttpHost(o: McpHostOptions): Promise<McpHost> {
  const log: McpCall[] = [];
  const onCall = (tool: string, args: Record<string, unknown>) => { log.unshift({ at: Date.now(), tool, args }); if (log.length > MAX_CALLS) log.length = MAX_CALLS; };
  let port = o.port;
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!hosts.includes((req.headers.host ?? '').toLowerCase())) return refuse(res, 403, 'forbidden: the host is not the loopback');
    const origin = req.headers.origin;
    if (origin !== undefined && !hosts.some((h) => origin.toLowerCase() === `http://${h}`)) return refuse(res, 403, 'forbidden: a foreign origin');
    if ((req.url ?? '').split('?')[0] !== '/mcp') return refuse(res, 404, 'not found: the MCP endpoint is /mcp');
    if (req.method !== 'POST') return refuse(res, 405, 'method not allowed: stateless, POST only');
    const server = createServer(o.context, o.version, { onCall, ...(o.guide !== undefined ? { guide: o.guide } : {}) });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  };
  const http = httpServer((req, res) => { handle(req, res).catch((e: unknown) => { if (!res.headersSent) refuse(res, 500, (e as Error).message); else res.end(); }); });
  // own run 23.11.2026 (PROD, NCR question): Claude Code's work_record call ended "ECONNRESET: The socket connection was closed unexpectedly"
  // — Node closes an idle kept-alive socket after 5 s, while the client reuses it after a longer think; the idle socket is kept 2 minutes
  http.keepAliveTimeout = KEEP_ALIVE_MS;
  http.headersTimeout = KEEP_ALIVE_MS + 5000;
  return new Promise((resolve, reject) => {
    http.once('error', (e: NodeJS.ErrnoException) => {
      reject(new Error(e.code === 'EADDRINUSE' ? `port ${o.port} is in use — another program (or another Explorer) listens on it; pick another port` : `port ${o.port}: ${e.message}`));
    });
    http.listen(o.port, '127.0.0.1', () => {
      port = (http.address() as { port: number }).port;
      if (o.unref === true) http.unref();
      resolve({
        port,
        calls: () => log.map((c) => ({ ...c })),
        close: () => new Promise<void>((r) => { http.close(() => r()); http.closeAllConnections(); }),
      });
    });
  });
}

/** 0.2.19 (18.11.2026): one tool call as a client would make it (in memory, no port) — the JSON answer a client gets ("try it") */
export async function callTool(context: ContextAt, version: string, tool: string, args: Record<string, unknown>): Promise<unknown> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer(context, version);
  await server.connect(a);
  const client = new Client({ name: 'uns-explorer-try', version });
  await client.connect(b);
  try {
    const r = await client.callTool({ name: tool, arguments: args });
    const text = (r.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === 'text')?.text;
    if (r.isError === true) return { error: text ?? 'the tool failed' };
    return text !== undefined ? JSON.parse(text) as unknown : r;
  } finally {
    await client.close();
    await server.close();
  }
}

/** 0.2.19: the tools the server offers, with their input fields (for the app's "try a tool") */
export async function listTools(version: string): Promise<{ name: string; title?: string; description?: string; inputSchema: unknown }[]> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer(() => undefined, version);
  await server.connect(a);
  const client = new Client({ name: 'uns-explorer-try', version });
  await client.connect(b);
  try {
    return (await client.listTools()).tools.map((t) => ({ name: t.name, ...(t.title !== undefined ? { title: t.title } : {}), ...(t.description !== undefined ? { description: t.description } : {}), inputSchema: t.inputSchema }));
  } finally {
    await client.close();
    await server.close();
  }
}
