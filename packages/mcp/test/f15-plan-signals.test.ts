// MCP oracle 0.2.21 F15 "the plan against the routing; the machine's signals by its model id" (opt-b3, 19.11.2026) — written BEFORE the code;
// never edit it to make it pass. Owner 19.11.2026 (pasted list, "vor dem nächsten Lauf"): „Skill: Maschinensignale über die Modell-ID mit
// abfragen (Zustand, Programm, Werkzeug).“ · „Skill: prüfen, ob die geplante Maschinenklasse zum Arbeitsplan passt. Das Modell hat die
// Arbeitspläne, also müsste es den Widerspruch eigentlich zuerst finden.“ opt-81 19.11.: the routing's class is SegmentRequirement
// REQUIRES_EQUIPMENT EquipmentClass (work_center → equipment_class_ref); the planned machine is REQUIRES_EQUIPMENT Machine; the model declares
// today no machine → pool membership (finding to opt-81).
//   P1 planCheck(order): per plan record of the order its planned machine and planned class (the record's REQUIRES_* edge fields to Machine
//      and to EquipmentClass — from the source's edges, no field names), the classes the model ties the machine to (instance, settings, …),
//      verdict "fits" when the planned class is one of them, else "unknown" with the reason naming both — never "mismatch" without a declared
//      membership
//   P2 a plan record whose class is the machine's own class → "fits", with a claim naming the files
//   S1 machineSignals(machine): every signal of the machine on the broker (its topics resolved to the instance): attribute, value, time, topic;
//      `match` narrows by attribute name; claims with the source that maps the signal
//   S2 machineSignals(machine, { at }): the value held at that time (the broker's history of the topic), else an unknown that names the time
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
const REF: ModelRef = { branch: BR, commit: '9bc9622', standard: '7.4.0' };
const O = 'CO-2026-11-07-022600-3200';
let dir = '';
let model: Model;
let lines: { subject: string; time: string; data: string }[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f15-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
});
after(() => rmSync(dir, { recursive: true, force: true }));
/** the recording; every segment requirement of the order given the planned class `cls` (the routing's work center, as 6.4.0 maps it) */
function ctxWith(cls: string, history = false) {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) {
    let data = r.data;
    if (r.subject.includes('.SegmentRequirement.')) { const j = JSON.parse(data); j.data.equipment_class_ref = cls; data = JSON.stringify(j); }
    s.ingest({ topic: r.subject, payload: new TextEncoder().encode(data), receivedAt: Date.parse(r.time) });
  }
  // oracle fix before green (opt-b3): the session keeps 5 minutes per topic — a value at an earlier time comes from the broker's history of
  // the subject (the history port), here the recording's messages of that subject
  const port = async (subject: string) => lines.filter((l) => l.subject === subject).map((l, i) => ({ seq: i + 1, receivedAt: Date.parse(l.time), msgId: String(i), payload: new TextEncoder().encode(l.data), repeats: 0 }));
  return createUnsContext(s, REF, history ? { history: port } : {});
}
type PC = { order: string; steps: { sourceId: string; id: string; machine?: string; plannedClass?: string; machineClasses: string[]; verdict: 'fits' | 'unknown' | 'mismatch' }[] };

// PIN MOVED P1 (opt-b3, 21.11.2026, own comparison runs + opt-81: „pool membership is live in 0.7.8 … check on the Explorer side“): this very
// fixture (core 6.4.0) already declares the membership — sgm-16 is equipment class SGM-2500, whose parent in model-equipment-classes is
// POOL-SGM; plan_check never walked the parent, so P1 pinned a wrong "unknown". The intent stays: a pool the model does NOT declare for the
// machine (POOL-CNC for an injection moulding machine) is unknown, never mismatch; the declared pool fits (P1b).
test('P1 the pool of the routing against a machine whose pool the model does not declare: unknown, never mismatch', () => {
  const a = ctxWith('POOL-CNC').planCheck!(O);
  const r = a.result as PC;
  const st = r.steps.find((x) => x.machine !== undefined && x.plannedClass === 'POOL-CNC');
  assert.ok(st, JSON.stringify(r).slice(0, 400));
  assert.equal(st!.verdict, 'unknown');
  assert.ok(!r.steps.some((x) => x.verdict === 'mismatch'));
  assert.ok(a.unknown.some((u) => u.reason.includes('POOL-CNC') && u.reason.includes(st!.machineClasses[0] ?? '§')), JSON.stringify(a.unknown).slice(0, 500));
});

test('P1b the declared pool through the class tree (SGM-2500 → POOL-SGM): fits, with the claim', () => {
  const a = ctxWith('POOL-SGM').planCheck!(O);
  const st = (a.result as PC).steps.find((x) => x.machine !== undefined && x.plannedClass === 'POOL-SGM')!;
  assert.equal(st.verdict, 'fits');
  assert.ok(st.machineClasses.includes('POOL-SGM') && st.machineClasses.some((c) => /^SGM-/.test(c)), JSON.stringify(st));
});

test('P2 the machine\'s own class: fits', () => {
  const a0 = ctxWith('POOL-SGM').planCheck!(O).result as PC;
  // oracle fix before green (opt-b3): a step that plans a class (a job order plans none) — the first one with a machine and its classes
  const st0 = a0.steps.find((x) => x.machine !== undefined && x.plannedClass !== undefined && x.machineClasses.length > 0)!;
  const a = ctxWith(st0.machineClasses[0]!).planCheck!(O);
  const st = (a.result as PC).steps.find((x) => x.sourceId === st0.sourceId && x.id === st0.id)!;
  assert.equal(st.verdict, 'fits');
  assert.ok(a.claims.some((c) => /fits|is a/i.test(c.statement) && c.file !== ''), JSON.stringify(a.claims).slice(0, 400));
});

test('S1 S2 the machine\'s signals by its model id, also at a time', async () => {
  const ctx = ctxWith('POOL-SGM', true);
  const a = await ctx.machineSignals!('sgm-06');
  const r = a.result as { elementId: string; signals: { attribute: string; value: unknown; at: string; topic: string }[] };
  assert.match(r.elementId, /sgm-006$/);
  const phase = r.signals.find((x) => x.attribute === 'Act_Status_Phase');
  assert.ok(phase && typeof phase.value === 'string' && /^\d{4}-/.test(phase.at), JSON.stringify(r.signals.slice(0, 3)));
  assert.ok(a.claims.some((c) => c.file !== '' && /Act_Status_Phase|signal/i.test(c.statement)));
  const m = (await ctx.machineSignals!('sgm-06', { match: 'Status' })).result as typeof r;
  assert.ok(m.signals.length > 0 && m.signals.every((x) => /Status/.test(x.attribute)));
  const first = lines.find((l) => l.subject.endsWith('sgm-006.InjectionMoldingMachine.event.Act_Status_Phase'))!;
  const at = Date.parse(first.time) + 1;
  const b = await ctx.machineSignals!('sgm-06', { at, match: 'Act_Status_Phase' });
  const v = (b.result as typeof r).signals[0];
  assert.equal(v?.value, (JSON.parse(first.data) as { value: unknown }).value, 'the value held then');
  const c = await ctx.machineSignals!('sgm-06', { at: Date.parse('2020-01-01T00:00:00Z'), match: 'Act_Status_Phase' });
  assert.ok(c.unknown.some((u) => /2020-01-01/.test(u.reason + u.question)), JSON.stringify(c.unknown));
});

// own comparison runs 21.11.2026 (opt-81: „the HB machines ARE in the model … a name/alias resolution matter“): a name that stands only in a
// display name is not resolved (no alias), but the candidate is named
test('N1 a name only in a display name: unresolved, the candidate named', () => {
  const a = ctxWith('POOL-SGM').resolveName('HB760');
  assert.equal(a.result, undefined);
  assert.ok(a.unknown.some((u) => /display name of cnc-12/.test(u.reason) && /candidate to confirm/.test(u.reason)), JSON.stringify(a.unknown));
});

// werk1 0.7.11 (owner 22.11.2026: „die ssot für die taktzeit sollten unsere schemas sein“; grammar 4.22.0 match.operation): one recipe per
// article × operation × class — without the operation active_limits names the operations; with it, it takes that operation's recipe
test('R1 one recipe per operation: the operation decides, and without it the operations are named', () => {
  const site = model.sites.find((s) => s.name === 'werk1')!;
  const rec = site.files.find((f) => typeof f.json['recipeId'] === 'string' && typeof (f.json['match'] as Record<string, unknown> | undefined)?.['article'] === 'string')!;
  const m = rec.json['match'] as Record<string, unknown>;
  const article = String(m['article']);
  const saved = { match: { ...m } };
  const twin = { ...rec, path: rec.path.replace(/\.json$/, '-op20.json'), json: { ...rec.json, recipeId: `${String(rec.json['recipeId'])}-op20`, match: { ...m, operation: '20' } } };
  m['operation'] = '10';
  site.files.push(twin as never);
  try {
    const ctx = ctxWith('POOL-SGM');
    const machine = site.instances.find((i) => i['class'] === 'SMProfile-InjectionMoldingMachine' && (m['equipmentClass'] === undefined || [i['equipmentClass'], i['equipment_class_ref']].includes(m['equipmentClass'])))?.id ?? 'sgm-004';
    const none = ctx.activeLimits(machine, { article });
    assert.ok(none.unknown.some((u) => /one recipe per operation \(10, 20\)/.test(u.reason)), JSON.stringify(none.unknown).slice(0, 400));
    const op20 = ctx.activeLimits(machine, { article, operation: '20' });
    assert.equal(op20.result?.recipe?.recipeId, `${String(rec.json['recipeId'])}-op20`, JSON.stringify(op20.unknown).slice(0, 400));
  } finally {
    site.files.splice(site.files.indexOf(twin as never), 1);
    rec.json['match'] = saved.match;
  }
});
