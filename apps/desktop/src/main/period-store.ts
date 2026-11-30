// So a comparison never holds a whole period in memory: the records a comparison reads for its period (~200 k confirmations
// of a day, ~600 MB as objects or text) go to a file on disk while they are read; in memory stays one small entry per record (its key, time
// and place in the file). The newest version of a record wins, as before. Each record is read back from disk when a file is written.
import { closeSync, mkdtempSync, openSync, readSync, writeSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** one record of the period: its key and time in memory, its data read from disk only when asked (load) */
export interface PeriodRecord { sourceId: string; id: string; receivedAt: number; load: () => string }

/** the records of a period on disk: put while reading, values() while writing the exports, close() removes the file */
export interface PeriodStore {
  put(r: { sourceId: string; id: string; data: unknown; receivedAt: number }): void;
  size(): number;
  values(): Iterable<PeriodRecord>;
  close(): void;
}

/** a period store in a fresh folder under dir (the system's temp folder by default) */
export function createPeriodStore(dir?: string): PeriodStore {
  const d = mkdtempSync(join(dir ?? tmpdir(), 'ux-period-'));
  const file = join(d, 'records.ndjson');
  const fd = openSync(file, 'w+');
  let end = 0;
  const at = new Map<string, { sourceId: string; id: string; receivedAt: number; off: number; len: number }>();
  const load = (off: number, len: number) => { const b = Buffer.allocUnsafe(len); readSync(fd, b, 0, len, off); return b.toString('utf8'); };
  return {
    put(r) {
      const k = `${r.sourceId}\u0000${r.id}`, had = at.get(k);
      if (had !== undefined && had.receivedAt > r.receivedAt) return;
      const b = Buffer.from(JSON.stringify(r.data) + '\n', 'utf8');
      writeSync(fd, b, 0, b.length, end);
      at.set(k, { sourceId: r.sourceId, id: r.id, receivedAt: r.receivedAt, off: end, len: b.length - 1 });
      end += b.length;
    },
    size: () => at.size,
    *values() { for (const e of at.values()) yield { sourceId: e.sourceId, id: e.id, receivedAt: e.receivedAt, load: () => load(e.off, e.len) }; },
    // the file (a period's records, often hundreds of MB) is removed in the background so closing never holds the app
    close() { try { closeSync(fd); } catch { /* closed */ } void rm(d, { recursive: true, force: true }).catch(() => undefined); },
  };
}
