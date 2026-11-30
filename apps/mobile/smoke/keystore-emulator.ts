// Security audit 0.2.14, finding 4, on a real Android: the tablet app's Keystore plugin (ExplorerSecrets) driven over the WebView's
// DevTools of a debug build on an emulator. PHASE=save seals made-up test values (random, never a real key), checks the sealed bytes
// and — with SAVE_PATH=1, once the shared handlers use the async Crypt — saves a connection with an access key through the app and reads
// the app's storage. PHASE=read, after the app was stopped and started again, opens what was sealed before (the key stayed in the
// Android Keystore) and reads the connection back.
//   where adb runs (the emulator host):
//     adb install -r app-debug.apk && adb shell am start -n com.unsascode.explorer/.MainActivity
//     adb forward tcp:9333 localabstract:webview_devtools_remote_$(adb shell pidof com.unsascode.explorer)
//   where Node 22 runs (with ssh -L 9333:127.0.0.1:9333 <emulator host> when that is another machine):
//     STATE=<file> PHASE=save [SAVE_PATH=1] node --import tsx smoke/keystore-emulator.ts
//     adb shell am force-stop com.unsascode.explorer, start it again, forward the new pid's socket
//     STATE=<file> PHASE=read [SAVE_PATH=1] node --import tsx smoke/keystore-emulator.ts
//     adb shell dumpsys package com.unsascode.explorer | grep -i backup        (the flags hold no ALLOW_BACKUP)
// Prints PASS/FAIL per step and never a test value; exit 1 on any FAIL.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const CDP = process.env['CDP'] ?? 'http://127.0.0.1:9333';
const PHASE = process.env['PHASE'] ?? 'save';
const STATE = process.env['STATE'] ?? 'keystore-emulator.state.json';
const SAVE_PATH = process.env['SAVE_PATH'] === '1';
const SETTINGS_KEY = 'fs:/settings/settings.json';   // apps/mobile/src/shim/fs.ts: the settings file lives in localStorage
const PROOF = 'keystore-proof';
let failed = 0;
const step = (ok: boolean, what: string, detail: unknown = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${detail === '' ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

// ---- a minimal DevTools client (Node 22: fetch + WebSocket built in) ----
const targets = await (await fetch(`${CDP}/json/list`)).json() as { type: string; url: string; webSocketDebuggerUrl?: string }[];
const page = targets.find((t) => t.type === 'page' && t.url.startsWith('https://localhost') && t.webSocketDebuggerUrl);
if (!page) { console.log('FAIL no app page on the DevTools socket', targets.map((t) => t.url)); process.exit(1); }
const wsUrl = new URL(page.webSocketDebuggerUrl!);
wsUrl.host = new URL(CDP).host;
const ws = new WebSocket(wsUrl.href);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
type Reply = { id: number; result?: { result?: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } } };
let seq = 0;
const waiting = new Map<number, (m: Reply) => void>();
ws.onmessage = (ev) => { const m = JSON.parse(String(ev.data)) as Reply; waiting.get(m.id)?.(m); waiting.delete(m.id); };
async function run<T>(expression: string): Promise<T> {
  const id = ++seq;
  const m = await new Promise<Reply>((ok) => { waiting.set(id, ok); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 30000 } })); });
  const ex = m.result?.exceptionDetails;
  if (ex) throw new Error((ex.exception?.description ?? ex.text).split('\n')[0]);
  return m.result?.result?.value as T;
}
const js = (v: unknown) => JSON.stringify(v);
const call = (method: string, o: unknown) => `Capacitor.nativePromise('ExplorerSecrets', ${js(method)}, ${js(o)})`;
const refused = async (expr: string): Promise<string | undefined> => { try { await run(expr); return undefined; } catch (e) { return (e as Error).message.slice(0, 80); } };

type State = { probe: string; sealed: string; key?: string };

// ---- 1 the plugin is there and its key works ----
step(await run<boolean>(`typeof Capacitor === 'object' && Capacitor.isPluginAvailable('ExplorerSecrets')`) === true, '1 the app has the Keystore plugin ExplorerSecrets');
const avail = await run<{ ok?: boolean }>(call('available', {})).catch((e: Error) => ({ error: e.message }));
step((avail as { ok?: boolean }).ok === true, '1 available(): the Keystore key seals and opens', avail);
if (failed > 0) { ws.close(); console.log(`${failed} FAILED`); process.exit(1); }

if (PHASE === 'save') {
  // ---- 2 the sealed bytes: iv | ciphertext | tag, a fresh IV each time, the value nowhere in them, opened again ----
  const probe = `probe-${randomBytes(12).toString('hex')}-Ü`;
  const r = await run<{ sealed: string; len: number; utf8: number; differ: boolean; back: boolean; plainInside: boolean; b64Inside: boolean }>(`(async () => {
    const p = ${js(probe)};
    const a = (await ${call('encrypt', { plain: probe })}).data;
    const b = (await ${call('encrypt', { plain: probe })}).data;
    const back = (await Capacitor.nativePromise('ExplorerSecrets', 'decrypt', { data: a })).plain;
    const raw = atob(a), bytes = String.fromCharCode(...new TextEncoder().encode(p)), b64 = btoa(bytes);
    return { sealed: a, len: raw.length, utf8: bytes.length, differ: a !== b, back: back === p, plainInside: raw.includes(bytes) || a.includes(p), b64Inside: a.includes(b64.slice(0, 16)) };
  })()`);
  step(r.len === 12 + r.utf8 + 16, '2 encrypt gives iv (12) | ciphertext | tag (16)', { bytes: r.len, plain: r.utf8 });
  step(!r.plainInside && !r.b64Inside, '2 the sealed data holds neither the value nor its base64');
  step(r.differ, '2 a fresh IV for every seal (the same value seals differently)');
  step(r.back, '2 decrypt opens it again (round trip)');
  // ---- 3 what 0.2.12–0.2.14 stored (the base64 of the text) and junk are refused, not handed out ----
  const old = btoa(`old-plain-access-key-${randomBytes(16).toString('hex')}`);
  const whyOld = await refused(call('decrypt', { data: old }));
  step(whyOld !== undefined, '3 a value stored in plain by 0.2.12–0.2.14 is refused (dropped, entered once more)', whyOld ?? 'opened!');
  step((await refused(call('decrypt', { data: 'not base64 !' }))) !== undefined, '3 junk is refused');
  const state: State = { probe, sealed: r.sealed };
  // ---- 4 the save path: a connection with an access key, as the person saves it ----
  if (SAVE_PATH) {
    const key = `test-access-key-${randomBytes(24).toString('hex')}`;
    state.key = key;
    const saved = await run<{ ok: boolean }>(`window.explorer.saveConnection(${js(PROOF)}, { kind: 'nats', url: 'wss://keystore-proof.invalid', accessKey: ${js(key)} })`);
    step(saved?.ok === true, '4 saveConnection with an access key', saved);
    const s = await run<{ enc?: string; plainField: boolean; anywhere: boolean; b64Anywhere: boolean; len: number }>(`(() => {
      const k = ${js(key)}, b64 = btoa(k);
      const file = JSON.parse(localStorage.getItem(${js(SETTINGS_KEY)}) ?? '{}');
      const c = (file.connections ?? []).find((x) => x.name === ${js(PROOF)})?.connect ?? {};
      const all = Object.keys(localStorage).map((n) => localStorage.getItem(n) ?? '').join('\\n');
      return { enc: c.accessKeyEnc, plainField: 'accessKey' in c, anywhere: all.includes(k), b64Anywhere: all.includes(b64.slice(0, 24)), len: typeof c.accessKeyEnc === 'string' ? atob(c.accessKeyEnc).length : -1 };
    })()`);
    step(typeof s.enc === 'string' && !s.plainField, '4 the app storage holds accessKeyEnc only (no accessKey field)');
    step(!s.anywhere && !s.b64Anywhere, '4 neither the key nor its base64 anywhere in the app storage (localStorage)');
    step(s.len === 12 + key.length + 16, '4 accessKeyEnc is the sealed form (iv | ciphertext | tag)', { bytes: s.len });
    if (typeof s.enc === 'string') step((await run<string>(`${call('decrypt', { data: s.enc })}.then((r) => r.plain)`)) === key, '4 the Keystore opens the stored accessKeyEnc to the key');
  }
  writeFileSync(STATE, JSON.stringify(state));
} else {
  // ---- 5 after the restart: the key in the Android Keystore is the same — what was sealed before opens ----
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as State;
  const back = await run<string>(`${call('decrypt', { data: state.sealed })}.then((r) => r.plain)`).catch((e: Error) => `error ${e.message}`);
  step(back === state.probe, '5 after the restart the value sealed before opens (the key stayed in the Keystore)');
  if (SAVE_PATH && state.key !== undefined) {
    const r = await run<{ listed: boolean; key?: boolean; has?: boolean; stored: string | null; keychain?: boolean }>(`(async () => {
      const s = await window.explorer.settings();
      const c = (s.connections ?? []).find((x) => x.name === ${js(PROOF)});
      const file = JSON.parse(localStorage.getItem(${js(SETTINGS_KEY)}) ?? '{}');
      const enc = (file.connections ?? []).find((x) => x.name === ${js(PROOF)})?.connect?.accessKeyEnc ?? null;
      return { listed: c !== undefined, key: c?.connect?.accessKey === undefined ? undefined : c.connect.accessKey === ${js(state.key)}, has: c?.connect?.hasAccessKey ?? c?.hasAccessKey, stored: enc, keychain: s.keychain };
    })()`);
    step(r.listed, '5 settings() after the restart lists the saved connection');
    step(r.keychain !== false, '5 the page is told the keychain works (settings().keychain, where the handlers say it)', { keychain: r.keychain });
    step(r.key === true || (r.key === undefined && r.has === true), '5 the app reads the access key back (or knows it has it — secrets stay out of the page)', { key: r.key, has: r.has });
    if (r.stored !== null) step((await run<string>(`${call('decrypt', { data: r.stored })}.then((x) => x.plain)`)) === state.key, '5 the stored accessKeyEnc opens to the key after the restart');
    await run(`window.explorer.deleteConnection(${js(PROOF)})`);
  }
}
ws.close();
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
