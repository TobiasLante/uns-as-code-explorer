// The contract of settings.ts (UX-P14A): the last connect and model input, kept in a JSON file in the app's profile.
// Written by the orchestrator. Secrets (password, token) are stored only encrypted by the OS keychain (Electron safeStorage).

export type BrokerKind = 'nats' | 'mqtt' | 'kafka';

export interface Connect { kind: BrokerKind; url: string; user?: string; password?: string; credsFile?: string; caFile?: string; registryUrl?: string; accessKey?: string }

export interface SavedSettings {
  connect?: Connect;
  /** 0.2.0 C1: several named broker connections (each password only encrypted), in the person's order */
  connections?: { name: string; connect: Connect }[];
  /** 0.2.0 N1: the version whose "what's new" window the person said not to show again */
  whatsNewSeen?: string;
  /** 0.2.0 U1: false = never ask GitHub for a newer release (missing = true) */
  updateCheck?: boolean;
  /** source: a local folder or a git URL; ref: the release tag or branch picked last; token: for a private git URL;
   *  tokenOrigin (0.2.15, finding 3): the https origin the token was given for — it is sent there only */
  model?: { source: string; ref?: string; site?: string; token?: string; tokenOrigin?: string };
  /** 0.2.3 UX-AK2: the demo broker's access key, kept (only encrypted) once a connect with it worked */
  demoAccessKey?: string;
  /** 0.2.19 (18.11.2026): the MCP host on the loopback — missing = on, port 38795 */
  mcp?: McpSettings;
}

/** 0.2.19 (18.11.2026): the app's MCP server for Claude (http://127.0.0.1:<port>/mcp) */
export interface McpSettings { enabled: boolean; port: number }

/** the OS keychain: Electron's asynchronous safeStorage in the app (keychain.ts, 0.2.15 / Electron 45), the tablet's keystore
 *  (apps/mobile/src/bridge.ts), a fake in the tests. available() false: no secret is stored (on Linux: also with basic_text). */
export interface Crypt {
  available(): Promise<boolean>;
  encrypt(plain: string): Promise<Buffer>;
  decrypt(data: Buffer): Promise<string>;
}

export interface SaveResult {
  /** false when the file could not be written (the app goes on) */
  saved: boolean;
  /** false when a password or token was given but not stored, because the keychain is not available */
  secretsStored: boolean;
}

/** finding 6 (0.2.15): a broker connection as the page sees it — every field but the secrets; has*: one is stored for it (in the main
 *  process, which puts it in when the page names this connection: ConnectRequest.stored) */
export interface PublicConnect { kind: BrokerKind; url: string; user?: string; credsFile?: string; caFile?: string; registryUrl?: string; hasPassword?: true; hasAccessKey?: true }

/** finding 6 (0.2.15): what settings() gives the page — no password, access key, token or demo key */
export interface PublicSettings {
  /** the connect form: always the demo broker (0.2.3 UX-AK2) */
  connect?: PublicConnect;
  /** the built-in demo first, then the saved ones */
  connections?: { name: string; connect: PublicConnect }[];
  whatsNewSeen?: string;
  updateCheck?: boolean;
  /** hasToken: a token is stored for tokenOrigin (https://host[:port]) — it is used there only */
  model?: { source: string; ref?: string; site?: string; hasToken?: true; tokenOrigin?: string };
  /** the demo worked with a key before (and the keychain can read it): the app connects by itself at start */
  autoConnect?: boolean;
  /** finding 21: false = no usable OS keychain — passwords, access keys and tokens are not stored */
  keychain: boolean;
  /** 0.2.21: the day the demo's access key (stored or shipped with the download) ends — the start notice names it; never the key */
  demoUntil?: string;
  /** 0.2.21: the day whose notice the person said not to show again */
  demoNoticeSeen?: string;
  /** 0.2.21: the download activates the demo (explorer-defaults.json "activation"); needed: no key yet — the start asks once */
  activation?: { needed: boolean; again?: boolean };
  /** 0.2.21 (owner 18.11.2026: "2 stunden laufzeit"): the end of the current demo session's key (an activated download) */
  session?: { until: string };
}
