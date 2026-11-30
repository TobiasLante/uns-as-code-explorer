// The tablet app (0.2.12, owner 11.11.2026: Samsung Tab S8 landscape, the desktop UI 1:1): the same handlers as the Electron main
// process, here in the WebView. The page calls window.explorer exactly as through Electron's preload; results are copied as IPC does.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { createHandlers } from '../../desktop/src/main/handlers.ts';
import type { ConnectRequest, ExplorerApi } from '../../desktop/src/main/api.ts';
import { tabletRefuses } from './refuse.ts';
import { dropPlainSecrets, keystoreCrypt, type SecretsPlugin } from './secrets.ts';
import { readFileSync, writeFileSync } from './shim/fs.ts';

declare const __APP_VERSION__: string;

// The secrets (access key, password, demo key, model git token) are stored only sealed with a key in the Android Keystore (security
// audit 0.2.14, finding 4) — the app's plugin ExplorerSecrets, see secrets.ts. In a desktop Chromium (the tablet smoke) there is no
// such plugin: then no secret is stored. Needs the shared settings code with the async Crypt (settings-types.ts, 0.2.14 security round).
const keystore = Capacitor.isPluginAvailable('ExplorerSecrets') ? registerPlugin<SecretsPlugin>('ExplorerSecrets') : undefined;
const crypt = keystoreCrypt(keystore);
const SETTINGS = '/settings/settings.json';

const handlers = createHandlers({ settingsFile: SETTINGS, cacheDir: '/models', crypt, appVersion: __APP_VERSION__ });

// 0.2.12–0.2.14 kept the secrets in plain (base64) in the settings file: removed once, before the page reads it (secrets.ts)
const ready = (async () => {
  let text: string;
  try { text = readFileSync(SETTINGS); } catch { return; }   // no settings yet
  const clean = await dropPlainSecrets(text, crypt).catch(() => undefined);
  if (clean !== undefined) writeFileSync(SETTINGS, clean);
})();

const api = new Proxy({} as ExplorerApi, {
  get: (_t, name: string) => async (...args: unknown[]) => {
    await ready;
    if (name === 'connect') {
      const why = tabletRefuses(args[0] as ConnectRequest);
      if (why) return { ok: false, reason: 'other', message: why };
    }
    const fn = (handlers as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name];
    if (!fn) throw new Error(`no handler ${name}`);
    const r = await fn(...args);
    return r === undefined ? r : structuredClone(r);
  },
});
(window as unknown as { explorer: ExplorerApi }).explorer = api;
// links to GitHub open in the tablet's browser (Electron does this in its window-open handler)
window.open = ((url?: string | URL) => { const u = String(url ?? ''); if (u.startsWith('https://')) location.href = u; return null; }) as typeof window.open;
