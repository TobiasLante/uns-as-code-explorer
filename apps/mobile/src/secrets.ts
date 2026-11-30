// The tablet's keychain (security audit 0.2.14, finding 4; owner 12.11.2026: "the tablet's secrets go into the Android Keystore"):
// the shared settings code stores a secret (access key, password, demo key, model git token) only as what this Crypt seals. Sealing is
// done by the app's own Capacitor plugin ExplorerSecrets (android/app/src/main/java/com/unsascode/explorer/SecretsPlugin.java):
// AES-256-GCM with a key the Android Keystore makes and keeps — not exportable, in no backup, no unlock needed. The WebView stores only
// the sealed bytes: iv (12) | ciphertext | tag (16).
// Without the plugin (the tablet page in a desktop Chromium, the tablet smoke) there is no keychain: available() is false, the settings
// code then stores no secret, and encrypt/decrypt refuse — nothing ever passes through in plain.
// What 0.2.12–0.2.14 stored (the plain text, base64) does not open with the key: decrypt rejects, the settings code drops the value and
// the person enters the key once more; dropPlainSecrets removes those plain values from the settings file once, at the start.
import type { Crypt } from '../../desktop/src/main/settings-types.ts';

/** the plugin's calls (SecretsPlugin.java) */
export interface SecretsPlugin {
  available(): Promise<{ ok: boolean }>;
  encrypt(o: { plain: string }): Promise<{ data: string }>;
  decrypt(o: { data: string }): Promise<{ plain: string }>;
}

export function keystoreCrypt(plugin: SecretsPlugin | undefined): Crypt {
  let works = false;   // once the key worked it keeps working (no user authentication is bound to it); a failure is asked again
  const need = (): SecretsPlugin => {
    if (plugin === undefined) throw new Error('no Android Keystore here — the secret is not stored');
    return plugin;
  };
  return {
    async available() {
      if (works || plugin === undefined) return works;
      try { works = (await plugin.available())?.ok === true; } catch { works = false; }
      return works;
    },
    async encrypt(plain: string) {
      const data = (await need().encrypt({ plain }))?.data;
      if (typeof data !== 'string' || data === '') throw new Error('the Keystore sealed nothing');
      return Buffer.from(data, 'base64');
    },
    async decrypt(data: Buffer) {
      const plain = (await need().decrypt({ data: Buffer.from(data).toString('base64') }))?.plain;
      if (typeof plain !== 'string') throw new Error('the Keystore opened nothing');
      return plain;
    },
  };
}

/** 0.2.12–0.2.14 kept the tablet's secrets in plain (base64 of the text) in the settings file. Every "…Enc" value the Keystore cannot
 *  open and that is plain text is removed — the person enters that key once more; sealed values stay as they are, also the ones this
 *  key cannot open (the settings code keeps what it cannot read). Without the Keystore nothing is judged. Gives the new file text, or
 *  undefined when nothing changes. */
export async function dropPlainSecrets(text: string, crypt: Crypt): Promise<string | undefined> {
  let json: unknown;
  try { json = JSON.parse(text); } catch { return undefined; }
  if (!(await crypt.available())) return undefined;
  let dropped = 0;
  const visit = async (v: unknown): Promise<void> => {
    if (Array.isArray(v)) { for (const x of v) await visit(x); return; }
    if (typeof v !== 'object' || v === null) return;
    const o = v as Record<string, unknown>;
    for (const [k, x] of Object.entries(o)) {
      if (k.endsWith('Enc') && typeof x === 'string') {
        if (isPlainText(x) && !(await opens(crypt, x))) { delete o[k]; dropped++; }
      } else await visit(x);
    }
  };
  await visit(json);
  return dropped > 0 ? JSON.stringify(json, null, 2) + '\n' : undefined;
}

/** base64 of readable text (what 0.2.12–0.2.14 stored) — sealed bytes are random and practically never valid UTF-8 text */
function isPlainText(b64: string): boolean {
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length === 0) return false;
  try {
    const t = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return !/[\u0000-\u001f\u007f]/.test(t);
  } catch {
    return false;
  }
}

async function opens(crypt: Crypt, b64: string): Promise<boolean> {
  try { await crypt.decrypt(Buffer.from(b64, 'base64')); return true; } catch { return false; }
}
