// 0.2.23-rc1 (owner 24.11.2026: "im gui rc version auch anzeigen"): the head shows the release candidate a build was made for. The version
// stays package.json's (the update check and What's new read x.y.z); the candidate comes from the tag the build runs on — v<version>-rcN —
// in CI the pushed tag, locally the tag on HEAD. Any other tag, or none: the version alone.
import { execFileSync } from 'node:child_process';

export function labelOf(version, tag) {
  const m = /^v(\d+\.\d+\.\d+)(-rc\d+)$/.exec(tag ?? '');
  return m !== null && m[1] === version ? version + m[2] : version;
}

export function buildTag(env = process.env) {
  if (env.GITHUB_REF_TYPE === 'tag' && env.GITHUB_REF_NAME) return env.GITHUB_REF_NAME;
  try { return execFileSync('git', ['describe', '--tags', '--exact-match', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}
