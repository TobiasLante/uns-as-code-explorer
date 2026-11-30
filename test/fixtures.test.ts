// P1 oracle: the real test data. The model git (all release tags) and a read-only recording of the werk1 hub are
// present, consistent with each other's stream config, and carry no secrets or customer names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { modelFixtureSkip } from './model-fixture.ts';

const root = join(import.meta.dirname, '..');
const bundle = join(root, 'fixtures', 'model', 'osf-schemas.bundle');
const hubRoot = join(root, 'fixtures', 'hub');
const hubs = readdirSync(hubRoot).filter((d) => existsSync(join(hubRoot, d, 'recording.jsonl'))).map((d) => join(hubRoot, d));

type Rec = { stream: string; seq: number; time: string; subject: string; headers: object; data: string; encoding: string };
const recording = (hub: string): Rec[] =>
  readFileSync(join(hub, 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Rec);

// NATS subject filter match: `*` one token, `>` the rest.
function natsMatch(filter: string, subject: string): boolean {
  const f = filter.split('.');
  const s = subject.split('.');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '>') return s.length > i;
    if (i >= s.length || (f[i] !== '*' && f[i] !== s[i])) return false;
  }
  return f.length === s.length;
}

test('model bundle: 92 tags, unsac/10.3.0 = 5abfeef, unsac/10.2.0 = ca05ef5', { skip: modelFixtureSkip }, () => {
  const heads = execFileSync('git', ['bundle', 'list-heads', bundle], { encoding: 'utf8' }).trim().split('\n');
  const tags = new Map(heads.map((l) => { const [sha, ref] = l.split(' '); return [ref!, sha!]; }));
  assert.equal([...tags.keys()].filter((r) => r.startsWith('refs/tags/')).length, 92);
  // annotated tags point at a tag object; peel through the bundle to the commit
  const peel = (tag: string) => {
    const dir = execFileSync('mktemp', ['-d'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['init', '-q', '--bare', dir]);
    execFileSync('git', ['-C', dir, 'fetch', '-q', bundle, `refs/tags/${tag}:refs/tags/${tag}`]);
    const sha = execFileSync('git', ['-C', dir, 'rev-parse', `${tag}^{commit}`], { encoding: 'utf8' }).trim();
    execFileSync('rm', ['-rf', dir]);
    return sha;
  };
  assert.ok(tags.has('refs/tags/unsac/10.3.0'));
  assert.match(peel('unsac/10.3.0'), /^5abfeef/);
  assert.match(peel('unsac/10.2.0'), /^ca05ef5/);
});

test('there are recordings', () => assert.ok(hubs.length >= 2, hubs.join(', ')));

for (const hub of hubs) {
const name = hub.split('/').pop();

test(`${name}: every line is a JetStream message with stream, seq, time, subject, data`, () => {
  const recs = recording(hub);
  assert.ok(recs.length > 1000, `${recs.length} messages`);
  for (const r of recs) {
    assert.ok(r.stream && Number.isInteger(r.seq) && r.seq > 0 && r.subject, JSON.stringify(r).slice(0, 120));
    assert.ok(!Number.isNaN(Date.parse(r.time)));
    assert.ok(r.encoding === 'utf8' || r.encoding === 'base64');
  }
  const times = recs.map((r) => Date.parse(r.time));
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'ordered by stream time');
  assert.equal(new Set(recs.map((r) => `${r.stream}/${r.seq}`)).size, recs.length, 'no message twice');
});

test(`${name}: each subject lies in a subject filter of its stream (streams.json)`, () => {
  const { streams } = JSON.parse(readFileSync(join(hub, 'streams.json'), 'utf8')) as { streams: { name: string; subjects: string[] }[] };
  const byName = new Map(streams.map((s) => [s.name, s.subjects]));
  for (const r of recording(hub)) {
    const filters = byName.get(r.stream);
    assert.ok(filters, `stream ${r.stream} in streams.json`);
    assert.ok(filters.some((f) => natsMatch(f, r.subject)), `${r.subject} in ${r.stream}`);
  }
});

test(`${name}: no secret streams, no edge keys, no credentials`, () => {
  const text = readdirSync(hub).map((f) => readFileSync(join(hub, f), 'utf8')).join('\n');
  for (const r of recording(hub)) {
    assert.ok(!r.subject.startsWith('unsac.edge-key.'), r.subject);
    assert.ok(!['UNSAC_SECRET', 'UNSAC_RELEASE'].includes(r.stream) && !r.stream.startsWith('KV_'), r.stream);
  }
  assert.doesNotMatch(text, /github_pat_|ghp_[A-Za-z0-9]{20}|glpat-|-----BEGIN|SUAC[A-Z0-9]{20}|SUAA[A-Z0-9]{20}|eyJ0eXAiOiJKV1Qi|"xkey"/);
});
}

// The list of names lives outside the repo (never commit it): UNS_GUARD_NAMES or ~/.config/unsac-customer-names.
const namesFile = process.env.UNS_GUARD_NAMES ?? join(homedir(), '.config', 'unsac-customer-names');
test('fixtures carry no customer name', { skip: !existsSync(namesFile) && 'no names list on this host' }, () => {
  const names = readFileSync(namesFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const hay = [
    ...hubs.flatMap((hub) => readdirSync(hub).map((f) => readFileSync(join(hub, f), 'utf8'))),
    ...(modelFixtureSkip ? [] : [execFileSync('git', ['bundle', 'list-heads', bundle], { encoding: 'utf8' })]),
  ].join('\n').toLowerCase();
  for (const n of names) assert.ok(!hay.includes(n.toLowerCase()), 'a listed customer name is in the fixtures');
});
