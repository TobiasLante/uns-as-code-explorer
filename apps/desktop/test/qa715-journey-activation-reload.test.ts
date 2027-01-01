// The page starts again by design once an activation worked. The Windows journey asks the page every second whether the activation window is
// still open; a question under way at that moment was rejected ("Execution context was destroyed, most likely because of a navigation") and
// the journey called a working activation failed. The real journey script runs here against a stand-in browser (fixtures/reloading-browser.cjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-journey-'));
after(() => rmSync(dir, { recursive: true, force: true }));

type Step = { step: string; ok: boolean; detail: string };
/** the journey's "activate" step, as its result.json holds it; the program it starts is node itself, which ends at once */
function activateStep(mode: 'setup' | 'zip', journeyCase: 'reload' | 'refused' | 'gone'): Step {
  const out = join(dir, `${mode}-${journeyCase}`);
  const r = spawnSync(process.execPath, ['--require', join(import.meta.dirname, 'fixtures', 'reloading-browser.cjs'), join(app, 'smoke', 'windows-journey.cjs'), mode, process.execPath, out, join(out, 'profile')],
    { env: { ...process.env, JOURNEY_CASE: journeyCase }, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.error, undefined, r.stderr);
  const { steps } = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8')) as { steps: Step[] };
  const s = steps.find((x) => x.step === 'activate');
  assert.ok(s, r.stdout + r.stderr);
  return s;
}

for (const mode of ['setup', 'zip'] as const) {
  test(`${mode}: the page starting again after the activation is not a failure`, () => {
    const s = activateStep(mode, 'reload');
    assert.equal(s.ok, true, s.detail);
  });
}
test('an activation that was refused still fails, with what the window says', () => {
  const s = activateStep('setup', 'refused');
  assert.equal(s.ok, false);
  assert.match(s.detail, /The demo has ended/);
});
test('a program that closed still fails', () => {
  const s = activateStep('setup', 'gone');
  assert.equal(s.ok, false);
  assert.match(s.detail, /has been closed/);
});
