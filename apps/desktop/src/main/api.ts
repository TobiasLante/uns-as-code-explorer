// The calls the renderer may make (through the preload bridge). Shared by main, preload and renderer.
import type { TopicRow, SemanticRow, FollowStep, TopicDetail, EntityDetail, MachineJoins, JoinGroup } from '@uns-explorer/views';
import type { ProfileEntry, ProfileGraph, SourceMapping, ProfileCoverage, ModelMap, PropertySource } from '@uns-explorer/ontology';
import type { Explanation } from '@uns-explorer/decisions';
import type { Gap } from '@uns-explorer/gaps';
import type { ReleaseTag } from '@uns-explorer/model-git';
import type { PublicSettings } from './settings-types.ts';
import type { CompareRunState } from './compare-run.ts';
import type { RecipeView, WorkRecordView } from './process-views.ts';
import type { InstanceContext } from './instance-context.ts';

export type BrokerKind = 'nats' | 'mqtt' | 'kafka';

export interface ConnectRequest {
  kind: BrokerKind;
  url: string;
  user?: string;
  password?: string;
  credsFile?: string;
  caFile?: string;
  /** 0.2.0 A1: Kafka values in Avro — the schema registry (http(s)://host:8081) */
  registryUrl?: string;
  /** 0.2.2 UX-AK1: NATS access key — one line (a bearer JWT), instead of a creds file */
  accessKey?: string;
  /** finding 6 (0.2.15): the saved connection the form was filled from (its name; the demo's name for the demo) — the main process
   *  puts its stored password / access key into the fields left empty, only for the kind and URL it was saved with */
  stored?: string;
}

export type ConnectResult = { ok: true; url: string } | { ok: false; reason: string; message: string };

/** Every call the renderer can make to the main process. One typed contract, so main, preload and renderer
 *  cannot drift apart: the renderer has no direct access to the broker, the files or the settings. */
export interface ExplorerApi {
  connect(req: ConnectRequest): Promise<ConnectResult>;
  disconnect(): Promise<void>;
  /** the topic tree; the platform subjects of UNS-as-Code (unsac.* — receipts, feedback, edge keys) only when asked for */
  topics(expanded: string[], platform?: boolean): Promise<TopicRow[]>;
  status(): Promise<{ connected: boolean; url: string; topics: number; messages: number; link?: { state: 'open' | 'reconnecting' | 'closed'; reason?: string }; edition?: { name: string; until?: string }; demoKey?: { kind: 'activation' | 'personal' | 'shipped'; name?: string; until?: string }; index?: { stream: string; pointers: number }; demoSession?: { ended: boolean }; scan?: { state: 'scanning' | 'done'; streams: number; done: number; stream?: string; read: number }; model?: { tag: string; commit: string; site: string; git?: { commit: string; date: string; branch: string | null; site: string | null }; source?: string; compat?: { ok: boolean; lines: string[] }; models: { path: string; modelId: string; name?: string }[] } }>;
  /** what was entered last (the model after it was used) and the saved connections — never a secret, only whether one is stored */
  settings(): Promise<PublicSettings>;
  /** 0.2.0 N1: "don't show again" ticked for this version */
  dismissWhatsNew(version: string): Promise<void>;
  /** 0.2.21: "don't show again" ticked on the start notice of the demo key that ends on day */
  dismissDemoNotice(day: string): Promise<void>;
  /** 0.2.21: activate this installation (a download with an activation): the e-mail goes only with consent */
  activate(o: { email?: string; consent?: boolean }): Promise<{ ok: true; until?: string } | { ok: false; message: string }>;
  /** 0.2.21: after a 2-hour demo session ended — a new session (a new activation, no e-mail) and the demo connected again */
  demoReconnect(): Promise<{ ok: true } | { ok: false; message: string }>;
  useDemoActivation(): Promise<{ ok: true; needed: boolean } | { ok: false; message: string }>;
  /** 0.2.0 U1: a newer release on GitHub (asked once), or off when the person switched the check off */
  update(): Promise<{ off: boolean; available: { version: string; page: string } | undefined }>;
  setUpdateCheck(on: boolean): Promise<void>;
  /** 0.2.0 C1; finding 6: connect.stored keeps the stored secrets of that connection (same kind and URL) for the fields left empty,
   *  without it an empty field forgets them; secretsStored false: a typed secret was not stored (no keychain) */
  saveConnection(name: string, connect: ConnectRequest): Promise<{ ok: true; secretsStored?: false } | { ok: false; message: string }>;
  deleteConnection(name: string): Promise<void>;
  /** a local clone or a git URL (fetched into the app's cache, read only): the branch the link names (or the default branch
   *  when there is no release tag) first, then the release tags newest first; offline: the URL could not be fetched, the
   *  earlier clone is read.
   *  Finding 3 (0.2.15): token = one typed now — sent over https only, to this source's origin; useStoredToken = none typed, use the
   *  stored one — only at the origin it was stored for */
  openModel(source: string, token?: string, useStoredToken?: boolean): Promise<{ ok: true; tags: ReleaseTag[]; sites: string[]; offline?: string } | { ok: false; message: string }>;
  /** load the model at a release tag or branch and give it to the session; remembered with a typed token (bound to the source's
   *  origin), with the stored one kept (useStoredToken), or without any (neither: the stored token is forgotten);
   *  secretsStored false: the typed token was not stored (no keychain) */
  useModel(source: string, tag: string, site: string, token?: string, useStoredToken?: boolean): Promise<{ ok: true; problems: number; commit: string; secretsStored?: false } | { ok: false; message: string }>;
  semantic(expanded: string[]): Promise<SemanticRow[]>;
  /** one topic for the detail panel: payload, facts, the last 5 minutes */
  topic(topic: string): Promise<TopicDetail | undefined>;
  /** the profiles of the model in use, and one profile with what is around it */
  profiles(): Promise<ProfileEntry[]>;
  profile(profileId: string): Promise<ProfileGraph | undefined>;
  /** which source fills which profile with what, and per profile which attributes no source fills */
  /** live: "<profileId>/<attribute>" delivered right now; props: every profile's attributes with their role (valueType) */
  mappings(): Promise<{ sources: SourceMapping[]; coverage: ProfileCoverage[]; live: string[]; props: Record<string, { name: string; role?: string }[]> }>;
  /** Model Explorer: the whole model as a map; the plant instances; one instance, live */
  modelMap(): Promise<ModelMap | undefined>;
  instances(): Promise<{ id: string; code?: string; name?: string; level?: string; partOf: string | null; profileId?: string }[]>;
  entity(id: string): Promise<EntityDetail | undefined>;
  /** 0.3.0: an instance's machine limits, the recipes that can bind to it and the work records that touch it (model files only) */
  instanceContext(id: string): Promise<InstanceContext | undefined>;
  /** a business (IT) source: its file, what it reads (address only, never its auth), columns with the newest value, edges, newest records.
   *  0.2.15 R0215-FIRSTOF: an edge's alternative — its place in a firstOf edge (1..n), absent for a plain edge */
  source(sourceId: string): Promise<{ sourceId: string; file: string; sourceType: string; profileId: string; profileName?: string; description?: string; read: string;
    intervalMs?: number; idProperty?: string; columns: { column: string; field: string; values?: Record<string, string>; value?: string }[]; edges: { type: string; column: string; target: string; alternative?: number }[];
    count: number; connected: boolean; records: { key: string; id: string; topic: string; at: number; eventType: string; json: string }[] } | undefined>;
  /** the Connect page: one machine's profile file (an excerpt) and its path in the plant, its live values when connected */
  hero(): Promise<{ file: string; tag: string; commit: string; more: number; excerpt: string; path: { id: string; name: string }[]; profileName: string;
    values: { name: string; value: string; unit?: string }[]; connected: boolean; url: string; problems: string[] } | undefined>;
  /** the business records that name the instance, by profile; columns: identifiers and numbers of the profile to show; live: connected */
  joins(id: string): Promise<(Omit<MachineJoins, 'groups'> & { groups: (JoinGroup & { columns: string[]; partial?: { read: number; total: number } })[]; live: boolean }) | undefined>;
  /** a property's definition in the model git at the version in use; link: the line on GitHub when the commit is there, else why not */
  /** 0.3.0: the class's file as the model holds it (path, the text, the model's version and commit) */
  /** 0.3.0 view C: the site's questions (work record specifications) and the classes each collects */
  questions(): Promise<import('./question-paths.ts').Question[]>;
  profileFile(profileId: string): Promise<{ path: string; text: string; version: string; commit: string } | undefined>;
  property(profileId: string, name: string): Promise<(PropertySource & { version: string; commit: string; link?: string; noLink?: string }) | undefined>;
  /** 0.3.0 Process context: the recipes of the site in use (article × machine class, bands with their tolerance source) */
  recipes(): Promise<RecipeView[]>;
  /** 0.3.0 Use Cases: the work record specifications of the site in use and the consumer questions that use them */
  workRecords(): Promise<WorkRecordView[]>;
  gaps(): Promise<Gap[]>;
  /** production orders on the broker, newest first; article filters by article_ref containing it */
  orders(article: string): Promise<{ sourceId: string; id: string; status: string; article: string; machine: string; at: number }[]>;
  follow(sourceId: string, id: string): Promise<FollowStep[]>;
  /** 0.7.2-j J5c: the versions of one record in stream order with the fields that changed; repeats = unchanged re-sends folded;
   *  why = the model gives the record no subject; undefined = the connector keeps no history (no Versions section) */
  recordHistory(sourceId: string, id: string): Promise<{ versions: { seq: number; at: number; eventType: string; repeats: number; changed: { field: string; before: string; after: string }[] }[]; why?: string } | undefined>;
  /** the decisions (rule results) on the broker, newest first */
  decisions(): Promise<{ topic: string; ruleId: string; value: string; machine: string; at: number }[]>;
  explain(topic: string): Promise<Explanation | undefined>;
  /** 0.2.19 (18.11.2026): the MCP server the app serves on the loopback for Claude */
  mcpStatus(): Promise<McpStatus>;
  /** switch it on/off and set its port (saved with the settings), the server restarted; error: the port is no port or not saved */
  setMcp(c: { enabled: boolean; port: number }): Promise<McpStatus | { error: string }>;
  /** the tools with their input fields */
  mcpTools(): Promise<McpTool[]>;
  /** one tool called as a client would call it: the same JSON answer ({ error } when it cannot run) */
  mcpTry(tool: string, args: Record<string, unknown>): Promise<unknown>;
  /** 0.2.19 rc4: save the Claude Desktop extension (uns-explorer.mcpb) or the skill (unsac-context.zip) where the person picks in the save
   *  dialog; canceled: the dialog was closed */
  saveClaudeAsset(kind: ClaudeAssetKind): Promise<ClaudeAssetResult | { canceled: true }>;
  /** 0.2.19 (18.11.2026): the header switch "Plant context for Claude" — off: every tool answers that it is switched off (saved) */
  setClaudeContext(on: boolean): Promise<McpStatus>;
  /** 0.2.19: the questions of the compare card, built from the session and the model */
  compareQuestions(): Promise<CompareQuestion[]>;
  /** 0.2.19: the systems' raw exports (CSV) into the folder the person picks; canceled: the picker was closed */
  /** 0.2.20 A3: linked true — the raw files plus element_id / element_how, _provenance.csv and _README.txt */
  saveExports(linked?: boolean): Promise<ExportsResult | { canceled: true }>;
  /** 0.2.21: Compare — Claude Code on this computer; two sessions at once (without / with the plant context); their state while they run;
   *  stop (never recorded — owner 18.11.2026) */
  claudeCode(): Promise<{ found: boolean; path?: string; message?: string }>;
  compareStart(question: string): Promise<{ ok: true } | { ok: false; message: string }>;
  compareState(): Promise<CompareRunState | undefined>;
  /** rc8 (owner 21.11.2026): the preparation after "Run both", step by step with its time */
  compareProgress(): Promise<{ startedAt: number; steps: { text: string; ms: number; running: boolean; detail?: string }[]; done: boolean } | undefined>;
  compareStop(): Promise<void>;
  /** owner 21.11.2026: Present — the window to full screen and back (no page permission) */
  present(on?: boolean): Promise<{ on: boolean }>;
  /** 0.2.21: what a live comparison needs — Claude Code, Python, the MCP server, the model, the broker — each ok or not, with its fix */
  readiness(): Promise<{ checks: { id: string; ok: boolean; text: string; fix?: string }[] }>;
  /** 0.2.21: Anthropic's installer for Claude Code in a visible window, then its sign-in */
  claudeInstall(): Promise<{ ok: true } | { ok: false; message: string }>;
  /** 0.2.21: a window to sign in to the Claude Code the Explorer found (once, with the Claude account) */
  claudeSignIn(): Promise<{ ok: true } | { ok: false; message: string }>;
  /** 0.2.21: the extension opened so Claude Desktop installs it (its server carries the skill) */
  claudeDesktopSetup(): Promise<{ ok: true; path: string } | { ok: false; message: string }>;
}
/** 0.2.19 (18.11.2026): one question for the comparison, German and English, and what to look for in the answer */
/** 0.2.21 (owner 19.11.2026: "die fragen zu den 6 anthropic skills"): skill — the Claude for Manufacturing skill the question is for */
/** 0.2.22 Q-EQ (owner 20.11.: „gleiche daten“): anchor = the record the question names, filled by key before the exports of both lanes */
/** window: the span the question's work record is read over (from / to as ISO times) — the breakdown question's 48 h before the stop,
 *  so the answer sees the lead-up to the failure; a question without one reads its record as UNSaC builds it */
export interface CompareQuestion { id: string; de: string; en: string; check: string[]; skill?: string; anchor?: { tool: string; args: Record<string, unknown> }; window?: { from: string; to: string } }
export type ExportsResult = { ok: true; dir: string; files: { name: string; rows: number }[] } | { ok: false; message: string };
export type ClaudeAssetKind = 'extension' | 'skill';
export type ClaudeAssetResult = { ok: true; path: string } | { ok: false; message: string };
/** 0.2.19 (18.11.2026): the app's MCP server for Claude — available false: not in this build (the tablet); running false with error: why
 *  (e.g. the port in use); model / broker: what the tools answer from; calls: the last 50, newest first, arguments only */
export interface McpStatus {
  available: boolean; enabled: boolean; running: boolean; port: number; error?: string;
  /** 0.2.19 (18.11.2026): the plant context for Claude on (default) or switched off */
  contextOn: boolean;
  model?: { source: string; ref: string; commit: string; site: string }; broker?: string;
  calls: { at: number; tool: string; args: Record<string, unknown> }[];
}
/** 0.2.19: one tool of the MCP server, with its input (JSON schema) — for "try a tool" */
export interface McpTool { name: string; title?: string; description?: string; inputSchema: unknown }
export type OrderRow = Awaited<ReturnType<ExplorerApi['orders']>>[number];
export type DecisionRow = Awaited<ReturnType<ExplorerApi['decisions']>>[number];
