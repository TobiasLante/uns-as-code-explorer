// The OS keychain of the settings (security audit 0.2.14, finding 5): Electron 45 deprecates the synchronous safeStorage calls and
// Electron 46 removes them, so only the asynchronous ones are used. What 0.2.x wrote with the synchronous encryptString (an existing
// profile) is read by decryptStringAsync as well — Electron documents it, test/keychain.test.ts holds the app to it.
import type { Crypt } from './settings-types.ts';

/** the part of Electron's safeStorage the app uses (a fake in the tests) */
export interface AsyncSafeStorage {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ shouldReEncrypt: boolean; result: string }>;
  /** Linux only: the password store Chromium picked */
  getSelectedStorageBackend(): string;
}

/** Linux: basic_text is the fallback without a password store (a key every Chromium build knows) — no secret is kept with it;
 *  unknown = asked before the app was ready. Both count as no keychain. */
const NO_STORE = new Set(['basic_text', 'unknown']);

export function keychainFrom(s: AsyncSafeStorage, platform: string): Crypt {
  return {
    available: async () => (await s.isAsyncEncryptionAvailable()) && (platform !== 'linux' || !NO_STORE.has(s.getSelectedStorageBackend())),
    encrypt: (plain) => s.encryptStringAsync(plain),
    // shouldReEncrypt (a rotated key) is not acted on: the text is right either way, and a secret entered again is stored anew
    decrypt: async (data) => (await s.decryptStringAsync(data)).result,
  };
}
