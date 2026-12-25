// QA issue 607 (24.12.2026): a source written to disk that fails in the middle (a full disk, an unreadable record) kept its file open for the
// life of the app and left the half-written copy of the plant's records in the temp folder; so did the finished files of the sources before it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXPORT_ON_DISK_ROWS, systemExports } from '../src/main/compare.ts';

const model = { convention: { json: { worlds: { it: { categories: ['erp'] } } } }, profiles: [{ profileId: 'p', json: { category: 'erp' } }],
  sites: [{ name: 'werk1', sources: ['erp-a', 'erp-b'].map((s) => ({ sourceId: s, json: { profileRef: 'p' } })) }] };

test('an export that fails midway leaves no open file and no copy on disk', async (t) => {
  const old = process.env['TMPDIR'], dir = mkdtempSync(join(tmpdir(), 'ux-607-'));
  process.env['TMPDIR'] = dir;
  t.after(() => { if (old === undefined) delete process.env['TMPDIR']; else process.env['TMPDIR'] = old; rmSync(dir, { recursive: true, force: true }); });
  if (tmpdir() !== dir) { t.skip('the temp folder cannot be set here'); return; }
  function* records() {
    for (const s of ['erp-a', 'erp-b']) for (let i = 0; i < EXPORT_ON_DISK_ROWS; i++) {
      let reads = 0;   // read once for the columns, once more for its row: the row of the last record of erp-b fails
      yield { sourceId: s, id: String(i).padStart(6, '0'), receivedAt: i, load: () => { if (s === 'erp-b' && i === EXPORT_ON_DISK_ROWS - 1 && ++reads > 1) throw new Error('ENOSPC'); return JSON.stringify({ n: i }); } };
    }
  }
  const session = { records: () => ({ all: () => [] }), topics: () => [] } as never;
  await assert.rejects(systemExports(session, model as never, 'werk1', undefined, records()), /ENOSPC/);
  if (process.platform === 'linux') {
    const open = readdirSync('/proc/self/fd').flatMap((f) => { try { return [readlinkSync(`/proc/self/fd/${f}`)]; } catch { return []; } }).filter((p) => p.startsWith(dir));
    assert.deepEqual(open, [], 'no file of the export is still open');
  }
  assert.deepEqual(readdirSync(dir), [], 'no copy is left in the temp folder');
});
