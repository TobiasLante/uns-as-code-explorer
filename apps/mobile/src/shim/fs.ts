// node:fs for the tablet build (0.2.12). Two stores, each for what it is used for:
//  - small files (the settings file) synchronously in localStorage — settings.ts reads and writes them with the sync calls;
//  - the clones of model git URLs in IndexedDB (LightningFS) through fs.promises — isomorphic-git and model-git's fetchRemote.
// Both live in the app's private storage on Android; no other app can read them.
import LightningFS from '@isomorphic-git/lightning-fs';

const lfs = new LightningFS('uns-explorer');
const p = lfs.promises;
const key = (f: string) => `fs:${f}`;
const enoent = (f: string) => Object.assign(new Error(`ENOENT: no such file, '${f}'`), { code: 'ENOENT' });

export function readFileSync(f: string): string {
  const v = localStorage.getItem(key(f));
  if (v === null) throw enoent(f);
  return v;
}
export function writeFileSync(f: string, data: string | Uint8Array): void { localStorage.setItem(key(f), typeof data === 'string' ? data : new TextDecoder().decode(data)); }
export function renameSync(a: string, b: string): void {
  const v = localStorage.getItem(key(a));
  if (v === null) throw enoent(a);
  localStorage.setItem(key(b), v);
  localStorage.removeItem(key(a));
}
export function mkdirSync(): void { /* localStorage has no folders */ }
export function existsSync(f: string): boolean { return localStorage.getItem(key(f)) !== null; }
// 0.2.21: the desktop reads the skill's folder for the MCP instructions — the tablet has no folders (and no MCP server)
export function readdirSync(): string[] { return []; }

async function mkdirp(dir: string): Promise<void> {
  let cur = '';
  for (const part of dir.split('/').filter((x) => x !== '')) {
    cur += `/${part}`;
    try { await p.mkdir(cur); } catch (e) { if ((e as { code?: string }).code !== 'EEXIST') throw e; }
  }
}
async function rmrf(path: string): Promise<void> {
  let st;
  try { st = await p.lstat(path); } catch { return; }
  if (st.isDirectory()) {
    for (const name of await p.readdir(path)) await rmrf(`${path}/${name}`);
    await p.rmdir(path);
  } else await p.unlink(path);
}

// the calls isomorphic-git needs, plus recursive mkdir and rm as Node has them
export const promises = {
  readFile: p.readFile.bind(p), writeFile: p.writeFile.bind(p), unlink: p.unlink.bind(p), readdir: p.readdir.bind(p), rmdir: p.rmdir.bind(p),
  stat: p.stat.bind(p), lstat: p.lstat.bind(p), readlink: p.readlink.bind(p), symlink: p.symlink.bind(p),
  mkdir: (dir: string, opts?: { recursive?: boolean }) => (opts?.recursive ? mkdirp(dir) : p.mkdir(dir)),
  rm: (path: string) => rmrf(path),
};
// the comparison's files on disk (desktop only): never reached on the tablet, which runs no comparison — present so the shared code bundles
const desktopOnly = (): never => { throw new Error('not on the tablet: the comparison runs in the desktop app'); };
/** the tablet keeps no comparison files on disk: there is nothing to remove */
export function rmSync(): void { /* nothing on disk to remove */ }
/** the comparison's disk calls: desktop only (they throw on the tablet, which never reaches them) */
export const copyFileSync = desktopOnly, mkdtempSync = desktopOnly, openSync = desktopOnly, writeSync = desktopOnly, write = desktopOnly, read = desktopOnly, readSync = desktopOnly, close = desktopOnly, closeSync = desktopOnly;
export default { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, promises, rmSync, copyFileSync, mkdtempSync, openSync, writeSync, write, read, readSync, close, closeSync };
