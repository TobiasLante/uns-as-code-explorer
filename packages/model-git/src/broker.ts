// The model of a UNSaC read over the broker (unsac.query.model, UNSaC 0.8.1 M1) instead of from the model git: the person sees the model,
// never the git (no clone, no history, no other files). The same ModelRepo as a git, so everything that reads the model stays as it is.
// The UNSaC serves one state ("current", no release tags): its *.json below standard/ and sites/, in gzip pages; a changed model between two
// pages is read again from page 0.
import type { ModelRepo, ReleaseTag } from './types.ts';
import { ModelFetchError } from './types.ts';

/** one request/reply on unsac.query.model over the live connection ({ unavailable } when no UNSaC answers) */
export type ModelAsk = (req: Record<string, unknown>) => Promise<unknown>;

/** the name of the one state a UNSaC serves */
export const BROKER_STATE = 'current';
// a model that keeps changing while it is read is given up after this many fresh starts
const MAX_RESTARTS = 3;

// gzip + base64 to text with the web's own DecompressionStream (Node 18+ and the browser alike: the mobile app bundles this too)
async function unpack(b64: string): Promise<string> {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function failed(r: unknown, what: string): ModelFetchError {
  if (isObj(r) && typeof r['unavailable'] === 'string') return new ModelFetchError('unreachable', `no UNS-as-Code model on this broker (${r['unavailable']})`);
  if (isObj(r) && typeof r['error'] === 'string') return new ModelFetchError('other', `${what}: ${r['error']}${typeof r['why'] === 'string' ? ` — ${r['why']}` : ''}`);
  return new ModelFetchError('other', `${what}: an answer the Explorer cannot read`);
}

/** a ModelRepo over unsac.query.model: tags() none, branch("current") the served state, read/list from the files read once per state */
export function brokerRepo(ask: ModelAsk): ModelRepo {
  let state: { tag: ReleaseTag; files: Map<string, string> } | undefined;

  async function head(): Promise<ReleaseTag> {
    const r = await ask({ op: 'versions' });
    const v = isObj(r) && Array.isArray(r['versions']) ? r['versions'][0] : undefined;
    if (!isObj(v) || typeof v['commit'] !== 'string') throw failed(r, 'the model versions');
    const g = isObj(v['git']) ? v['git'] : undefined;
    const str = (x: unknown) => (typeof x === 'string' ? x : null);
    // the git state is taken only when its commit is a full sha (an older UNSaC sends none; a malformed one is left out, never guessed)
    const git = g && typeof g['commit'] === 'string' && /^[0-9a-f]{40}$/.test(g['commit']) && typeof g['date'] === 'string'
      ? { commit: g['commit'], date: g['date'], branch: str(g['branch']), site: str(g['site']) } : undefined;
    return { name: BROKER_STATE, version: '', commit: v['commit'], date: String(v['date'] ?? ''), author: String(v['author'] ?? 'UNS-as-Code'), subject: String(v['subject'] ?? ''), ...(git ? { git } : {}) };
  }

  // every page of one state; parts of a large file joined in part order
  async function filesAt(commit: string): Promise<Map<string, string> | 'changed'> {
    const files = new Map<string, string>();
    for (let page = 0, pages = 1; page < pages; page++) {
      const r = await ask({ op: 'files', page, commit });
      if (isObj(r) && r['error'] === 'changed') return 'changed';
      if (!isObj(r) || typeof r['data'] !== 'string' || typeof r['pages'] !== 'number') throw failed(r, `the model files, page ${page}`);
      pages = r['pages'];
      const items = JSON.parse(await unpack(r['data'])) as { path: string; text: string; part?: number }[];
      for (const f of items) files.set(f.path, f.part !== undefined && f.part > 0 ? (files.get(f.path) ?? '') + f.text : f.text);
    }
    return files;
  }

  async function load(name: string): Promise<Map<string, string>> {
    if (name !== BROKER_STATE) throw new Error(`no version ${name} on the broker — it serves "${BROKER_STATE}"`);
    for (let i = 0; i < MAX_RESTARTS; i++) {
      const tag = await head();
      if (state?.tag.commit === tag.commit) return state.files;
      const files = await filesAt(tag.commit);
      if (files === 'changed') continue;
      state = { tag, files };
      return files;
    }
    throw new ModelFetchError('other', 'the model kept changing while it was read — try again');
  }

  return {
    async tags() { return []; },
    async branch(name: string) { return name === BROKER_STATE ? head() : undefined; },
    // Serve files of an already loaded state from memory. Calling load() would first ask the UNS-as-Code
    // service for its head, adding a broker round trip to every file read. The state is a snapshot: a newer
    // one is only read when the model is opened again.
    async read(tag: string, path: string) { return tag === BROKER_STATE && state ? state.files.get(path) : (await load(tag)).get(path); },
    async list(tag: string, dir: string) {
      const prefix = dir.replace(/\/+$/, '') + '/';
      return [...(await load(tag)).keys()].filter((p) => p.startsWith(prefix)).sort();
    },
  };
}
