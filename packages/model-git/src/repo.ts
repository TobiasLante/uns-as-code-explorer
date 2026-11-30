import * as fs from 'node:fs';
import git from 'isomorphic-git';
import type { ModelRepo, ReleaseTag } from './types.ts';

const RELEASE = /^unsac\/(\d+)\.(\d+)\.(\d+)$/;

// 0.2.0 F1: a person's folder is read at its own branches (refs/heads first) — local commits count; the app's cache clone keeps origin first
export function openRepo(dir: string, opts: { localFirst?: boolean } = {}): ModelRepo {
  const cache = {};
  const branchRefs = (b: string) => (opts.localFirst ? ['refs/heads/' + b, 'refs/remotes/origin/' + b] : ['refs/remotes/origin/' + b, 'refs/heads/' + b]);
  async function commitOf(tag: string): Promise<string> {
    let oid: string | undefined;
    for (const ref of ['refs/tags/' + tag, ...branchRefs(tag)]) {
      try { oid = await git.resolveRef({ fs, dir, ref }); break; } catch { /* try the next ref */ }
    }
    if (oid === undefined) throw new Error('no tag or branch ' + tag);
    for (;;) {
      const { type, object } = await git.readObject({ fs, dir, cache, oid, format: 'parsed' });
      if (type !== 'tag') return oid;
      oid = (object as { object: string }).object;
    }
  }

  async function tags(): Promise<ReleaseTag[]> {
    const names = (await git.listTags({ fs, dir })).filter((t) => RELEASE.test(t));
    const out: ReleaseTag[] = [];
    for (const name of names) {
      const commit = await commitOf(name);
      const { commit: c } = await git.readCommit({ fs, dir, cache, oid: commit });
      out.push({
        name,
        version: name.slice('unsac/'.length),
        commit,
        date: new Date(c.committer.timestamp * 1000).toISOString(),
        author: c.author.name,
        subject: c.message.split('\n')[0]!,
      });
    }
    out.sort((a, b) => {
      const x = a.version.split('.').map(Number);
      const y = b.version.split('.').map(Number);
      return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
    });
    return out;
  }

  async function branch(name: string): Promise<ReleaseTag | undefined> {
    let commit: string | undefined;
    for (const ref of branchRefs(name)) {
      try { commit = await git.resolveRef({ fs, dir, ref }); break; } catch { /* try the next ref */ }
    }
    if (commit === undefined) return undefined;
    const { commit: c } = await git.readCommit({ fs, dir, cache, oid: commit });
    return { name, version: '', commit, date: new Date(c.committer.timestamp * 1000).toISOString(), author: c.author.name, subject: c.message.split('\n')[0]! };
  }

  async function read(tag: string, path: string): Promise<string | undefined> {
    const commit = await commitOf(tag);
    try {
      const { blob } = await git.readBlob({ fs, dir, cache, oid: commit, filepath: path });
      return new TextDecoder().decode(blob);
    } catch (e) {
      if ((e as { code?: string }).code === 'NotFoundError') return undefined;
      throw e;
    }
  }

  async function history(tag: string, path: string, max: number): Promise<{ commit: string; date: string; text: string }[]> {
    const commit = await commitOf(tag);
    const log = await git.log({ fs, dir, cache, ref: commit, filepath: path, depth: max });
    const out: { commit: string; date: string; text: string }[] = [];
    for (const c of log) {
      try {
        const { blob } = await git.readBlob({ fs, dir, cache, oid: c.oid, filepath: path });
        out.push({ commit: c.oid, date: new Date(c.commit.committer.timestamp * 1000).toISOString(), text: new TextDecoder().decode(blob) });
      } catch { /* the file is gone in that commit (a delete is a change too) */ }
    }
    return out;
  }

  async function list(tag: string, d: string): Promise<string[]> {
    const commit = await commitOf(tag);
    const { commit: c } = await git.readCommit({ fs, dir, cache, oid: commit });
    // Walk down to the tree oid for directory d; if it doesn't exist, return [].
    let oid: string = c.tree;
    const parts = d.split('/').filter(Boolean);
    for (const part of parts) {
      const { tree } = await git.readTree({ fs, dir, cache, oid });
      const entry = tree.find((e) => e.path === part);
      if (entry === undefined || entry.type !== 'tree') return [];
      oid = entry.oid;
    }
    // Collect all blob paths under this tree.
    const out: string[] = [];
    async function walk(treeOid: string, base: string): Promise<void> {
      const { tree } = await git.readTree({ fs, dir, cache, oid: treeOid });
      for (const entry of tree) {
        const p = base === '' ? entry.path : base + '/' + entry.path;
        if (entry.type === 'blob') {
          out.push(p);
        } else if (entry.type === 'tree') {
          await walk(entry.oid, p);
        }
      }
    }
    await walk(oid, d);
    out.sort();
    return out;
  }

  return { tags, branch, read, list, history };
}
