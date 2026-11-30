// The window's guard (security audit 0.2.14, finding 13): it shows one page — dist/index.html, served as app://explorer/index.html —
// and only that page, in the top frame, may call the main process. Plain functions; main.ts wires them to Electron (scheme, navigation,
// IPC, permissions, preferences, menu). Why a scheme of its own: with the fuse grantFileProtocolExtraPrivileges off, Electron 45 cannot
// load a file:// page from app.asar; and CSP 'self' of app://explorer is the app's own files, where 'self' of a file:// page is the disk.
// Main process only (node:path): the tablet does not bundle it.
import { join, posix, win32 } from 'node:path';

/** the app's scheme (registered as privileged — standard, secure — before the app is ready) and its one page */
export const APP_SCHEME = 'app';
export const APP_HOST = 'explorer';
export const APP_PAGE = `${APP_SCHEME}://${APP_HOST}/index.html`;

/** the app's page: exactly APP_PAGE (no query, no login, no port; the fragment is the same page — a click on href="#") */
export function isAppPage(url: string | null | undefined, page: string = APP_PAGE): boolean {
  if (typeof url !== 'string') return false;
  let u: URL, p: URL;
  try { u = new URL(url); p = new URL(page); } catch { return false; }
  return u.protocol === p.protocol && u.username === '' && u.password === '' && u.host === p.host && u.pathname === p.pathname && u.search === '';
}

/** the file of dir (dist/) an app://explorer/<path> URL names — undefined for another scheme or host, an empty path, a broken
 *  %-sequence, a NUL, or anything that would lie outside dir (encoded ../, %2F, a backslash on Windows) */
export function appFileFor(url: string, dir: string, platform: string = process.platform): string | undefined {
  let u: URL;
  try { u = new URL(url); } catch { return undefined; }
  if (u.protocol !== `${APP_SCHEME}:` || u.host !== APP_HOST || u.username !== '' || u.password !== '') return undefined;
  let rel: string;
  try { rel = decodeURIComponent(u.pathname); } catch { return undefined; }
  if (rel === '' || rel === '/' || rel.includes('\0')) return undefined;
  const path = platform === 'win32' ? win32 : posix;
  const root = path.resolve(dir);
  const file = path.resolve(root, `.${rel}`);
  const r = path.relative(root, file);
  return r !== '' && r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r) ? file : undefined;
}

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.map': 'application/json', '.json': 'application/json',
};
/** the content type of a file of the page, by its extension */
export function contentTypeOf(file: string): string {
  const ext = /\.[a-z0-9]+$/i.exec(file)?.[0].toLowerCase();
  return ext !== undefined && Object.hasOwn(TYPES, ext) ? TYPES[ext]! : 'application/octet-stream';
}

/** an IPC call comes from the app's page in the top frame of the window; a subframe, a missing or a disposed frame does not */
export function isAppFrame(frame: { readonly url: string; readonly parent: unknown } | null | undefined, page: string = APP_PAGE): boolean {
  try {
    return frame !== null && frame !== undefined && frame.parent === null && isAppPage(frame.url, page);
  } catch {
    return false;
  }
}

// Electron's ipcMain and Session (or a fake in the tests): only the calls used here, with Electron's own argument types left open
/* eslint-disable @typescript-eslint/no-explicit-any */
type IpcListener = (event: any, ...args: any[]) => unknown;
type PermissionRequestHandler = (webContents: any, permission: any, callback: (granted: boolean) => void, details: any) => void;
type PermissionCheckHandler = (webContents: any, permission: any, requestingOrigin: string, details: any) => boolean;
/* eslint-enable @typescript-eslint/no-explicit-any */

/** every handler goes to ipcMain behind the sender check: a call from anything but the app's page is refused before it runs */
export function registerHandlers(ipc: { handle(channel: string, listener: IpcListener): void }, handlers: object, page: string = APP_PAGE): string[] {
  const names: string[] = [];
  for (const [name, fn] of Object.entries(handlers)) {
    if (typeof fn !== 'function') continue;
    const listener = (event: { senderFrame?: { readonly url: string; readonly parent: unknown } | null } | undefined, ...args: unknown[]): unknown => {
      if (!isAppFrame(event?.senderFrame, page)) throw new Error(`${name}: refused — the call does not come from the app's page`);
      return (fn as (...a: unknown[]) => unknown)(...args);
    };
    ipc.handle(name, listener);
    names.push(name);
  }
  return names;
}

/** the page asks for no permission (camera, notifications, clipboard, HID, …): every request and every check is denied */
export function denyAllPermissions(session: { setPermissionRequestHandler(handler: PermissionRequestHandler | null): void; setPermissionCheckHandler(handler: PermissionCheckHandler | null): void }): void {
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
}

/** a link that leaves the app opens in the system browser — https only */
export function externalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname !== '';
  } catch {
    return false;
  }
}

/** the window's web preferences: isolated, sandboxed, no Node in the page, no webview; DevTools only in a development build */
export function windowPreferences(dir: string, isPackaged: boolean) {
  return {
    preload: join(dir, 'preload.cjs'),
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    devTools: !isPackaged,
    // the fields hold URLs, paths and keys: nothing to spell-check (and no dictionary download)
    spellcheck: false,
  };
}

type MenuItem = { role?: string; label?: string; type?: string; submenu?: MenuItem[] };
/** the application menu: a packaged build has no entry that opens DevTools (no viewMenu role, which carries it) */
export function menuTemplate(isPackaged: boolean, platform: string): MenuItem[] {
  const view: MenuItem[] = [
    { role: 'reload' },
    ...(isPackaged ? [] : [{ role: 'forceReload' }, { role: 'toggleDevTools' }]),
    { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
    { type: 'separator' }, { role: 'togglefullscreen' },
  ];
  return [...(platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'fileMenu' }, { role: 'editMenu' }, { label: 'View', submenu: view }, { role: 'windowMenu' }];
}
