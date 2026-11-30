// Activation as the shipped app does it (0.2.21, opt-b3, 19.11.2026): explorer-defaults.json with the activation (code + https endpoints, in
// order), the app's handlers: activate → settings → connect to the demo → status. Code and key never printed.
//   CODE_FILE=<file> ENDPOINTS=<url,url> node --import tsx smoke/activation-app.ts
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket as WsShim } from 'ws';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';
import { readFileSync as readSmokePkg } from 'node:fs';
// the app's own version (QA v0.3.0-rc1: a fixed 0.2.21 here showed "0.2.24 is available" over a 0.3.0 app in every screenshot)
const SMOKE_VERSION = (JSON.parse(readSmokePkg(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const code = readFileSync(process.env['CODE_FILE']!, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '')!;
const d = mkdtempSync(join(tmpdir(), 'ux-actapp-'));
writeFileSync(join(d, 'explorer-defaults.json'), JSON.stringify({ activation: { code, endpoints: process.env['ENDPOINTS']!.split(',') } }));
const crypt = { available: async () => true, encrypt: async (s: string) => Buffer.from('k:' + s).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) };
const h = createHandlers({ settingsFile: join(d, 's.json'), defaultsFile: join(d, 'explorer-defaults.json'), crypt, appVersion: SMOKE_VERSION } as never) as unknown as Record<string, (...x: unknown[]) => Promise<any>>;
console.log('1 before', JSON.stringify((await h['settings']!()).activation));
const t0 = Date.now();
const a = await h['activate']!({});
console.log('2 activate', JSON.stringify(a), `${Date.now() - t0} ms`);
const s = await h['settings']!();
console.log('3 after', JSON.stringify({ activation: s.activation, autoConnect: s.autoConnect, demoUntil: s.demoUntil, session: s.session }));
console.log('4 connect', JSON.stringify(await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })));
for (let i = 0; i < 60; i++) { const st = await h['status']!(); if (st.scan?.state === 'done') { console.log('5 scan done', st.topics, 'topics; edition', JSON.stringify(st.edition)); break; } await new Promise((x) => setTimeout(x, 1000)); }
await h['disconnect']!();
process.exit(0);
