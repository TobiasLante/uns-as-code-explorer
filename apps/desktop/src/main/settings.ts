// The settings file (UX-P14A): the last input, the saved broker connections and the model — JSON in the app's profile, mode 0600.
// Secrets (password, access key, token, the demo's key) are stored only encrypted by the OS keychain; without one they are not written.
// Two layers: readStored / writeStored see the file as it is (every secret still the keychain's base64 text) — the app changes it part
// by part and keeps what it cannot read as it was; loadSettings / saveSettings are the whole file with the secrets as text.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { BrokerKind, Connect, Crypt, McpSettings, SavedSettings, SaveResult } from './settings-types.ts';

const BROKER_KINDS: readonly BrokerKind[] = ['nats', 'mqtt', 'kafka'];

function isText(v: unknown): v is string {
  return typeof v === 'string' && v !== '';
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** a broker connection as the file holds it: the secrets as the keychain's base64 text */
export interface StoredConnect { kind: BrokerKind; url: string; user?: string; passwordEnc?: string; credsFile?: string; caFile?: string; registryUrl?: string; accessKeyEnc?: string }

/** the settings file as it is: every secret still encrypted */
export interface StoredSettings {
  connect?: StoredConnect;
  connections?: { name: string; connect: StoredConnect }[];
  demoAccessKeyEnc?: string;
  whatsNewSeen?: string;
  /** 0.2.21: the expiry day of the demo key whose start notice the person said not to show again */
  demoNoticeSeen?: string;
  /** 0.2.21: this installation's id for the key activation (a UUID v4, made once) */
  installId?: string;
  /** 0.2.21: this installation was activated once (the next 2-hour session asks no e-mail); the demo's end the issuer named */
  activated?: true;
  demoEnd?: string;
  /** 0.2.21 (.69, 19.11.2026): the activation's own key, apart from a key typed for the demo (demoAccessKeyEnc) */
  activationKeyEnc?: string;
  updateCheck?: false;
  /** tokenOrigin (0.2.15, finding 3): the https origin the token was given for — it is sent nowhere else */
  model?: { source: string; ref?: string; site?: string; tokenEnc?: string; tokenOrigin?: string };
  /** 0.2.19 (18.11.2026): the MCP host — written only once it was set */
  mcp?: McpSettings;
  /** 0.2.19 (18.11.2026): the plant context for Claude switched off (the header switch) — in the file as mcp.contextOn false, read
   *  apart from mcp.enabled / mcp.port (a broken port never turns it back on); missing = on */
  claudeContextOff?: true;
}

/** 0.2.19: { enabled, port } when both are well formed (port 1–65535), else undefined (the defaults hold) */
export function mcpSettings(v: unknown): McpSettings | undefined {
  if (!isPlainObject(v) || typeof v.enabled !== 'boolean' || !Number.isInteger(v.port) || (v.port as number) < 1 || (v.port as number) > 65535) return undefined;
  return { enabled: v.enabled, port: v.port as number };
}

const CONNECT_FIELDS = ['user', 'passwordEnc', 'credsFile', 'caFile', 'registryUrl', 'accessKeyEnc'] as const;

function storedConnect(c: unknown): StoredConnect | undefined {
  if (!isPlainObject(c) || !BROKER_KINDS.includes(c.kind as BrokerKind) || !isText(c.url)) return undefined;
  const out: StoredConnect = { kind: c.kind as BrokerKind, url: c.url };
  for (const k of CONNECT_FIELDS) { const v = c[k]; if (isText(v)) out[k] = v; }
  return out;
}

/** the file, checked part by part (a broken part is dropped, the rest stays); {} when it is missing or no JSON object — never throws */
export function readStored(file: string): StoredSettings {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
  if (!isPlainObject(json)) return {};
  const out: StoredSettings = {};
  const connect = storedConnect(json.connect);
  if (connect !== undefined) out.connect = connect;
  if (Array.isArray(json.connections)) {
    const list: { name: string; connect: StoredConnect }[] = [];
    for (const x of json.connections) {
      if (!isPlainObject(x) || !isText(x.name) || list.some((y) => y.name === x.name)) continue;
      const c = storedConnect(x.connect);
      if (c !== undefined) list.push({ name: x.name, connect: c });
    }
    if (list.length > 0) out.connections = list;
  }
  if (isText(json.demoAccessKeyEnc)) out.demoAccessKeyEnc = json.demoAccessKeyEnc;
  if (isText(json.whatsNewSeen)) out.whatsNewSeen = json.whatsNewSeen;
  if (isText(json.demoNoticeSeen)) out.demoNoticeSeen = json.demoNoticeSeen;
  if (isText(json.installId)) out.installId = json.installId;
  if (json.activated === true) out.activated = true;
  if (isText(json.demoEnd)) out.demoEnd = json.demoEnd;
  if (isText(json.activationKeyEnc)) out.activationKeyEnc = json.activationKeyEnc;
  if (json.updateCheck === false) out.updateCheck = false;
  if (isPlainObject(json.model) && isText(json.model.source)) {
    const m = json.model;
    const model: NonNullable<StoredSettings['model']> = { source: m.source as string };
    if (isText(m.ref)) model.ref = m.ref;
    if (isText(m.site)) model.site = m.site;
    if (isText(m.tokenEnc)) model.tokenEnc = m.tokenEnc;
    if (isText(m.tokenOrigin)) model.tokenOrigin = m.tokenOrigin;
    out.model = model;
  }
  const mcp = mcpSettings(json.mcp);
  if (mcp !== undefined) out.mcp = mcp;
  if (isPlainObject(json.mcp) && json.mcp.contextOn === false) out.claudeContextOff = true;
  return out;
}

/** writes the file (mode 0600, through a temp file, in the order it always had); throws when it cannot */
export function writeStored(file: string, s: StoredSettings): void {
  const out: Record<string, unknown> = {};
  const connectOut = (c: StoredConnect): Record<string, unknown> => {
    const o: Record<string, unknown> = { kind: c.kind, url: c.url };
    for (const k of CONNECT_FIELDS) { const v = c[k]; if (isText(v)) o[k] = v; }
    return o;
  };
  if (s.connect !== undefined) out.connect = connectOut(s.connect);
  if (s.connections !== undefined) out.connections = s.connections.map((x) => ({ name: x.name, connect: connectOut(x.connect) }));
  if (isText(s.demoAccessKeyEnc)) out.demoAccessKeyEnc = s.demoAccessKeyEnc;
  if (isText(s.whatsNewSeen)) out.whatsNewSeen = s.whatsNewSeen;
  if (isText(s.demoNoticeSeen)) out.demoNoticeSeen = s.demoNoticeSeen;
  if (isText(s.installId)) out.installId = s.installId;
  if (s.activated === true) out.activated = true;
  if (isText(s.demoEnd)) out.demoEnd = s.demoEnd;
  if (isText(s.activationKeyEnc)) out.activationKeyEnc = s.activationKeyEnc;
  if (s.updateCheck === false) out.updateCheck = false;
  if (s.model !== undefined) {
    const m = s.model;
    const model: Record<string, unknown> = { source: m.source };
    if (isText(m.ref)) model.ref = m.ref;
    if (isText(m.site)) model.site = m.site;
    if (isText(m.tokenEnc)) model.tokenEnc = m.tokenEnc;
    if (isText(m.tokenOrigin)) model.tokenOrigin = m.tokenOrigin;
    out.model = model;
  }
  if (s.mcp !== undefined) out.mcp = { enabled: s.mcp.enabled, port: s.mcp.port };
  if (s.claudeContextOff === true) out.mcp = { ...(out.mcp as Record<string, unknown> | undefined), contextOn: false };
  const text = JSON.stringify(out, null, 2) + '\n';
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + '.tmp', text, { mode: 0o600 });
  renameSync(file + '.tmp', file);
}

/** the keychain's base64 text of a secret; undefined when there is no keychain (then it is not stored); throws when the keychain fails */
export async function sealSecret(crypt: Crypt, plain: string): Promise<string | undefined> {
  if (!(await crypt.available())) return undefined;
  return (await crypt.encrypt(plain)).toString('base64');
}

/** the text of a stored secret; undefined when there is none, no keychain, or the keychain cannot read it — never throws */
export async function openSecret(crypt: Crypt, enc: string | undefined): Promise<string | undefined> {
  if (!isText(enc)) return undefined;
  try {
    if (!(await crypt.available())) return undefined;
    return await crypt.decrypt(Buffer.from(enc, 'base64'));
  } catch {
    return undefined;
  }
}

export async function saveSettings(file: string, s: SavedSettings, crypt: Crypt): Promise<SaveResult> {
  try {
    let secretsStored = true;
    const seal = async (plain: string | undefined): Promise<string | undefined> => {
      if (!isText(plain)) return undefined;
      const enc = await sealSecret(crypt, plain);
      if (enc === undefined) secretsStored = false;
      return enc;
    };
    const connectOut = async (c: Connect): Promise<StoredConnect> => {
      const o: StoredConnect = { kind: c.kind, url: c.url };
      if (isText(c.user)) o.user = c.user;
      const passwordEnc = await seal(c.password);
      if (passwordEnc !== undefined) o.passwordEnc = passwordEnc;
      if (isText(c.credsFile)) o.credsFile = c.credsFile;
      if (isText(c.caFile)) o.caFile = c.caFile;
      if (isText(c.registryUrl)) o.registryUrl = c.registryUrl;
      // 0.2.2 UX-AK1: the access key is a secret like the password — only encrypted, or not at all
      const accessKeyEnc = await seal(c.accessKey);
      if (accessKeyEnc !== undefined) o.accessKeyEnc = accessKeyEnc;
      return o;
    };
    const out: StoredSettings = {};
    if (s.connect !== undefined) out.connect = await connectOut(s.connect);
    if (s.connections !== undefined) {
      out.connections = [];
      for (const x of s.connections) out.connections.push({ name: x.name, connect: await connectOut(x.connect) });
    }
    const demoAccessKeyEnc = await seal(s.demoAccessKey);
    if (demoAccessKeyEnc !== undefined) out.demoAccessKeyEnc = demoAccessKeyEnc;
    if (isText(s.whatsNewSeen)) out.whatsNewSeen = s.whatsNewSeen;
    if (s.updateCheck === false) out.updateCheck = false;
    if (s.model !== undefined) {
      const m = s.model;
      const model: NonNullable<StoredSettings['model']> = { source: m.source };
      if (isText(m.ref)) model.ref = m.ref;
      if (isText(m.site)) model.site = m.site;
      const tokenEnc = await seal(m.token);
      if (tokenEnc !== undefined) model.tokenEnc = tokenEnc;
      if (isText(m.tokenOrigin)) model.tokenOrigin = m.tokenOrigin;
      out.model = model;
    }
    const mcp = mcpSettings(s.mcp);
    if (mcp !== undefined) out.mcp = mcp;
    writeStored(file, out);
    return { saved: true, secretsStored };
  } catch {
    return { saved: false, secretsStored: false };
  }
}

export async function loadSettings(file: string, crypt: Crypt): Promise<SavedSettings> {
  const s = readStored(file);
  // one question to the keychain; without it no secret is read (decrypt is not called)
  const ok = await crypt.available().catch(() => false);
  const open = (enc: string | undefined) => (ok ? openSecret(crypt, enc) : Promise.resolve(undefined));
  const connectIn = async (c: StoredConnect): Promise<Connect> => {
    const o: Connect = { kind: c.kind, url: c.url };
    if (c.user !== undefined) o.user = c.user;
    const password = await open(c.passwordEnc);
    if (password !== undefined) o.password = password;
    if (c.credsFile !== undefined) o.credsFile = c.credsFile;
    if (c.caFile !== undefined) o.caFile = c.caFile;
    if (c.registryUrl !== undefined) o.registryUrl = c.registryUrl;
    const accessKey = await open(c.accessKeyEnc);
    if (accessKey !== undefined) o.accessKey = accessKey;
    return o;
  };
  const result: SavedSettings = {};
  if (s.connect !== undefined) result.connect = await connectIn(s.connect);
  if (s.connections !== undefined) {
    result.connections = [];
    for (const x of s.connections) result.connections.push({ name: x.name, connect: await connectIn(x.connect) });
  }
  const demoAccessKey = await open(s.demoAccessKeyEnc);
  if (demoAccessKey !== undefined) result.demoAccessKey = demoAccessKey;
  if (s.whatsNewSeen !== undefined) result.whatsNewSeen = s.whatsNewSeen;
  if (s.updateCheck === false) result.updateCheck = false;
  if (s.model !== undefined) {
    const m = s.model;
    const model: NonNullable<SavedSettings['model']> = { source: m.source };
    if (m.ref !== undefined) model.ref = m.ref;
    if (m.site !== undefined) model.site = m.site;
    const token = await open(m.tokenEnc);
    if (token !== undefined) model.token = token;
    if (m.tokenOrigin !== undefined) model.tokenOrigin = m.tokenOrigin;
    result.model = model;
  }
  if (s.mcp !== undefined) result.mcp = { ...s.mcp };
  return result;
}
