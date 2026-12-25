// QA #514: a Compare run that stops before the lanes are made (nothing loaded yet, or an error) must leave nothing in the temp folder —
// neither the period store (ux-period-*) nor the large system exports (ux-export-*).
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-qa514-'));
const tmp = join(dir, 'tmp');
mkdirSync(tmp);
const oldTmp = process.env['TMPDIR'];
process.env['TMPDIR'] = tmp; // os.tmpdir() reads it on every call
after(() => { if (oldTmp === undefined) delete process.env['TMPDIR']; else process.env['TMPDIR'] = oldTmp; rmSync(dir, { recursive: true, force: true }); });
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a run that finds nothing loaded leaves no ux-* folder in the temp folder', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => '/bin/true', spawn: (() => { throw new Error('must not start'); }) as never, workDir: join(dir, 'work') } }) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const r = await h['compareStart']!('Which machine made lot L-1?') as { ok: boolean; message?: string };
  assert.equal(r.ok, false);
  assert.match(r.message ?? '', /nothing loaded/);
  await wait(300); // the removal runs in the background
  assert.deepEqual(readdirSync(tmp).filter((f) => f.startsWith('ux-')), []);
});
