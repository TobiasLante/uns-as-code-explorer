// owner 21.11.2026 („wo ist die bewertung der beiden antworten? die sollte unten kommen“): one evaluation of both answers below them —
// a fixed rule, the better value per row marked, nothing while a side still runs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdictHtml } from '../src/renderer/stage.ts';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const lane = (lane: 'plain' | 'plant', status: string, ms: number, tools: number, problems = 0) => ({ lane, status, ms, text: 'x', tools: Array.from({ length: tools }, () => ({ name: 't', detail: '', plant: false })), problems: Array.from({ length: problems }, () => ({ tool: 't', why: 'timed out' })) });
const st = (a: string, b: string) => ({ question: 'q', check: [], live: true, at: 0, lanes: { plain: lane('plain', a, 286_000, 41), plant: lane('plant', b, 120_000, 20, 1) },
  claims: { plain: { proven: ['A'], unrelated: ['B'], unknown: [], missed: {} }, plant: { proven: ['A', 'C', 'D'], unrelated: [], unknown: [], missed: {} } } });

test('V1 nothing while a side still runs', () => {
  assert.equal(verdictHtml(st('done', 'thinking') as never, esc), '');
});

test('V2 both ended: the core facts of the case, ✓/✗ per answer, the score, made-up IDs — no seconds, no call counts', () => {
  const s = { ...st('done', 'done'), inputs: { plain: [], plant: [], recipe: [], record: { spec: '8d-order', anchor: 'PO-1', counts: {} } },
    facts: { plain: { hits: 1, facts: [{ label: 'the case itself', expect: 'PO-1', hit: true }, { label: 'number of material lots', expect: '7', hit: false }] },
      plant: { hits: 2, facts: [{ label: 'the case itself', expect: 'PO-1', hit: true }, { label: 'number of material lots', expect: '7', hit: true }] } } };
  const h = verdictHtml(s as never, esc);
  assert.match(h, /Core facts stated<\/td><td class="">1 of 2<\/td><td class="win">2 of 2<\/td>/);
  assert.match(h, /number of material lots <span class="exp">7<\/span><\/td><td class="miss">✗<\/td><td class="hit">✓<\/td>/);
  assert.ok(!/Time|Tool calls/.test(h));
  assert.match(h, /No AI grades here/);
});
