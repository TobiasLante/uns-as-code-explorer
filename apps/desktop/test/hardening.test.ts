// Finding 13 oracle (security audit 0.2.14): the window shows one page and only that page may call the main process.
// src/main/guard.ts holds what main.ts wires to Electron: the allow-list of the one page (navigation), the sender check of every IPC
// handler, the permission handlers (deny all), DevTools off in a packaged build (preferences and menu). CSP and fuses: csp-fuses.test.ts.
// CONTRACT CHANGE (0.2.15, found running the packaged Electron 45 app): with the fuse grantFileProtocolExtraPrivileges off, a file://
// page cannot be loaded from app.asar (ERR_FILE_NOT_FOUND) — the page is served from the privileged scheme app://explorer/ (appFileFor
// maps a URL to a file of dist/, never outside it); CSP 'self' is then the app's own files, not every file:// on the disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, sep, win32 } from 'node:path';
import { APP_PAGE, appFileFor, contentTypeOf, denyAllPermissions, externalUrl, isAppFrame, isAppPage, menuTemplate, registerHandlers, windowPreferences } from '../src/main/guard.ts';
import { createHandlers } from '../src/main/handlers.ts';

const DIST = '/opt/UNS-as-Code Explorer/resources/app.asar/dist';
const WINDIST = 'C:\\Users\\Müller\\AppData\\Local\\Programs\\UNS-as-Code Explorer\\resources\\app.asar\\dist';
const APP = APP_PAGE;

test('the page is app://explorer/index.html', () => {
  assert.equal(APP_PAGE, 'app://explorer/index.html');
});

test('isAppPage: the exact page of the app, nothing else (a fragment is the same page)', () => {
  assert.equal(isAppPage(APP), true);
  assert.equal(isAppPage(APP + '#'), true, 'a click on href="#" stays the page');
  assert.equal(isAppPage(APP + '#top'), true);
  assert.equal(isAppPage('app://explorer/./index.html'), true, 'the same page, written otherwise');
  for (const url of [
    APP + '?x=1', 'app://explorer/other.html', 'app://explorer/index.html.evil', 'app://explorer/', 'app://explorer/index%2Ehtml', 'app://explorer/fonts/../x.html',
    'app://evil/index.html', 'app://explorer.evil.example/index.html', 'app://user:pw@explorer/index.html', 'app://explorer:1/index.html',
    'file:///opt/UNS-as-Code%20Explorer/resources/app.asar/dist/index.html', 'file:///etc/passwd',
    'https://github.com/', 'http://127.0.0.1/index.html', 'about:blank', 'data:text/html,<p>x', 'javascript:alert(1)', 'devtools://devtools/bundled/inspector.html',
    'chrome://gpu', 'chrome-error://chromewebdata/', '', 'not a url',
  ]) assert.equal(isAppPage(url), false, url);
  assert.equal(isAppPage(undefined), false);
  assert.equal(isAppPage(null), false);
});

test('appFileFor: a URL of the page maps to a file of dist/ — never outside it, never another host', () => {
  assert.equal(appFileFor('app://explorer/index.html', DIST, 'linux'), join(DIST, 'index.html'));
  assert.equal(appFileFor('app://explorer/fonts/inter-latin-400-normal.woff2', DIST, 'linux'), join(DIST, 'fonts', 'inter-latin-400-normal.woff2'));
  assert.equal(appFileFor('app://explorer/renderer.js#x', DIST, 'linux'), join(DIST, 'renderer.js'));
  assert.equal(appFileFor('app://explorer/index.html', WINDIST, 'win32'), win32.join(WINDIST, 'index.html'));
  for (const url of [
    'app://explorer/..%2F..%2F..%2Fetc%2Fpasswd', 'app://explorer/%2e%2e%2f%2e%2e%2fetc/passwd', 'app://explorer/fonts%2F..%2F..%2F..%2Fx',
    'app://evil/index.html', 'file:///etc/passwd', 'https://explorer/index.html', 'app://explorer/', 'app://explorer/a%00b', 'app://explorer/%E0%A4%A', 'not a url',
  ]) assert.equal(appFileFor(url, DIST, 'linux'), undefined, url);
  for (const url of ['app://explorer/../../etc/passwd', 'app://explorer/%2e%2e/%2e%2e/etc/passwd']) {
    const f = appFileFor(url, DIST, 'linux');
    assert.ok(f === undefined || f.startsWith(DIST + sep), `${url} → ${f}`);
  }
  assert.equal(appFileFor('app://explorer/..%5C..%5C..%5CWindows%5Cwin.ini', WINDIST, 'win32'), undefined, 'a backslash is a separator on Windows');
});

test('contentTypeOf: the types the page loads', () => {
  assert.deepEqual(['index.html', 'renderer.js', 'style.css', 'icon.svg', 'icon.png', 'fonts/x.woff2', 'renderer.js.map', 'x.bin'].map(contentTypeOf),
    ['text/html; charset=utf-8', 'text/javascript; charset=utf-8', 'text/css; charset=utf-8', 'image/svg+xml', 'image/png', 'font/woff2', 'application/json', 'application/octet-stream']);
});

test('isAppFrame: the app page in the top frame only; a subframe, a missing or a disposed frame is refused', () => {
  assert.equal(isAppFrame({ url: APP, parent: null }), true);
  assert.equal(isAppFrame({ url: APP + '#', parent: null }), true);
  assert.equal(isAppFrame({ url: APP, parent: { url: APP } }), false, 'a subframe, even with the app URL');
  assert.equal(isAppFrame({ url: 'https://evil.example/', parent: null }), false);
  assert.equal(isAppFrame(null), false);
  assert.equal(isAppFrame(undefined), false);
  const disposed = { get url(): string { throw new Error('Render frame was disposed before WebFrameMain could be accessed'); }, parent: null };
  assert.equal(isAppFrame(disposed), false);
});

test('registerHandlers: every handler is registered behind the sender check; a refused call never reaches it', async () => {
  const registered = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const ipc = { handle: (name: string, fn: (event: never, ...args: unknown[]) => unknown) => { registered.set(name, fn as (event: unknown, ...args: unknown[]) => unknown); } };
  const calls: string[] = [];
  registerHandlers(ipc, { settings: async () => { calls.push('settings'); return 'S'; }, connect: async (r: unknown) => { calls.push(JSON.stringify(r)); return 'C'; } });
  assert.deepEqual([...registered.keys()].sort(), ['connect', 'settings']);
  const app = { senderFrame: { url: APP, parent: null } };
  assert.equal(await registered.get('settings')!(app), 'S');
  assert.equal(await registered.get('connect')!(app, { kind: 'nats' }), 'C');
  for (const evil of [{ senderFrame: { url: 'https://evil.example/', parent: null } }, { senderFrame: { url: APP, parent: {} } }, { senderFrame: null }, {}, { senderFrame: { url: 'file:///tmp/x.html', parent: null } }, { senderFrame: { url: 'app://evil/index.html', parent: null } }]) {
    await assert.rejects(async () => registered.get('settings')!(evil), /refused/, JSON.stringify(evil));
  }
  assert.deepEqual(calls, ['settings', '{"kind":"nats"}'], 'only the app page reached the handlers');
  // the app's real handler set: every one of them goes through the check
  const all = new Map<string, unknown>();
  registerHandlers({ handle: (name: string, fn: unknown) => { all.set(name, fn); } }, createHandlers());
  assert.deepEqual([...all.keys()].sort(), Object.keys(createHandlers()).sort());
  await assert.rejects(async () => (all.get('settings') as (e: unknown) => Promise<unknown>)({ senderFrame: null }), /refused/);
});

test('denyAllPermissions: every permission request and check is denied', () => {
  let request: ((wc: unknown, permission: string, callback: (granted: boolean) => void, details: unknown) => void) | undefined;
  let check: ((wc: unknown, permission: string, origin: string, details: unknown) => boolean) | undefined;
  denyAllPermissions({ setPermissionRequestHandler: (h) => { request = h ?? undefined; }, setPermissionCheckHandler: (h) => { check = h ?? undefined; } });
  for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'openExternal', 'fullscreen', 'hid', 'serial', 'usb', 'midiSysex', 'pointerLock', 'unknown']) {
    let granted: boolean | undefined;
    request!({}, p, (g) => { granted = g; }, {});
    assert.equal(granted, false, `request ${p}`);
    assert.equal(check!({}, p, APP, {}), false, `check ${p}`);
  }
});

test('windowPreferences: isolated and sandboxed; DevTools only in a development build', () => {
  const packaged = windowPreferences('/app/dist', true);
  assert.equal(packaged.devTools, false);
  assert.equal(windowPreferences('/app/dist', false).devTools, true);
  assert.deepEqual([packaged.contextIsolation, packaged.sandbox, packaged.nodeIntegration, packaged.webviewTag, packaged.preload], [true, true, false, false, join('/app/dist', 'preload.cjs')]);
});

test('menuTemplate: a packaged build has no menu entry that opens DevTools; copy and paste stay', () => {
  type Item = { role?: string; submenu?: Item[] };
  const roles = (items: Item[]): string[] => items.flatMap((i) => [...(i.role ? [i.role.toLowerCase()] : []), ...(Array.isArray(i.submenu) ? roles(i.submenu) : [])]);
  for (const platform of ['linux', 'win32', 'darwin']) {
    const r = roles(menuTemplate(true, platform) as Item[]);
    assert.ok(!r.includes('toggledevtools') && !r.includes('viewmenu') && !r.includes('forcereload'), `${platform}: ${r.join(',')}`);
    assert.ok(r.includes('editmenu'), `${platform}: the edit menu (copy, paste)`);
  }
  assert.ok(roles(menuTemplate(false, 'linux') as Item[]).includes('toggledevtools'), 'a development build keeps DevTools');
});

test('externalUrl: only https leaves for the system browser', () => {
  assert.equal(externalUrl('https://github.com/TobiasLante/uns-as-code-explorer/releases/latest'), true);
  for (const u of ['http://github.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'ms-msdt:/id', 'https://', 'not a url', '']) assert.equal(externalUrl(u), false, u);
});
