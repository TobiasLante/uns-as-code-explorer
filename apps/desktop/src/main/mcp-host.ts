// 0.2.19 (18.11.2026, owner: "den mcp server 'offen' haben, wenn jemand die app startet"): the app serves the read-only MCP tools of
// @uns-explorer/mcp on the loopback (http://127.0.0.1:<port>/mcp, Streamable HTTP, no token) from ITS session and model — the broker
// connection and the secrets stay in the app, Claude gets answers only. The plugin's .mcp.json points here (DEFAULT_MCP_PORT).
import { startHttpHost } from '@uns-explorer/mcp/http';
import type { McpHost, McpHostOptions } from '@uns-explorer/mcp/http';

export type { McpCall, McpHost } from '@uns-explorer/mcp/http';
export { callTool, listTools, DEFAULT_MCP_PORT } from '@uns-explorer/mcp/http';

/** listens on 127.0.0.1 only; context() is asked per call (undefined: no model loaded); a port in use rejects, naming the port */
export function startMcpHost(o: McpHostOptions): Promise<McpHost> {
  // 0.2.19 (18.11.2026): the app's window keeps it running — the host alone never holds the process (the app quits when its window closes)
  return startHttpHost({ ...o, unref: true });
}
