// Activation against the real issuer (0.2.21, opt-b3, 19.11.2026; asked by opt-81 for the LAN test): the contract on the wire, then the
// key it gives on the demo broker through the app's handlers. The code is read from a file, never printed; the key never printed.
//   ISSUER=<url> CODE_FILE=<file> [BROKER=wss://…] node --import tsx smoke/activation-live.ts
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocket as WsShim } from 'ws';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const url = process.env['ISSUER']!, code = readFileSync(process.env['CODE_FILE']!, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '')!;
const claims = (k: string) => JSON.parse(Buffer.from(k.split('.')[1]!, 'base64url').toString()) as { exp?: number; sub?: string; name?: string; nats?: { tags?: string[] } };
const post = async (body: Record<string, unknown>) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) as Record<string, unknown> }; };
const install = randomUUID();
const a = await post({ code, install, app: '0.2.21', os: 'linux' });
const k = typeof a.json['key'] === 'string' ? a.json['key'] as string : '';
const c = k ? claims(k) : {};
console.log('1 activate', a.status, 'keys', Object.keys(a.json).join(','), 'until', a.json['until'], 'demoUntil', a.json['demoUntil'], 'tags', JSON.stringify(c.nats?.tags), 'exp in min', c.exp ? Math.round((c.exp * 1000 - Date.now()) / 60000) : '-');
const b = await post({ code, install, app: '0.2.21', os: 'linux' });
const c2 = typeof b.json['key'] === 'string' ? claims(b.json['key'] as string) : {};
console.log('2 same install again', b.status, 'same identity (sub):', c.sub !== undefined && c.sub === c2.sub, 'same name:', c.name === c2.name);
console.log('3 wrong code', (await post({ code: 'not-the-code', install: randomUUID(), app: '0.2.21', os: 'linux' })).status);
console.log('4 bad request', (await post({ install })).status);
console.log('5 e-mail without consent accepted', (await post({ code, install: randomUUID(), app: '0.2.21', os: 'linux', email: 'test@example.invalid' })).status);
// the key on the demo broker through the app's handlers (a typed key, as the activation would store it)
const prof = mkdtempSync(join(tmpdir(), 'ux-actlive-'));
const h = createHandlers({ settingsFile: join(prof, 's.json') } as never) as unknown as Record<string, (...x: unknown[]) => Promise<any>>;
const r = await h['connect']!({ kind: 'nats', url: process.env['BROKER'] ?? DEFAULT_CONNECT.url, accessKey: k });
console.log('6 connect', JSON.stringify(r));
for (let i = 0; i < 60; i++) { const st = await h['status']!(); if (st.scan?.state === 'done') { console.log('7 scan done', st.topics, 'topics; edition', JSON.stringify(st.edition)); break; } await new Promise((x) => setTimeout(x, 1000)); }
await h['disconnect']!();
process.exit(0);
