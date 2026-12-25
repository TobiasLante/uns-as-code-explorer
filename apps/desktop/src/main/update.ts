// 0.2.0 U1: "a new version is available" — one question to GitHub's latest release at start (the person can switch it off);
// the only call the app makes besides the broker and the model git
export const LATEST_API = 'https://api.github.com/repos/TobiasLante/uns-as-code-explorer/releases/latest';
const PAGE = 'https://github.com/TobiasLante/uns-as-code-explorer/releases/';

/** How often the running app checks GitHub for a new release. A laptop that stays open for days would otherwise never learn about an update that came out after startup. */
export const UPDATE_EVERY_MS = 6 * 3600 * 1000;

// major, minor, patch and the candidate number: "x.y.z-rcN" → N, a release → Infinity (a release is newer than its own candidates)
const parts = (v: string): number[] | undefined => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-rc(\d+))?$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : Infinity] : undefined;
};

/** true when version a is strictly newer than b; a version that cannot be read gives false, so an odd tag never raises a false "update available" */
export function newerThan(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}

export function updateFrom(release: unknown, current: string): { version: string; page: string } | undefined {
  if (typeof release !== 'object' || release === null) return undefined;
  const r = release as Record<string, unknown>;
  if (r['draft'] === true || typeof r['tag_name'] !== 'string' || typeof r['html_url'] !== 'string' || !r['html_url'].startsWith(PAGE)) return undefined;
  const version = r['tag_name'].replace(/^v/, '');
  return newerThan(version, current) ? { version, page: r['html_url'] } : undefined;
}

/** asks GitHub once; offline, slow (4 s) or any error ⇒ undefined, never a throw */
export async function checkUpdate(current: string, fetcher: typeof fetch = fetch): Promise<{ version: string; page: string } | undefined> {
  try {
    const res = await fetcher(LATEST_API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'uns-as-code-explorer' }, signal: AbortSignal.timeout(4000) });
    return res.ok ? updateFrom(await res.json(), current) : undefined;
  } catch { return undefined; }
}
