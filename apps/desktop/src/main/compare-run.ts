// 0.2.21 (owner 18.11.2026: "MCP/Claude mit zwei Reitern … compare … super mega design" → "wir machen zwei session"): Compare runs two
// Claude Code sessions at the same time on the same question, the same prompt and the same raw system exports. They differ only in the
// plant context: the plant lane has the skill (unsac-context, in its .claude/skills) and the Explorer's MCP server; the plain lane has
// neither. Both may only read (Read, Glob, Grep, Skill — never a shell, never a write, never the web). The Explorer never sees a Claude
// login: Claude Code uses its own (signed in once). Node only — main.ts gives spawn; the tablet never bundles this.
import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix, win32 } from 'node:path';
import { COMPARE_COLUMNS, COMPARE_COLUMNS_PY } from './lane-scripts.ts';
import type { ChildProcess, spawn as spawnFn } from 'node:child_process';
import type { ExportFile } from './compare.ts';
import { writeExport } from './compare.ts';
import type { ClaimCheck, FactCheck, RecipeLine } from './export-lane.ts';

export type LaneId = 'plain' | 'plant';
export interface LaneTool { name: string; detail: string; plant: boolean }
/** 0.2.21 (owner 19.11.2026: "sollten wir fehler nicht prominent darstellen?"): a tool call that was refused or timed out */
export interface LaneProblem { tool: string; why: string }
export interface LaneState {
  problems?: LaneProblem[];
  lane: LaneId;
  status: 'starting' | 'thinking' | 'tool' | 'writing' | 'done' | 'failed' | 'stopped';
  text: string; tools: LaneTool[]; ms: number; turns?: number; model?: string; error?: string;
}
/** 0.2.22 rc8 (owner 21.11.2026: „nicht stillschweigend“): what each lane was given — shown with the answers */
export interface LaneInput { name: string; rows: number; what: string }
export interface CompareInputs { plain: LaneInput[]; plant: LaneInput[]; recipe: RecipeLine[]; record?: { spec: string; anchor: string; counts: Record<string, number>; complete?: boolean; notes?: string[]; ms?: number } }
export interface CompareRunState { question: string; check: string[]; live: boolean; at: number; lanes: Record<LaneId, LaneState>; inputs?: CompareInputs; claims?: Partial<Record<LaneId, ClaimCheck>>; claimsNote?: string; facts?: Partial<Record<LaneId, FactCheck>>;
  /** QA review rc2: the work record could not be built while preparing — asked again once both answers are done (the check waits for it) */
  checking?: boolean }

// 0.2.21 (owner 19.11.2026 "ja bitte", after the morning pulse said "no code execution here"): a shell tool is there, but dontAsk lets it run
// only the plugin's own scripts (PLUGIN_SCRIPTS, prefix rules) — Bash on macOS/Linux, PowerShell or Bash on Windows
const TOOLS = 'Read,Glob,Grep,Skill,Bash,PowerShell';
/** the scripts Claude for Manufacturing ships (relative to the plugin) — the only programs a lane may run */
export const PLUGIN_SCRIPTS = ['shared/scripts/plant_setup.py', 'skills/morning-plant-pulse/scripts/pulse_compute.py', 'skills/morning-plant-pulse/scripts/render_short.py'];
/** prefix rules (measured 19.11.: a prefix rule refuses chained commands that do something; a bare * does not), relative to the lane,
 *  with / and \ (Windows), for the interpreters the skills name and the Windows launcher */
function scriptRules(): string[] {
  const out: string[] = [];
  for (const tool of ['Bash', 'PowerShell']) for (const interp of ['python3 -I', 'python -I', 'py -3 -I']) for (const sep of ['/', '\\'])
    for (const s of PLUGIN_SCRIPTS) out.push(`${tool}(${interp} ${['.claude-lane', 'claude-for-manufacturing', ...s.split('/')].join(sep)}:*)`);
  // 0.2.22 K: the Explorer's own read-only compare script, in both lanes
  for (const tool of ['Bash', 'PowerShell']) for (const interp of ['python3 -I', 'python -I', 'py -3 -I']) for (const sep of ['/', '\\'])
    out.push(`${tool}(${interp} ${['.claude-lane', 'scripts', COMPARE_COLUMNS].join(sep)}:*)`);
  return [...new Set(out)];
}
/** the plant lane's MCP server name (its tools are mcp__uns-explorer__<tool>) */
export const MCP_NAME = 'uns-explorer';
export const LANE_TIMEOUT_MS = 6 * 60 * 1000;
/** how long Claude Code waits for one MCP tool in a lane (its default is 60 s) — longer than UNSaC's longest work record walk (120 s) */
export const MCP_TOOL_TIMEOUT_MS = 180_000;
// audit 0.2.21 finding 5: a lane's answer and its tool list are bounded (finding 6, recordings: none any more — owner 18.11.2026)
export const TEXT_MAX = 200_000;
export const TOOLS_MAX = 500;
export const CLAUDE_CODE_MISSING = 'Claude Code is not installed on this computer. Live side by side runs two Claude Code sessions: Set-up → "Install Claude Code…" runs Anthropic\'s installer (https://claude.com/claude-code); on its first start Claude Code asks you to sign in in the browser with your Claude account. Claude Desktop alone works with the two Claude Desktop ways.';

export const newLane = (lane: LaneId): LaneState => ({ lane, status: 'starting', text: '', tools: [], ms: 0 });

/** the command line of a lane (dir: its folder, which holds mcp.json); the question goes on stdin, never here */
/** 0.2.21 (owner 18.11.2026: "du must die claude for manufacturing plug-ins verwenden"): both lanes load Anthropic's plugin from inside their
 *  folder (under dontAsk a session reads only there); the lane's own files sit in a hidden folder beside it */
export const CFM = 'claude-for-manufacturing';
const laneOwn = (dir: string) => join(dir, '.claude-lane');
export function laneArgs(lane: LaneId, dir: string): string[] {
  const a = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', TOOLS,
    '--plugin-dir', join(laneOwn(dir), CFM),
    '--strict-mcp-config', '--mcp-config', join(laneOwn(dir), 'mcp.json'), '--setting-sources', 'project', '--no-session-persistence',
    // audit 0.2.21 finding 1 (measured, claude 2.1.327): dontAsk refuses every tool use not allowed up front — Read, Grep and Glob outside
    // the lane's folder are refused; the folder's files and the project skill stay (--restricted would drop the skill)
    '--permission-mode', 'dontAsk'];
  // the allowed tools come last (the option takes every value after it): the plant lane's MCP tools, both lanes the plugin's scripts
  a.push('--allowedTools', ...(lane === 'plant' ? [`mcp__${MCP_NAME}`] : []), ...scriptRules());
  return a;
}

/** the same prompt for both lanes */
export function promptFor(question: string, tz: string = Intl.DateTimeFormat().resolvedOptions().timeZone, python = 'python3'): string {
  return [
    'You are helping a plant manager. The files in this folder are exports from the plant\'s systems (ERP, MES, QMS, WMS, machine signals).',
    // owner 18.11.2026 "du must die claude for manufacturing plug-ins verwenden": the same words in both sessions — Claude picks the skill
    // live run 18.11. ~21:00Z: asked only to "use" them, the plant session went straight to its tools — so: load the skill first, both sessions
    'Start by loading the matching one of your Claude for Manufacturing skills with the Skill tool (for example root-cause-capa for an 8D, breakdown-diagnosis for a stopped machine, morning-plant-pulse for the morning report), then follow it.',
    'Answer the question with what you can find. Name where each fact comes from. If something cannot be answered, say so and why.',
    // own 8D run 23.11.2026: the model lane searched an NCR file for the order number (an NCR names its inspection lot) and wrote "no NCR" —
    // the notes files say what each export holds and how its rows were chosen; the same words for both lanes
    // owner 24.11.2026 („das gibt es öfters“): a folder without notes made the answers say "the folder contains no files ending in
    // -notes.txt" — the line is a condition, never a promise
    'If the folder has files ending in -notes.txt, read them first: they say what each export holds and how its rows were selected.',
    // measured on the demo laptop 19.11.: python3/python were the Store's stubs, the real Python answered to "py -3" — the detected command
    `Claude for Manufacturing's own scripts may run from this folder by their relative path, with Python as this computer has it (${python}), for example: ${python} -I .claude-lane/claude-for-manufacturing/shared/scripts/plant_setup.py find — no other command; where a skill writes "python3", use "${python}". Run each script as one command exactly so, from this folder: never with cd, ls, a variable or "&&"/";" before or after it (a chained command is refused).`,
    // live run 19.11.: the pulse engine assumed a US zone (no plant profile; the model holds no zone for the site) — this computer's zone
    `Times: the plant's local time zone is ${tz} (this computer's setting); when you run the morning pulse engine, pass --tz ${tz}.`,
    // 0.2.22 K (owner's 8D list: compare within one record set, always computed): the Explorer's read-only compare script, both lanes
    `To compare one column with another in one CSV (cycle time against scrap, shift or cavity against scrap), run: ${python} -I .claude-lane/scripts/${COMPARE_COLUMNS} --file <file>.csv --by <column> --value <column> [--where <column>=<value>] — it prints n, correlations or per-group statistics as JSON. Compute such comparisons; do not estimate them by reading.`,
    // owner 19.11.2026: "der output ist nicht vergleichbar" — one answer frame for both sessions
    'Answer in English with exactly these three parts, nothing before them:',
    '1. Short answer — at most three sentences.',
    // 0.2.22 K4 (owner's 8D review 20.11.: model terms in the text are not quotable): plain words in the table, model terms only at the end
    '2. Facts — a table: fact · source (the system and its export, for example "ERP production orders", "QMS inspections") · how it is linked, in plain words (for example "the confirmation names the order", "same lot number only").',
    '3. What cannot be answered — each item with the reason.',
    // 0.2.24 (QA rc5 review: answers opened with "Status: I've pulled …", named "export-notes.txt" and "pulse_compute.py" and quoted an
    // engine's "planning export did not land"): the reader is the plant manager, the working steps are not the report
    'Begin directly with "1. Short answer"; never describe what you did, are doing or will do.',
    'In parts 1 to 3 name the system a fact comes from; file names, scripts and tools only in the "Data basis:" line. When a step or script failed, say in plain words what could not be found or computed; never quote an error message.',
    // QA review v0.3.0-rc1: answers said "some counting was refused as a command", "a script run … was refused" and one asked for
    // "permission to run a script" — nobody reads along who could allow it; the reader needs the figure that is missing, not the tool's no
    'Never write about permissions, refused or blocked commands, or ask for permission — nobody can grant it here. Name the figure that could not be computed and from which data it would come.',
    // QA review v0.3.0-rc3: "`qty_found` is 1", "`approval_state` awaiting approval", "the environment rate `MFG_DOWNTIME_COST_PER_HOUR`",
    // "the shell was not available to scan the exports" — field, variable and tool names in the report are not plant language
    'In parts 1 to 3 write plant language: no field, column or variable names, no code formatting, and nothing about shells, tools, engines or queries — "the quantity found is 1", not "`qty_found` is 1"; "no downtime cost rate is set", not the name of a setting.',
    // QA review v0.3.0-rc4: "no maintenance data … in this folder", "the walk was cut off at the time limit", "the confirmations were still
    // loading" — the reader has no folder and sees no walk: what is missing is told as data of the plant, not as how it was fetched
    'Say what is missing as plant data, never how it was fetched: not "in this folder", "the walk was cut off", "still loading" or "time limit", but for example "the maintenance records for these machines are not in the exports" or "not all of the order\'s confirmations could be read".',
    // the plant manager reads the answer without the prompt: a reference to "the instructions" points at text they never saw
    'Never refer to these instructions or to what you were told (no "as instructed", "as asked", "per the prompt"); state the fact itself.',
    'Close with one line "Data basis:" — the files, tools and model version used; model terms (edge names, file paths) belong only there.',
    '',
    `Question: ${question}`,
  ].join('\n');
}

/** the lanes' folders under root (made anew): the same raw exports in both; the plant lane adds the skill and the Explorer's MCP server */
/** a folder copied by reading and writing each file (in the packaged app the source sits inside app.asar) */
// 0.3.0 (QA journey on rc2: a stall right after the preparation, before the lanes start): read and written without holding the app
async function copyTree(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const e of await readdir(from, { withFileTypes: true })) {
    if (e.isDirectory()) await copyTree(join(from, e.name), join(to, e.name));
    else if (e.isFile()) await writeFile(join(to, e.name), await readFile(join(from, e.name)));
  }
}
// 0.2.22 rc8: plainFiles — the left lane's own files (the user's exports); without them both lanes get `files`
export async function prepareLanes(root: string, files: ExportFile[], skillDir: string, mcpUrl: string, cfmDir?: string, bridge?: { files: ExportFile[]; notes: string[] }, plainFiles?: ExportFile[]): Promise<{ plain: string; plant: string }> {
  // the previous run's lanes (their exports: large files) removed without holding the app
  await rm(root, { recursive: true, force: true });
  const out = { plain: join(root, 'plain'), plant: join(root, 'plant') };
  for (const [lane, d] of Object.entries(out) as [LaneId, string][]) {
    // every file is written off the main thread: beside the exports (hundreds of MB) the disk is busy, and a synchronous write waits for it
    await mkdir(d, { recursive: true });
    for (const f of lane === 'plain' && plainFiles !== undefined ? plainFiles : files) if (!f.name.startsWith('_')) await writeExport(f, join(d, f.name));
    const servers = lane === 'plant' ? { [MCP_NAME]: { type: 'http', url: mcpUrl } } : {};
    await mkdir(laneOwn(d), { recursive: true });
    await writeFile(join(laneOwn(d), 'mcp.json'), JSON.stringify({ mcpServers: servers }, null, 2));
    await mkdir(join(laneOwn(d), 'scripts'), { recursive: true });
    await writeFile(join(laneOwn(d), 'scripts', COMPARE_COLUMNS), COMPARE_COLUMNS_PY);
    if (cfmDir !== undefined) await copyTree(cfmDir, join(laneOwn(d), CFM));
  }
  // 0.2.21 the bridge to Claude for Manufacturing's compute engine (cfm-bridge.ts): its files into the plant lane only, its notes beside
  if (bridge !== undefined) {
    for (const f of bridge.files) { await mkdir(dirname(join(out.plant, f.name)), { recursive: true }); await writeExport(f, join(out.plant, f.name)); }
    await writeFile(join(laneOwn(out.plant), 'bridge-notes.txt'), bridge.notes.join('\n') + (bridge.notes.length > 0 ? '\n' : ''));
  }
  const skill = join(out.plant, '.claude', 'skills', 'unsac-context');
  await mkdir(join(skill, 'references'), { recursive: true });
  // read and written, not copied: in the packaged app the skill sits inside app.asar
  await writeFile(join(skill, 'SKILL.md'), await readFile(join(skillDir, 'SKILL.md')));
  for (const f of (await readdir(join(skillDir, 'references'))).filter((x) => x.endsWith('.md'))) await writeFile(join(skill, 'references', f), await readFile(join(skillDir, 'references', f)));
  return out;
}

/** which of the ids stand as whole IDs in the named files of a lane's folder. Whole: "Q-1" is not found in "Q-12" or "NCR-Q-1", so a
 *  mistyped ID that is only a part of a real one stays unknown. Read as streams, line by line: an export holds up to some ten thousand rows */
export async function idsInFiles(dir: string, names: readonly string[], ids: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const ID_CHAR = /[A-Za-z0-9_\-]/;
  const whole = (line: string, id: string): boolean => {
    for (let i = line.indexOf(id); i >= 0; i = line.indexOf(id, i + 1)) if (!ID_CHAR.test(line[i - 1] ?? '') && !/^(?:[A-Za-z0-9_\-]|[.:%][A-Za-z0-9])/.test(line.slice(i + id.length))) return true;
    return false;
  };
  for (const name of names) {
    const left = ids.filter((id) => !found.has(id));
    if (left.length === 0) break;
    const file = join(dir, name);
    if (!(await access(file).then(() => true, () => false))) continue;
    for await (const line of createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })) for (const id of left) if (!found.has(id) && whole(line, id)) found.add(id);
  }
  return found;
}

const short = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
function toolDetail(input: unknown): string {
  if (typeof input !== 'object' || input === null) return '';
  const o = input as Record<string, unknown>;
  // a path: its file name only (the lane's folder says nothing)
  if (typeof o['file_path'] === 'string') return short((o['file_path'] as string).split(/[\\/]/).pop()!);
  for (const k of ['pattern', 'skill', 'name', 'id', 'query', 'path']) if (typeof o[k] === 'string') return short(k === 'path' ? (o[k] as string).split(/[\\/]/).pop()! : o[k] as string);
  const vals = Object.values(o).filter((v) => typeof v === 'string') as string[];
  return short(vals.join(' · '));
}

type Json = Record<string, any>;

function applyStreamEvent(s: LaneState, d: Json): void {
  const e = d['event'] ?? {};
  if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && typeof e.delta.text === 'string') { if (s.text.length < TEXT_MAX) s.text = (s.text + e.delta.text).slice(0, TEXT_MAX); s.status = 'writing'; }
  else if (e.type === 'content_block_start' && e.content_block?.type === 'thinking') s.status = 'thinking';
  else if (e.type === 'message_start' && s.text !== '' && !s.text.endsWith('\n\n')) s.text += '\n\n';
}

function applyAssistant(s: LaneState, d: Json): void {
  for (const c of d['message']?.content ?? []) {
    // Text written before a tool call is narration (e.g. "Still working: …"), not the answer; the answer comes after the tool call, so drop it
    if (c?.type === 'tool_use') s.text = '';
    if (c?.type === 'tool_use' && typeof c.name === 'string' && s.tools.length < TOOLS_MAX) {
      s.tools = [...s.tools, { name: String(c.name).replace(`mcp__${MCP_NAME}__`, ''), detail: toolDetail(c.input), plant: String(c.name).startsWith(`mcp__${MCP_NAME}__`) }];
      s.status = 'tool';
    }
  }
}

function toolResultText(c: Json): string {
  if (typeof c.content === 'string') return c.content;
  return Array.isArray(c.content) ? c.content.map((x: { text?: string }) => x?.text ?? '').join(' ') : '';
}

function applyUser(s: LaneState, st: LaneState, d: Json): void {
  // a tool result that was refused (dontAsk) or timed out is a problem of the run — counted with its tool and reason, shown in the lane head
  for (const c of d['message']?.content ?? []) {
    if (c?.type !== 'tool_result') continue;
    const text = toolResultText(c);
    const refused = /permission to use \S+ has been denied|has been denied|not allowed/i.test(text), timedOut = /timed out|timeout/i.test(text);
    if (!refused && !timedOut && c.is_error !== true) continue;
    const call = [...st.tools].reverse()[0];
    const why = refused ? 'refused (only the plugin\'s scripts may run)' : timedOut ? 'timed out' : short(text, 120) || 'failed';
    s.problems = [...(s.problems ?? []), { tool: call?.name ?? 'tool', why }].slice(0, 50);
  }
}

/** the answer from its first part on: a sentence about the work itself before it ("Status: the figures are computed and I'm writing the
 *  report now.") is no part of the report. Only a short lead is dropped; an answer without the heading stays as it is */
const LEAD_MOST = 600;
export function fromFirstPart(text: string): string {
  const at = /^[#*\s]*1\.\s*\**\s*Short answer/im.exec(text);
  return at !== null && at.index > 0 && at.index <= LEAD_MOST ? text.slice(at.index).trimStart() : text;
}
function applyResult(s: LaneState, d: Json): void {
  if (typeof d['duration_ms'] === 'number') s.ms = d['duration_ms'];
  if (typeof d['num_turns'] === 'number') s.turns = d['num_turns'];
  // own runs 23.11.2026 on PROD: two lanes ended "failed" with an empty reason and a cut answer — the reason as Claude Code gives it:
  // its result text, else its subtype and its errors, never an empty line
  if (d['is_error'] === true || d['subtype'] !== 'success') {
    const errs = Array.isArray(d['errors']) ? (d['errors'] as unknown[]).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ') : '';
    const why = [typeof d['result'] === 'string' ? d['result'].trim() : '', `${String(d['subtype'] ?? 'no subtype')}${d['is_error'] === true ? ', is_error' : ''}`, errs].filter((x) => x !== '').join(' — ');
    s.status = 'failed'; s.error = short(why || 'Claude Code stopped', 400);
    return;
  }
  s.status = 'done';
  const final = typeof d['result'] === 'string' ? d['result'].trim() : '';
  if (s.text.trim() === '') s.text = final;
  // the answer is the final message: text of an earlier message with no tool call after it stays out (QA review 0.3.1: "Checking the
  // ERP data for sgm-04: …" stood before "1. Short answer"); taken only where the final message is the end of what was written
  else if (final !== '' && s.text.trimEnd().endsWith(final)) s.text = final;
  s.text = fromFirstPart(s.text);
}

/** one line of claude's stream-json applied to a lane; each message type has its own helper so the branches stay flat */
export function applyLine(st: LaneState, line: string): LaneState {
  let d: Json;
  try { d = JSON.parse(line) as Json; } catch { return st; }
  const s: LaneState = { ...st, tools: st.tools };
  if (d['type'] === 'system' && d['subtype'] === 'init') { if (typeof d['model'] === 'string') s.model = d['model']; s.status = 'thinking'; }
  else if (d['type'] === 'stream_event') applyStreamEvent(s, d);
  else if (d['type'] === 'assistant') applyAssistant(s, d);
  else if (d['type'] === 'user') applyUser(s, st, d);
  else if (d['type'] === 'result') applyResult(s, d);
  return s;
}

/** Explains why a lane ended without Claude Code's result line. The reason is never empty: the last stderr line is used when there is one,
 *  otherwise the end signal or exit code is named. Taking the last line of an empty stderr gave "" and hid the fallback, so the user saw an
 *  error with no reason. A lane that ends without a result has a cut answer, and the message says so. */
export function laneEndReason(code: number | null, signal: NodeJS.Signals | null, stderr: string): string {
  if (/log ?in|not logged|authenticat|\/login/i.test(stderr)) return 'Claude Code is not signed in — run "claude" once in a terminal and sign in.';
  const last = stderr.trim().split('\n').map((x) => x.trim()).filter((x) => x !== '').at(-1);
  if (last !== undefined) return last;
  if (signal) return `Claude Code was ended from outside (${signal}) before it finished — the answer stops where it was cut`;
  return `Claude Code ended (exit ${code ?? '?'}) without its result — the answer stops where it was cut`;
}

/** where Claude Code is: the PATH, then where its installers put it. 0.2.21 (owner 19.11.2026 on the demo laptop: "das mit dem login geht
 *  null"): never the copy Claude Desktop keeps for its Code tab (%APPDATA%\\Claude\\claude-code\\…, macOS …/Application Support/Claude/claude-code/…)
 *  — measured there: started from outside it hangs and takes no sign-in. Without a standalone install nothing is found and Set-up offers
 *  Anthropic's installer. A PATH entry under WindowsApps (Desktop's alias) or into Desktop's claude-code folder is skipped. */
export function findClaude(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync,
  list: (d: string) => string[] = (d) => { try { return readdirSync(d); } catch { return []; } }): string | undefined {
  const P = platform === 'win32' ? win32 : posix;
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const home = env['USERPROFILE'] ?? env['HOME'] ?? '';
  // audit 0.2.21 finding 8: a relative PATH entry would be read against the app's folder — never taken
  const dirs = [...(env['PATH'] ?? env['Path'] ?? '').split(platform === 'win32' ? ';' : ':').filter((x) => x !== '' && P.isAbsolute(x) && !/[\\/]WindowsApps[\\/]?$/i.test(x) && !/[\\/]Claude[\\/]claude-code([\\/]|$)/i.test(x)),
    P.join(home, '.local', 'bin'), P.join(home, '.claude', 'local'), ...(env['APPDATA'] ? [P.join(env['APPDATA'], 'npm')] : []), ...(platform === 'win32' ? [] : ['/usr/local/bin', '/opt/homebrew/bin'])];
  for (const d of dirs) for (const n of names) { const p = P.join(d, n); if (exists(p)) return p; }
  return undefined;
}

/** 0.2.21 (measured on the owner's demo laptop 19.11.2026: "es geht kein fenster auf"): a visible PowerShell window running `script` — the
 *  app starts PowerShell hidden, and that window passed "hidden" on and mangled the quotes of -Command; so the window is asked for with
 *  -WindowStyle Normal and both layers go encoded (UTF-16LE base64), no quoting on the way */
function psWindow(spawn: typeof spawnFn, script: string) {
  const enc = (s: string) => Buffer.from(s, 'utf16le').toString('base64');
  const outer = `Start-Process powershell -WindowStyle Normal -ArgumentList '-NoExit','-ExecutionPolicy','Bypass','-EncodedCommand','${enc(script)}'`;
  return spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', enc(outer)], { detached: true, windowsHide: true, stdio: 'ignore' });
}

/** 0.2.21 (owner 18.11.2026): one click — Anthropic's official installer in a visible window, then "claude" to sign in. The command is fixed:
 *  nothing from the page goes into it. The installer puts claude into ~/.local/bin, so it is started from there (the new PATH is not yet
 *  known to that window). */
export function installClaudeCode(spawn: typeof spawnFn, platform: NodeJS.Platform = process.platform): { ok: true } | { ok: false; message: string } {
  try {
    const k = platform === 'win32'
      ? psWindow(spawn, "Write-Host 'Installing Claude Code (Anthropic) ...' -ForegroundColor Yellow\nirm https://claude.ai/install.ps1 | iex\nWrite-Host 'Starting Claude Code - sign in with your Claude account in the browser, then close this window.' -ForegroundColor Yellow\n& \"$env:USERPROFILE\\.local\\bin\\claude.exe\"")
      : platform === 'darwin'
        ? spawn('osascript', ['-e', 'tell application "Terminal" to do script "curl -fsSL https://claude.ai/install.sh | bash; ~/.local/bin/claude"', '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' })
        : spawn('x-terminal-emulator', ['-e', 'bash', '-lc', 'curl -fsSL https://claude.ai/install.sh | bash; exec ~/.local/bin/claude'], { detached: true, stdio: 'ignore' });
    k.on('error', () => undefined);
    k.unref();
    return { ok: true };
  } catch (e) { return { ok: false, message: `the installer could not be opened: ${(e as Error).message}` }; }
}

/** 0.2.21 (owner 19.11.2026: "muss mich nur einloggen was allerdings komisch ist" — Claude Code keeps its own sign-in, also the one Claude
 *  Desktop brings): a visible window with the Claude Code the Explorer found, so the person signs in once with the Claude account. The path
 *  is the found one (never from the page), quoted for the shell of that window. */
export function signInClaudeCode(spawn: typeof spawnFn, platform: NodeJS.Platform, path: string): { ok: true } | { ok: false; message: string } {
  try {
    const k = platform === 'win32'
      ? psWindow(spawn, `Write-Host 'Claude Code - sign in with your Claude account in the browser (type /login if it does not ask), then close this window.' -ForegroundColor Yellow\n& '${path.replace(/'/g, "''")}'`)
      : platform === 'darwin'
        ? spawn('osascript', ['-e', `tell application "Terminal" to do script "'${path.replace(/'/g, "'\\''")}'"`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' })
        : spawn('x-terminal-emulator', ['-e', path], { detached: true, stdio: 'ignore' });
    k.on('error', () => undefined);
    k.unref();
    return { ok: true };
  } catch (e) { return { ok: false, message: `the sign-in could not be opened: ${(e as Error).message}` }; }
}

/** 0.2.21 (owner 19.11.2026: "python vorher prüfen"): the Python that really runs — Windows: py -3, python, python3 (python3/python are
 *  often the Microsoft Store's stubs there, measured on the demo laptop); elsewhere python3, python. run(cmd, args) runs it (main.ts:
 *  execFile with a short timeout); a stub does not run and is skipped */
export async function detectPython(platform: NodeJS.Platform, run: (cmd: string, args: string[]) => Promise<{ ok: boolean; out: string }>): Promise<{ cmd: string; version: string } | undefined> {
  const tries: [string, string[]][] = platform === 'win32' ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]];
  for (const [cmd, pre] of tries) {
    const r = await run(cmd, [...pre, '--version']).catch(() => ({ ok: false, out: '' }));
    if (r.ok && /^Python 3\./.test(r.out.trim())) return { cmd: [cmd, ...pre].join(' '), version: r.out.trim() };
  }
  return undefined;
}

export interface CompareRun { state(): CompareRunState; stop(): void; done: Promise<CompareRunState>; annotate(p: Partial<Pick<CompareRunState, 'claims' | 'claimsNote' | 'facts' | 'checking' | 'inputs'>>): void }

/** both lanes start at once; state() is read by the page while they run */
export function startCompare(o: { claude: string; question: string; check: string[]; lanes: { plain: string; plant: string }; spawn: typeof spawnFn; timeoutMs?: number; python?: string; inputs?: CompareInputs }): CompareRun {
  const st: CompareRunState = { question: o.question, check: o.check, live: true, at: Date.now(), lanes: { plain: newLane('plain'), plant: newLane('plant') }, ...(o.inputs !== undefined ? { inputs: o.inputs } : {}) };
  const kids: ChildProcess[] = [];
  // audit 0.2.21 finding 2: on Windows a .cmd shim runs under cmd.exe — killing cmd.exe left Claude running; the whole tree goes
  const kill = (k: ChildProcess) => {
    if (process.platform === 'win32' && k.pid !== undefined) { try { o.spawn('taskkill', ['/pid', String(k.pid), '/T', '/F'], { windowsHide: true }).on('error', () => undefined); } catch { k.kill(); } }
    else k.kill();
  };
  const prompt = promptFor(o.question, undefined, o.python);
  // a .cmd (npm's shim on Windows) only runs through the shell; every argument is ours, quoted
  const viaShell = /\.cmd$/i.test(o.claude);
  const one = (lane: LaneId): Promise<void> => new Promise((resolve) => {
    const t0 = Date.now();
    const args = laneArgs(lane, o.lanes[lane]);
    let kid: ChildProcess;
    try {
      // own runs 24.11.2026: order_context and model_gaps "timed out" — Claude Code gives an MCP tool 60 s by default, while the work record
      // walks up to 60 s in UNSaC (0.7.11 U2, up to 120 s on request) and the index reads have their own budget; the lanes give the tools
      // longer than the longest of these, so Claude never gives up before the tool answers
      const env = { ...process.env, MCP_TOOL_TIMEOUT: String(MCP_TOOL_TIMEOUT_MS) };
      kid = viaShell ? o.spawn(`"${o.claude}"`, args.map((a) => `"${a}"`), { cwd: o.lanes[lane], shell: true, windowsHide: true, env })
        : o.spawn(o.claude, args, { cwd: o.lanes[lane], windowsHide: true, env });
    } catch (e) { st.lanes[lane] = { ...st.lanes[lane], status: 'failed', error: (e as Error).message }; resolve(); return; }
    kids.push(kid);
    let buf = '', err = '', skipping = false;
    const timer = setTimeout(() => { st.lanes[lane] = { ...st.lanes[lane], status: 'failed', error: `no answer after ${Math.round((o.timeoutMs ?? LANE_TIMEOUT_MS) / 60000)} minutes` }; kill(kid); }, o.timeoutMs ?? LANE_TIMEOUT_MS);
    kid.stdout?.setEncoding('utf8');
    kid.stdout?.on('data', (c: string) => {
      // audit 0.2.21 finding 5 / live run 18.11.: a line over 1 MB (a big tool result) is skipped up to its end — the lane goes on, the
      // memory stays bounded; what the page shows (text, tool calls) comes in small lines
      if (skipping) { const n = c.indexOf('\n'); if (n < 0) return; skipping = false; c = c.slice(n + 1); }
      buf += c;
      if (buf.length > 1_000_000 && buf.indexOf('\n') < 0) { buf = ''; skipping = true; return; }
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); st.lanes[lane] = applyLine(st.lanes[lane], line); }
      if (!['done', 'failed', 'stopped'].includes(st.lanes[lane].status)) st.lanes[lane].ms = Date.now() - t0;
    });
    kid.stderr?.setEncoding('utf8');
    kid.stderr?.on('data', (c: string) => { err = (err + c).slice(-2000); });
    kid.on('error', (e) => { st.lanes[lane] = { ...st.lanes[lane], status: 'failed', error: e.message }; });
    kid.on('close', (code, signal) => {
      clearTimeout(timer);
      if (buf.trim() !== '') st.lanes[lane] = applyLine(st.lanes[lane], buf);
      const l = st.lanes[lane];
      if (!['done', 'failed', 'stopped'].includes(l.status)) st.lanes[lane] = { ...l, status: 'failed', error: short(laneEndReason(code, signal, err), 400) };
      if (st.lanes[lane].ms === 0) st.lanes[lane].ms = Date.now() - t0;
      resolve();
    });
    kid.stdin?.on('error', () => undefined);
    kid.stdin?.end(prompt);
  });
  const done = Promise.all([one('plain'), one('plant')]).then(() => st);
  return {
    state: () => structuredClone(st),
    stop: () => { for (const l of ['plain', 'plant'] as const) if (!['done', 'failed'].includes(st.lanes[l].status)) st.lanes[l] = { ...st.lanes[l], status: 'stopped' }; for (const k of kids) if (k.exitCode === null) kill(k); },
    done,
    annotate: (p) => { Object.assign(st, p); },
  };
}

export { editionOf } from './edition.ts';
