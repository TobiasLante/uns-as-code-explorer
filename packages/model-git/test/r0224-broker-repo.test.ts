// 0.2.24: the model of a UNSaC read over the broker, so a person sees the model and never the model git
// (unsac.query.model, UNSaC 0.8.1 M1) — brokerRepo is a ModelRepo like the git, so loadModel reads it as it reads a git, without a clone.
// The UNSaC here is a stand-in that answers as UNSaC's answerModel does (versions; gzip pages; a file in parts; "changed" between pages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { brokerRepo, BROKER_STATE, loadModel, parseModelSource } from '../src/index.ts';

type F = { path: string; text: string; part?: number; parts?: number };
const pack = (files: F[]) => gzipSync(Buffer.from(JSON.stringify(files))).toString('base64');

// a stand-in UNSaC: its files, cut into pages of at most perPage files; files longer than split chars come in parts
function unsac(files: Record<string, string>, opts: { perPage?: number; split?: number } = {}) {
  const st = { files: { ...files }, asks: [] as Record<string, unknown>[], changeAfterPage0: false };
  const commit = () => createHash('sha256').update(JSON.stringify(Object.entries(st.files).sort())).digest('hex');
  const pages = (): F[][] => {
    const items: F[] = [];
    for (const [path, text] of Object.entries(st.files).sort()) {
      const n = opts.split !== undefined && text.length > opts.split ? Math.ceil(text.length / opts.split) : 1;
      if (n === 1) items.push({ path, text });
      else for (let i = 0; i < n; i++) items.push({ path, text: text.slice(i * opts.split!, (i + 1) * opts.split!), part: i, parts: n });
    }
    const per = opts.perPage ?? 1000, out: F[][] = [];
    for (let i = 0; i < items.length; i += per) out.push(items.slice(i, i + per));
    return out.length > 0 ? out : [[]];
  };
  const ask = async (req: Record<string, unknown>): Promise<unknown> => {
    st.asks.push(req);
    if (req['op'] === 'versions') return { versions: [{ name: 'current', version: '', commit: commit(), date: '2026-11-25T10:00:00.000Z', author: 'UNS-as-Code', subject: 'the model this UNSaC serves' }] };
    if (req['op'] === 'files') {
      if (req['commit'] !== undefined && req['commit'] !== commit()) return { error: 'changed', why: 'read again' };
      const p = pages(), page = req['page'] as number;
      const reply = { commit: commit(), page, pages: p.length, data: pack(p[page]!) };
      if (page === 0 && st.changeAfterPage0) { st.changeAfterPage0 = false; st.files['sites/werk1/recipes/r.json'] = JSON.stringify({ recipeId: 'R', v: 2 }); }
      return reply;
    }
    return { error: 'bad request' };
  };
  return { ask, st };
}

const MODEL: Record<string, string> = {
  'standard/standard.json': JSON.stringify({ version: '6.7.0', grammar: '4.14.0' }),
  'standard/sync/uns-convention.json': JSON.stringify({ version: '2.0.0' }),
  'standard/contract.json': JSON.stringify({ nodes: [{ label: 'Machine', key: 'element_id' }], note: 'x'.repeat(5000) }),
  'standard/profiles/equipment/machine.json': JSON.stringify({ profileId: 'SMProfile-Machine', properties: [{ name: 'machine_type' }] }),
  'sites/werk1/instances/plant.instance.json': JSON.stringify({ instances: [{ id: 'werk1', partOf: null, equipmentLevel: 'Site' }, { id: 'sgm-004', partOf: 'werk1' }] }),
  'sites/werk1/recipes/r.json': JSON.stringify({ recipeId: 'R', v: 1 }),
};

test('B1 "uns-as-code:" is the broker source (any case, blanks around); other text stays a folder or a URL', () => {
  assert.deepEqual(parseModelSource('uns-as-code:'), { kind: 'broker' });
  assert.deepEqual(parseModelSource('  UNS-as-Code:  '), { kind: 'broker' });
  assert.equal(parseModelSource('uns-as-code:/etc').kind, 'folder');
  assert.equal(parseModelSource('https://github.com/o/r/tree/next').kind, 'url');
});

test('B2 no release tags; branch("current") = the served state with its commit; any other name: none', async () => {
  const { ask } = unsac(MODEL);
  const r = brokerRepo(ask);
  assert.deepEqual(await r.tags(), []);
  const head = await r.branch(BROKER_STATE);
  assert.equal(head?.name, 'current'); assert.equal(head?.version, ''); assert.match(head?.commit ?? '', /^[0-9a-f]{64}$/);
  assert.equal(await r.branch('next'), undefined);
  assert.equal(r.history, undefined, 'no git history over the broker');
});

test('B3 loadModel reads the broker model as from a git: profiles, site, instances, contract; list and read by path', async () => {
  const { ask } = unsac(MODEL, { perPage: 2 });
  const r = brokerRepo(ask);
  const m = await loadModel(r, (await r.branch(BROKER_STATE))!);
  assert.deepEqual(m.profiles.map((p) => p.profileId), ['SMProfile-Machine']);
  assert.deepEqual(m.sites.map((s) => s.name), ['werk1']);
  assert.deepEqual(m.sites[0]!.instances.map((i) => i.id).sort(), ['sgm-004', 'werk1']);
  assert.equal(m.contract?.json['note'], 'x'.repeat(5000));
  assert.deepEqual(await r.list(BROKER_STATE, 'sites/werk1'), ['sites/werk1/instances/plant.instance.json', 'sites/werk1/recipes/r.json']);
  assert.equal(await r.read(BROKER_STATE, 'standard/missing.json'), undefined);
  await assert.rejects(r.read('next', 'standard/standard.json'), /no version next/);
});

test('B4 a file in parts is joined in part order; the files are read once per state', async () => {
  const { ask, st } = unsac(MODEL, { perPage: 1, split: 700 });
  const r = brokerRepo(ask);
  assert.equal(await r.read(BROKER_STATE, 'standard/contract.json'), MODEL['standard/contract.json']);
  const filesAsked = st.asks.filter((a) => a['op'] === 'files').length;
  await r.read(BROKER_STATE, 'sites/werk1/recipes/r.json');
  assert.equal(st.asks.filter((a) => a['op'] === 'files').length, filesAsked, 'the same state is not read again');
});

test('B5 the model changes between two pages: read again from page 0, the new state wins', async () => {
  const { ask, st } = unsac(MODEL, { perPage: 1 });
  st.changeAfterPage0 = true;
  const r = brokerRepo(ask);
  assert.equal(await r.read(BROKER_STATE, 'sites/werk1/recipes/r.json'), JSON.stringify({ recipeId: 'R', v: 2 }));
});

test('B6 no UNSaC on the broker: a clear "unreachable" failure, not a crash', async () => {
  const r = brokerRepo(async () => ({ unavailable: 'no responder on unsac.query.model' }));
  await assert.rejects(r.branch(BROKER_STATE), (e: Error & { reason?: string }) => e.reason === 'unreachable' && /no UNS-as-Code model on this broker/.test(e.message));
});

// 0.3.0 P2 (UNSaC 0.9.0): versions[0].git — the served model git's HEAD, date, branch, site — reaches the tag; an older UNSaC (no git) and
// a malformed one (no 40-hex commit) leave it out, never guessed
test('P2 the git state of the served model', async () => {
  const { brokerRepo } = await import('../src/broker.ts');
  const reply = (git: unknown) => async (req: Record<string, unknown>) => (req['op'] === 'versions'
    ? { versions: [{ commit: 'c'.repeat(64), date: '2026-11-27T10:00:00.000Z', author: 'UNS-as-Code', subject: 's', ...(git === undefined ? {} : { git }) }] } : {});
  const good = await brokerRepo(reply({ commit: '85d447890ba73366e90da16a87cb31fdf0eb48e0', date: '2026-11-24T09:00:00.000Z', branch: 'main', site: 'werk1' })).branch('current');
  assert.deepEqual(good?.git, { commit: '85d447890ba73366e90da16a87cb31fdf0eb48e0', date: '2026-11-24T09:00:00.000Z', branch: 'main', site: 'werk1' });
  assert.equal((await brokerRepo(reply({ commit: '85d447890ba73366e90da16a87cb31fdf0eb48e0', date: '2026-11-24T09:00:00.000Z', branch: null, site: null })).branch('current'))?.git?.branch, null);
  assert.equal((await brokerRepo(reply(undefined)).branch('current'))?.git, undefined);
  assert.equal((await brokerRepo(reply({ commit: 'short', date: 'x', branch: 'main' })).branch('current'))?.git, undefined);
});

// 0.3.0: reading a file of the state already read asks the broker nothing more (no versions round per click)
test('P2b a read of the loaded state asks no further question', async () => {
  const { brokerRepo } = await import('../src/broker.ts');
  const u = unsac({ 'standard/profiles/a.json': '{"profileId":"A"}' });
  const repo = brokerRepo(u.ask);
  await repo.list('current', 'standard');
  const before = u.st.asks.length;
  assert.equal(await repo.read('current', 'standard/profiles/a.json'), '{"profileId":"A"}');
  assert.equal(u.st.asks.length, before);
});
