// UNS-as-Code Explorer — stdio bridge for Claude Desktop (0.2.19, 18.11.2026). Claude Desktop runs local MCP servers over stdio; the Explorer
// app serves its read-only tools over Streamable HTTP on the loopback only. This forwards each JSON-RPC message from stdin to
// http://127.0.0.1:<port>/mcp and writes the answers (JSON or SSE) to stdout. No dependencies, no secret: the app keeps the access data.
'use strict';
const http = require('node:http');
const port = Number(process.env.UNS_EXPLORER_MCP_PORT) || 38795;
let session; // Mcp-Session-Id the app gives on initialize
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const fail = (id, message) => { if (id !== undefined && id !== null) out({ jsonrpc: '2.0', id, error: { code: -32000, message } }); };
function post(msg) {
  return new Promise((resolve) => {
    const body = JSON.stringify(msg);
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'content-length': Buffer.byteLength(body) };
    if (session) headers['mcp-session-id'] = session;
    const q = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers }, (r) => {
      const sid = r.headers['mcp-session-id']; if (typeof sid === 'string') session = sid;
      let buf = '';
      r.setEncoding('utf8');
      r.on('data', (c) => {
        buf += c;
        if ((r.headers['content-type'] || '').includes('text/event-stream')) {
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const ev = buf.slice(0, i); buf = buf.slice(i + 2);
            const data = ev.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
            if (data) { try { out(JSON.parse(data)); } catch { /* not JSON: skip */ } }
          }
        }
      });
      r.on('end', () => {
        if (!(r.headers['content-type'] || '').includes('text/event-stream') && buf.trim() !== '') { try { out(JSON.parse(buf)); } catch { fail(msg.id, `the Explorer answered ${r.statusCode}`); } }
        else if (r.statusCode >= 400) fail(msg.id, `the Explorer answered ${r.statusCode}`);
        resolve();
      });
    });
    q.on('error', () => { fail(msg.id, `the UNS-as-Code Explorer is not running on this computer (port ${port}) — start the app, load the model, then reconnect`); resolve(); });
    q.end(body);
  });
}
let chain = Promise.resolve();
let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  rest += c;
  let i;
  while ((i = rest.indexOf('\n')) >= 0) {
    const line = rest.slice(0, i).trim(); rest = rest.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    chain = chain.then(() => post(msg));
  }
});
