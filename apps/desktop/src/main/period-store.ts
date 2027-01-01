// So a comparison never holds a whole period in memory: the records a comparison reads for its period (~200 k confirmations
// of a day, ~600 MB as objects or text) go to a file on disk while they are read; in memory stays one small entry per record (its key, time
// and place in the file). The newest version of a record wins. When a file is written each record is read back, from disk or, while it still
// waits to be written, from memory.
import { close, mkdtempSync, openSync, read, write } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** a portion of records takes no more once it holds this many bytes */
const PORTION_BYTES = 1024 * 1024;

/** reads of records that lie this close together in the file are one read of the disk */
const READ_GAP_BYTES = 64 * 1024;
/** one read of the disk takes no more once it spans this many bytes */
const READ_MOST_BYTES = 4 * 1024 * 1024;

/** one record of the period: its key and time in memory, its data read from disk only when asked. load() gives the text at once while the
 *  record still waits in memory, otherwise a promise: the disk is read beside the app. Ask for many together (loadAll): they share reads.
 *  read() gives the text to a callback instead, so that loadAll needs no promise per record */
export interface PeriodRecord { sourceId: string; id: string; receivedAt: number; load(): string | Promise<string>; read(done: (text: string) => void, failed: (e: Error) => void): void }

/** the texts of records asked for together, in their order, with one promise for all of them: a period has hundreds of thousands of records,
 *  and several promises for each are garbage whose collection can hold the app (most where promises are tracked, as by the test runner) */
export function loadAll(records: readonly { load(): string | Promise<string>; read?: PeriodRecord['read'] }[]): Promise<string[]> {
  return new Promise((done, failed) => {
    const texts = new Array<string>(records.length);
    let missing = records.length;
    if (missing === 0) { done(texts); return; }
    const keep = (i: number, text: string) => { texts[i] = text; if (--missing === 0) done(texts); };
    records.forEach((r, i) => {
      if (r.read !== undefined) { r.read((text) => keep(i, text), failed); return; }
      const text = r.load();
      if (typeof text === 'string') keep(i, text); else text.then((t) => keep(i, t), failed);
    });
  });
}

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
  let end = 0;   // the size of the file once everything put so far is written: the place of the next record
  // Records are written beside the app, in portions: a write inside put() holds the window when the disk is busy.
  /** `off`, `len`: its place in the file. `chunks`: its records; joined to one buffer when it is written or read from memory */
  interface Portion { off: number; len: number; chunks: Buffer[] }
  const waiting: Portion[] = [];   // not on disk yet, in the order of their place in the file
  let open: Portion | undefined;   // the last one of them, while it takes more records
  let writing = false;             // a write is under way (one at a time)
  let flushPlanned = false;        // the next write starts when the app has a moment
  let closed = false;
  let failed: Error | undefined;   // the disk took no more: put() says so
  let reading = 0;                 // reads under way: the file is closed after the last one
  const removeFile = () => close(fd, () => { void rm(d, { recursive: true, force: true }).catch(() => undefined); });
  /** after close(): removes the file once nothing reads or writes it any more */
  const removeWhenIdle = () => { if (closed && !writing && reading === 0) removeFile(); };
  /** the portion as one buffer, joined once for the write and every read until more records come */
  const joined = (portion: Portion): Buffer => {
    if (portion.chunks.length !== 1) portion.chunks = [Buffer.concat(portion.chunks, portion.len)];
    return portion.chunks[0]!;
  };
  /** writes the oldest waiting portion, then the next one; after close() it removes the file instead */
  const writeNext = () => {
    if (writing) return;
    if (closed) { removeWhenIdle(); return; }
    const portion = waiting[0];
    if (portion === undefined || failed !== undefined) return;
    writing = true;
    if (open === portion) open = undefined;   // it takes no more records: the next one starts a new portion
    const buffer = joined(portion);
    // the system may write less than asked: the rest follows
    const writeFrom = (done: number): void => write(fd, buffer, done, buffer.length - done, portion.off + done, (error, written) => {
      if (error === null && done + written < buffer.length && !closed) { writeFrom(done + written); return; }
      writing = false;
      if (error !== null) failed = error; else waiting.shift();
      writeNext();
    });
    writeFrom(0);
  };
  /** adds a record's bytes to the open portion and plans its write */
  const append = (bytes: Buffer) => {
    if (open === undefined) { open = { off: end, len: 0, chunks: [] }; waiting.push(open); }
    open.chunks.push(bytes); open.len += bytes.length;
    if (open.len >= PORTION_BYTES) open = undefined;
    if (!flushPlanned) { flushPlanned = true; setImmediate(() => { flushPlanned = false; if (!closed) writeNext(); }); }
  };
  /** the waiting portion a place in the file belongs to; undefined when it is on disk. The portions lie in order: a binary search for the
   *  last one that starts at or before the place */
  const waitingAt = (off: number): Portion | undefined => {
    if (waiting[0] === undefined || off < waiting[0].off) return undefined;
    let low = 0, high = waiting.length - 1;
    while (low < high) { const middle = (low + high + 1) >> 1; if (waiting[middle]!.off <= off) low = middle; else high = middle - 1; }
    return waiting[low];
  };
  /** a record asked for that lies on disk */
  interface Ask { off: number; len: number; done: (text: string) => void; failed: (e: Error) => void }
  let asked: Ask[] = [];
  /** reads the bytes from..to of the file and gives each record in them its text */
  const readSpan = (from: number, to: number, asks: Ask[]) => {
    reading++;
    const bytes = Buffer.allocUnsafe(to - from);
    const end = (e?: Error) => {
      reading--;
      for (const a of asks) if (e !== undefined) a.failed(e); else a.done(bytes.toString('utf8', a.off - from, a.off - from + a.len));
      removeWhenIdle();
    };
    // the system may read less than asked: the rest follows
    const readFrom = (have: number): void => read(fd, bytes, have, bytes.length - have, from + have, (error, got) => {
      if (error !== null) end(error);
      else if (got === 0) end(new Error('the period file ended before its last record'));
      else if (have + got < bytes.length) readFrom(have + got);
      else end();
    });
    readFrom(0);
  };
  /** the records asked for in one go, in the order of their place in the file: neighbours share one read */
  const readAsked = () => {
    const asks = asked.sort((a, b) => a.off - b.off); asked = [];
    if (closed) { for (const a of asks) a.failed(new Error('the period file is closed')); return; }
    for (let i = 0; i < asks.length;) {
      const from = asks[i]!.off; let to = from + asks[i]!.len, j = i + 1;
      for (; j < asks.length && asks[j]!.off - to <= READ_GAP_BYTES && asks[j]!.off + asks[j]!.len - from <= READ_MOST_BYTES; j++) to = Math.max(to, asks[j]!.off + asks[j]!.len);
      readSpan(from, to, asks.slice(i, j)); i = j;
    }
  };
  /** the text of a record that still waits in memory; undefined when it is on disk */
  const inMemory = (off: number, len: number): string | undefined => {
    const portion = waitingAt(off);
    return portion === undefined ? undefined : joined(portion).toString('utf8', off - portion.off, off - portion.off + len);
  };
  const ask = (a: Ask) => { if (asked.length === 0) queueMicrotask(readAsked); asked.push(a); };
  /** The entry in memory is the record values() gives: a walk over the period makes no object and no function per record, which for a whole
   *  period would again be garbage that holds the app when it is collected */
  class Entry implements PeriodRecord {
    constructor(readonly sourceId: string, readonly id: string, readonly receivedAt: number, private readonly off: number, private readonly len: number) {}
    load(): string | Promise<string> {
      return inMemory(this.off, this.len) ?? new Promise((done, failedRead) => { ask({ off: this.off, len: this.len, done, failed: failedRead }); });
    }
    read(done: (text: string) => void, failedRead: (e: Error) => void): void {
      const text = inMemory(this.off, this.len);
      if (text !== undefined) done(text); else ask({ off: this.off, len: this.len, done, failed: failedRead });
    }
  }
  const at = new Map<string, Entry>();   // the newest version of each record
  return {
    put(r) {
      if (failed !== undefined) throw failed;   // an earlier write failed (a full disk): said now, never a period with records missing
      const k = `${r.sourceId}\u0000${r.id}`, had = at.get(k);
      if (had !== undefined && had.receivedAt > r.receivedAt) return;
      const bytes = Buffer.from(JSON.stringify(r.data) + '\n', 'utf8');
      append(bytes);
      at.set(k, new Entry(r.sourceId, r.id, r.receivedAt, end, bytes.length - 1));
      end += bytes.length;
    },
    size: () => at.size,
    values: () => at.values(),
    // the file (a period's records, often hundreds of MB) is removed in the background so closing never holds the app;
    // a portion being written ends first
    close() { if (closed) return; closed = true; waiting.length = 0; removeWhenIdle(); },
  };
}
