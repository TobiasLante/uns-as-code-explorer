// QA nightly 26.11.2026 (feat/mcp 2e27e9b, review: 4 bugs) — the three in the Explorer; the fourth (the Windows evidence) is the QA's own.
//   N1 a lane that ends without Claude Code's result line never shows an empty reason: the process ended from outside (a signal) or without a
//      result is said as such, and the answer is called cut (the Export lane stopped mid-sentence after 71 s, "STOPPED WITH AN ERROR", error "")
//   N2 the historian export of a machine that stands NOW (breakdown, anchor Machine) runs to now — the ERP's last confirmation was 21:01, the
//      export ended there while the right side read the signals to 01:53 (fairness: one side got less data)
//   N3 the other cases keep their span: the exported records' span (at most 48 h), a point in time ±2 h, never past now
//   N4 a new window query asks UNSaC for its longest scan budget (the fixed 20 s halved a 3-day 8D window); a next page (cursor) asks none
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneEndReason } from '../src/main/compare-run.ts';
import { historianSpan } from '../src/main/export-lane.ts';
import { createUnsContext, WINDOW_BUDGET_MS } from '../../../packages/mcp/src/index.ts';

const H = 3600e3;

test('N1 a lane ended without its result: never an empty reason', () => {
  assert.match(laneEndReason(null, 'SIGKILL', ''), /ended from outside \(SIGKILL\).*cut/);
  assert.match(laneEndReason(1, null, ''), /ended \(exit 1\) without its result.*cut/);
  assert.match(laneEndReason(0, null, '  \n \n'), /exit 0/);
  assert.equal(laneEndReason(1, null, 'first\nthe real reason\n\n'), 'the real reason');
  assert.match(laneEndReason(1, null, 'Please run /login'), /not signed in/);
});

test('N2 a machine that stands now: the historian export runs to now (at most 48 h back)', () => {
  const now = Date.parse('2026-11-26T01:55:00Z');
  const win = { from: Date.parse('2026-11-25T08:00:00Z'), to: Date.parse('2026-11-25T21:01:08Z') };
  assert.deepEqual(historianSpan(win, 'Machine', now), { from: win.from, to: now });
  assert.deepEqual(historianSpan({ from: now - 100 * H, to: now - 90 * H }, 'Machine', now), { from: now - 48 * H, to: now });
});

test('N3 other anchors keep the records\' span; a point ±2 h; never past now', () => {
  const now = Date.parse('2026-11-26T02:00:00Z');
  const win = { from: Date.parse('2026-11-24T00:00:00Z'), to: Date.parse('2026-11-25T12:00:00Z') };
  assert.deepEqual(historianSpan(win, 'ProductionOrder', now), win);
  assert.deepEqual(historianSpan({ from: win.to - 100 * H, to: win.to }, 'ProductionOrder', now), { from: win.to - 48 * H, to: win.to });
  const at = Date.parse('2026-11-26T01:30:00Z');
  assert.deepEqual(historianSpan({ from: at, to: at }, 'InspectionLot', now), { from: at - 2 * H, to: now });
});

test('N4 a new window query asks for the longest scan budget; a next page does not', async () => {
  const asked: Record<string, unknown>[] = [];
  const ctx = createUnsContext({} as never, { branch: 'x', commit: 'x', standard: '' } as never, { window: async (r: Record<string, unknown>) => { asked.push(r); return { class: 'BdeConfirmation', from: 'a', to: 'b', groups: [], complete: true, next: null }; } } as never);
  await ctx.windowQuery!({ class: 'BdeConfirmation', from: '2026-11-24T00:00:00Z', to: '2026-11-27T00:00:00Z', sum: ['good_qty'] });
  await ctx.windowQuery!({ cursor: 'c-1' });
  assert.equal(WINDOW_BUDGET_MS, 120000);
  assert.equal(asked[0]!['budgetMs'], 120000);
  assert.equal(asked[1]!['budgetMs'], undefined);
});
