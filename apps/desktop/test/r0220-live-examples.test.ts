// Desktop oracle 0.2.20-rc4 "examples only from machines that send" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~13:00Z (via opt-81, lead): "dann soll aber bitte der unsac explorer keine beispiele mit dieser maschine bringen!!!" —
// cnc-mtc-01 sends nothing (and no machine without a running edge may be an example). No hardcoding: no exclusion list; a machine is an
// example only when its machine subjects arrive in this session (the live observation). opt-81 added the twin and the "none sends" case.
//   E1 full recording: the breakdown question names an ERP alias whose machine sends in this session; an alias the mapping gives to more
//      than one machine is never the example (it would name the wrong machine)
//   E2 the twin: the same records, but the machine picked in E1 sends nothing → the next alias is picked (a different machine that sends);
//      the records are unchanged, so E1's machine was named at least as often — the most-named one is skipped because it is silent
//   E3 no machine sends (no machine subject in the session) → no breakdown question; the order, lot and morning questions stay
//   E4 the 8D order: when records of an order name a sending machine, the order picked is one of those
//   E5 the skill names no fixed machine (SKILL.md and references/*.md): examples are placeholders
import { test, after, hasModelFixture } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-live-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Rec = { stream?: string; subject: string; time: string; data: string };
type Q = { id: string; de: string; en: string; check: string[] };

const recording: Rec[] = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Rec);
// a machine subject: {elementId}.{entity}.telemetry|event.{attr} — its machine is the last segment of the element path
const machineOf = (subject: string): string | undefined => /^(.+?)\.[A-Z][A-Za-z_]*\.(?:telemetry|event)\./.exec(subject)?.[1]?.split('.').at(-1);

function bundleModel(): string {
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  return d;
}
const model = hasModelFixture ? bundleModel() : '';
const identity = (hasModelFixture ? JSON.parse(readFileSync(join(model, 'sites', 'werk1', 'mappings', 'machine-identity.json'), 'utf8')) : { machines: [] }) as { machines: { busMachineId: string; erpMachineRefAliases?: string[] | null }[] };
const machinesOfAlias = (a: string) => identity.machines.filter((m) => (m.erpMachineRefAliases ?? []).includes(a)).map((m) => m.busMachineId);

async function questions(recs: Rec[]): Promise<Q[]> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  assert.equal((await h['useModel']!(model, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  await h['ingestForTest']!(recs.map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  return await h['compareQuestions']!() as Q[];
}
const sendingIn = (recs: Rec[]) => new Set(recs.map((r) => machineOf(r.subject)).filter((x): x is string => x !== undefined));
// SPEC CHANGE (owner 19.11.2026 live run: "cnc-01 has stopped" while it ran → 0.2.21 Y5): without a run status that says "not running" the
// question is a neutral check ("Check machine <alias>: …"); the machine it names follows the same rules — either form is read here
const aliasIn = (q: Q | undefined) => (q === undefined ? undefined : /(?:^Check machine (\S+):|Machine (\S+) has stopped)/.exec(q.en)?.slice(1).find((x) => x !== undefined));

let first: string | undefined;

test('E1 the breakdown example is a machine that sends, never an ambiguous alias', async () => {
  const sending = sendingIn(recording);
  assert.ok(sending.size > 0, 'the recording holds machine subjects');
  const q = await questions(recording);
  const alias = aliasIn(q.find((x) => x.id === 'breakdown'));
  assert.ok(alias !== undefined, JSON.stringify(q.map((x) => x.en)));
  const ms = machinesOfAlias(alias!);
  assert.equal(ms.length, 1, `${alias} names exactly one machine in the mapping (${ms.join(', ')})`);
  assert.ok(sending.has(ms[0]!), `${alias} → ${ms[0]} sends in this session (sending: ${[...sending].join(', ')})`);
  first = ms[0];
});

test('E2 the twin: the picked machine silent → the next alias, a machine that sends', async () => {
  assert.ok(first !== undefined, 'E1 ran');
  const twin = recording.filter((r) => machineOf(r.subject) !== first);
  const sending = sendingIn(twin);
  assert.ok(!sending.has(first!) && sending.size > 0);
  const alias = aliasIn((await questions(twin)).find((x) => x.id === 'breakdown'));
  assert.ok(alias !== undefined, 'another machine still sends → a breakdown question');
  const ms = machinesOfAlias(alias!);
  assert.equal(ms.length, 1);
  assert.notEqual(ms[0], first, 'not the silent machine');
  assert.ok(sending.has(ms[0]!), `${alias} → ${ms[0]} sends`);
});

test('E3 no machine sends → no breakdown question, the rest stays', async () => {
  const none = recording.filter((r) => machineOf(r.subject) === undefined);
  assert.equal(sendingIn(none).size, 0);
  const q = await questions(none);
  assert.ok(!q.some((x) => x.id === 'breakdown'), JSON.stringify(q.map((x) => x.id)));
  // SPEC CHANGE (opt-b3, 20.11.2026; owner: „stelle bitte nur fragen zu maschinen die eine edge haben. in den 6 fragen das bitte
  // berücksichtigen.“): with no machine sending, no question about an order, a lot or an inspection lot either — the plant-wide ones stay
  for (const id of ['morning', 'names']) assert.ok(q.some((x) => x.id === id), id);
  for (const id of ['8d', 'lot', 'ncr']) assert.ok(!q.some((x) => x.id === id), `no ${id} without a sending machine`);
});

test('E4 the 8D order is one whose records name a sending machine (when there is one)', async () => {
  const sending = sendingIn(recording);
  const names = new Set(identity.machines.filter((m) => sending.has(m.busMachineId)).flatMap((m) => [m.busMachineId, ...(m.erpMachineRefAliases ?? []).filter((a) => machinesOfAlias(a).length === 1)]));
  const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : typeof v === 'object' && v !== null ? Object.values(v).flatMap(strings) : []);
  const it = recording.filter((r) => machineOf(r.subject) === undefined).map((r) => { try { return strings(JSON.parse(r.data)); } catch { return []; } });
  const orderOk = (o: string) => it.some((vs) => vs.some((v) => v === o || v.startsWith(o + '.')) && vs.some((v) => names.has(v)));
  const order = /order (\S+):/.exec((await questions(recording)).find((x) => x.id === '8d')?.en ?? '')?.[1];
  assert.ok(order !== undefined);
  const anyOk = it.some((vs) => vs.some((v) => /^CO-\d{4}-\d{2}-\d{2}-/.test(v) && orderOk(v.replace(/\.\d+$/, ''))));
  if (anyOk) assert.ok(orderOk(order!), `${order} has a record naming a sending machine`);
});

test('E5 the skill names no fixed machine', () => {
  const skill = join(root, 'skills', 'unsac-context');
  const files = ['SKILL.md', ...readdirSync(join(skill, 'references')).filter((f) => f.endsWith('.md')).map((f) => join('references', f))];
  for (const f of files) {
    const hits = readFileSync(join(skill, f), 'utf8').match(/\b(?:sgm|cnc|cnc-mtc|ftlinx|rockwell)-\d{1,3}\b/gi) ?? [];
    assert.deepEqual(hits, [], f);
  }
});
