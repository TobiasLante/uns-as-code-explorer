// UNS-as-Code Explorer — the Electron main process. Read only: it never publishes and never writes to the model git.
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, session, shell } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHandlers, MAIN_ONLY } from './handlers.ts';
import { keychainFrom } from './keychain.ts';
import { createBrowserTrust, createFreshProbe, fingerprintOf, trustSystemCertificates, wireMainNet } from './net-route.ts';
import { callTool, DEFAULT_MCP_PORT, listTools, startMcpHost } from './mcp-host.ts';
import { spawn } from 'node:child_process';
import { detectPython, findClaude } from './compare-run.ts';
import { execFile } from 'node:child_process';
import { APP_PAGE, APP_SCHEME, appFileFor, contentTypeOf, denyAllPermissions, externalUrl, isAppPage, menuTemplate, registerHandlers, windowPreferences } from './guard.ts';

// finding 13: the one page of the app comes from app://explorer/ — the files of dist/ (in app.asar), nothing else. A scheme of its own:
// with the fuse grantFileProtocolExtraPrivileges off a file:// page cannot be loaded from app.asar, and CSP 'self' is then the app's
// files, not the disk. Standard + secure: an origin of its own (the page's localStorage), a secure context.
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }]);

// Company networks: the system's certificate store (a company's TLS inspection puts its root there) and, before each outgoing
// connection, the route the system gives that URL (Windows proxy settings, PAC, bypass list) — as a browser does (net-route.ts)
trustSystemCertificates();
// Chains Chromium validated (net::OK) per host; Node's websocket and fetch add them to their trust list
const validated = new Map<string, string[]>();
// Leaf fingerprint Chromium validated per host; Node accepts a failed chain check only for this certificate
const leafOf = new Map<string, string>();
// The chain walk below goes from the leaf up through issuerCert and stops at 10 certificates (a guard against a looping issuer chain) or
// at a self-issued root (its issuerCert is itself), so the root is the last entry. A leaf that is not a PEM gets no fingerprint, so no verdict.
const recordVerdicts = (s: Electron.Session) => s.setCertificateVerifyProc((req, done) => {
  if (req.verificationResult === 'net::OK') { const chain: string[] = []; for (let c: Electron.Certificate | undefined = req.validatedCertificate; c !== undefined && chain.length < 10; c = c.issuerCert === c ? undefined : c.issuerCert) chain.push(c.data); validated.set(req.hostname, chain); try { leafOf.set(req.hostname, fingerprintOf(req.certificate.data)); } catch { /* not a PEM: no verdict for it */ } }
  done(-3);   // Chromium's own verdict stands
});
void app.whenReady().then(() => recordVerdicts(session.defaultSession));
// the browser looks at a host now, over a new connection in a session of the host's own (in memory only), so that its verify proc above
// always runs and records what Chromium validated (net-route.ts createFreshProbe)
const probe = createFreshProbe(async (host) => { await app.whenReady(); const s = session.fromPartition(`trust:${host}`); recordVerdicts(s); return s; });
const browserTrust = createBrowserTrust(probe, (host) => validated.get(host));
// A long-running session must not stay refused after a certificate changes (e.g. a reconnect): the browser's verdict is asked again
// when it does not vouch for the certificate the host shows now, and it holds through the system's proxy too (net-route.ts wireMainNet)
const netRoute = wireMainNet({
  resolve: async (url) => { await app.whenReady(); return session.defaultSession.resolveProxy(url); },
  view: (host) => { const leaf = leafOf.get(host), chain = validated.get(host); return { ...(leaf !== undefined ? { leaf } : {}), ...(chain !== undefined ? { chain } : {}) }; },
  ask: (host, port) => probe(`https://${host.includes(':') ? `[${host}]` : host}${port === 443 ? '' : `:${port}`}/`).catch(() => undefined),
  before: (url) => browserTrust(url),
});
// the settings in the app's profile; secrets only through the OS keychain — on Linux not the plain-text fallback
const handlers = createHandlers({
  netRoute,
  // Node's fetch can fail where the browser's network stack works (Windows): the activation and the update check go the
  // browser's way — Electron's net.fetch is Chrome's network stack (the Windows certificate store, the proxy and its sign-in)
  fetcher: (...a: Parameters<typeof fetch>) => app.whenReady().then(() => net.fetch(String(a[0]), a[1])),
  settingsFile: join(app.getPath('userData'), 'settings.json'),
  appVersion: app.getVersion(),   // 0.2.0 U1
  cacheDir: join(app.getPath('userData'), 'models'),
  // a prepared download carries explorer-defaults.json next to the app; it fills the forms until something was entered
  defaultsFile: join(dirname(app.getPath('exe')), 'explorer-defaults.json'),
  // finding 5 (0.2.15, Electron 45): only safeStorage's asynchronous calls; what 0.2.x encrypted still decrypts
  crypt: keychainFrom(safeStorage, process.platform),
  // 0.2.19 (18.11.2026): the MCP server on the loopback starts with the app, on its session and model (settings: mcp.enabled / mcp.port)
  mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: DEFAULT_MCP_PORT },
  // 0.2.19 rc4: the Claude Desktop extension and the skill travel in dist/claude (app.asar); the person picks where they are saved
  claudeDir: join(__dirname, 'claude'),
  fullScreen: (on) => { const w = BrowserWindow.getAllWindows()[0]; if (w === undefined) return false; w.setFullScreen(on ?? !w.isFullScreen()); return w.isFullScreen(); },
  saveDialog: async (kind, defaultName) => {
    const filters = kind === 'extension' ? [{ name: 'Claude Desktop extension', extensions: ['mcpb'] }] : [{ name: 'Skill (zip)', extensions: ['zip'] }];
    const opts = { title: kind === 'extension' ? 'Save the Claude Desktop extension' : 'Save the skill', defaultPath: join(app.getPath('downloads'), defaultName), filters };
    const win = BrowserWindow.getFocusedWindow();
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    return r.canceled || r.filePath === undefined || r.filePath === '' ? undefined : r.filePath;
  },
  // 0.2.21: "Set up in Claude Desktop" — the extension file opened with the system (Claude Desktop asks to install it)
  openFile: (p) => shell.openPath(p),
  tempDir: app.getPath('temp'),
  // 0.2.21: Compare's two Claude Code sessions work in the app's profile (their folders, the recorded runs)
  claude: { find: () => findClaude(), spawn, workDir: join(app.getPath('userData'), 'compare'),
    // 0.2.21: the Python that really runs (a Store stub does not), asked with --version and a short timeout
    python: () => detectPython(process.platform, (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 5000, windowsHide: true }, (err, out, errOut) => res({ ok: err === null, out: `${out}${errOut}` })))) },
  // 0.2.19 (18.11.2026): the compare card's system exports go into a folder the person picks (or makes)
  dirDialog: async () => {
    const opts = { title: 'Save the system exports', defaultPath: app.getPath('downloads'), properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const win = BrowserWindow.getFocusedWindow();
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled || r.filePaths[0] === undefined ? undefined : r.filePaths[0];
  },
});
// finding 13: every handler answers the app's page in the top frame only — anything else is refused before the handler runs
// 0.2.19 (18.11.2026): exportsFor and ingestForTest are the main process's own (a folder path, recorded messages) — never the page's
registerHandlers(ipcMain, Object.fromEntries(Object.entries(handlers).filter(([k]) => !(MAIN_ONLY as readonly string[]).includes(k))));

// a link that leaves the page opens in the system browser — https only (GitHub)
const external = (url: string) => { if (externalUrl(url)) void shell.openExternal(url); };

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440, height: 900, title: 'UNS-as-Code Explorer', icon: join(__dirname, 'icon.png'),
    // DevTools only in a development build (electron .), never in the packaged app
    webPreferences: windowPreferences(__dirname, app.isPackaged),
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  // the page never navigates away: only to itself (app://explorer/index.html); anything else is stopped, an https link goes to the browser
  wc.on('will-navigate', (e) => { if (!isAppPage(e.url)) { e.preventDefault(); external(e.url); } });
  wc.on('will-frame-navigate', (e) => { if (!e.isMainFrame || !isAppPage(e.url)) e.preventDefault(); });
  wc.on('will-redirect', (e) => { if (!isAppPage(e.url)) e.preventDefault(); });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  void win.loadURL(APP_PAGE);
}

void app.whenReady().then(() => {
  // app://explorer/<path>: a file of dist/ (never outside it), read only, GET only
  protocol.handle(APP_SCHEME, async (request) => {
    const file = request.method === 'GET' ? appFileFor(request.url, __dirname) : undefined;
    if (file === undefined) return new Response('not found', { status: 404 });
    try {
      return new Response(new Uint8Array(await readFile(file)), { headers: { 'content-type': contentTypeOf(file), 'x-content-type-options': 'nosniff' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
  // the page needs no permission at all (camera, notifications, clipboard, HID, …)
  denyAllPermissions(session.defaultSession);
  // the packaged app has no menu entry that opens DevTools
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(app.isPackaged, process.platform) as MenuItemConstructorOptions[]));
  createWindow();
});
// audit 0.2.21 finding 2: Compare's Claude sessions end with the app
app.on('before-quit', () => { void handlers.compareStop(); });
app.on('window-all-closed', () => { void handlers.disconnect().then(() => app.quit()); });
