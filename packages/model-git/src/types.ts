// The contract of model-git. Written by the orchestrator; repo.ts implements it.

/** a release tag unsac/<major>.<minor>.<patch> of the model git */
export interface ReleaseTag {
  /** the tag name, e.g. "unsac/10.3.0" */
  name: string;
  /** "10.3.0" */
  version: string;
  /** full sha of the commit the tag points to (annotated tags peeled) */
  commit: string;
  /** committer time of that commit, ISO 8601 UTC (Date.toISOString) */
  date: string;
  /** author name of that commit */
  author: string;
  /** first line of that commit's message */
  subject: string;
  /** 0.3.0 (UNSaC 0.9.0 P2): the model git the UNSaC serves from — its HEAD commit and committer date, the branch it follows (null when
   *  detached) and the site it serves (null = all); only a model read over the broker has it, and only from UNSaC 0.9.0 on */
  git?: { commit: string; date: string; branch: string | null; site: string | null };
}

export interface ModelRepo {
  /** every release tag, newest version first (numeric: 10.3.0 before 9.0.0) */
  tags(): Promise<ReleaseTag[]>;
  /** the head of a branch, as a version to read at (UX-P14B): name = the branch name, version = '' (no release), the other fields
   *  as for a tag. The branch is looked up as refs/remotes/origin/<name> (a fetched remote), then refs/heads/<name>.
   *  undefined when there is no such branch. read() and list() accept this name like a tag name (a tag of that name wins). */
  branch(name: string): Promise<ReleaseTag | undefined>;
  /** the text of a file at a tag; undefined if the file does not exist there. Throws for an unknown tag. */
  read(tag: string, path: string): Promise<string | undefined>;
  /** every file path below dir at a tag (recursive, repo-relative, ascending); [] if dir does not exist there. Throws for an unknown tag. */
  list(tag: string, dir: string): Promise<string[]>;
  /** UX-G1 (0.2.13): the commits up to the tag that changed this file, newest first (at most max), each with the file's text there
   *  (date = committer time, ISO 8601 UTC). Optional: a reader without git history has none. */
  history?(tag: string, path: string, max: number): Promise<{ commit: string; date: string; text: string }[]>;
}

/** where the model comes from, parsed from what the person typed (UX-P14B) */
export type ModelSource =
  | { kind: 'folder'; dir: string }
  /** cloneUrl: what git fetches; ref: the branch named in the link (github …/tree/<ref>); cacheKey: the folder below the cache — a
   *  readable host prefix and 32 hex of the SHA-256 of cloneUrl ([a-z0-9_-] only, F2 0.2.14), never a path taken from the URL */
  | { kind: 'url'; cloneUrl: string; ref?: string; cacheKey: string }
  /** 0.2.24: the model of the UNSaC on the connected broker (a person sees the model, never the model git), typed as
   *  "uns-as-code:" — read over unsac.query.model, never cloned */
  | { kind: 'broker' };

/** how fetchRemote may fetch (0.2.14 security round) */
export interface FetchOptions {
  /** the git token, sent as the password of user x-access-token */
  token?: string;
  /** F3: the origin the token belongs to, e.g. "https://github.com" (a URL counts by its origin). The token is offered only when git
   *  asks for credentials for an https URL of exactly this origin — never over http://, never to another host or port. Not given: the
   *  origin of the clone URL, if that is https. Empty or not a URL: the token is sent nowhere. */
  tokenOrigin?: string;
  /** F18: the most bytes one fetch or clone may receive over all its requests (default 300 MB) */
  maxBytes?: number;
  /** F18: how long the network part of one fetch or clone may take, in ms (default 180 s) */
  timeoutMs?: number;
}

export type FetchFailure = 'auth' | 'not-found' | 'unreachable' | 'other';

export class ModelFetchError extends Error {
  constructor(readonly reason: FetchFailure, message: string) {
    super(message);
    this.name = 'ModelFetchError';
  }
}

export interface FetchResult {
  /** the local clone, for openRepo */
  dir: string;
  /** set when the fetch failed but an earlier clone is there: the model is read from that (possibly old) state */
  offline?: ModelFetchError;
}
