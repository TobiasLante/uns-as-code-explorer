// What the main thread waited for while it stood still. A STALL line with little run and wait time says that the thread slept in the kernel, not why: on
// a page read back from a busy disk, on the garbage collector's threads, or on something the app did. A worker looks at the main thread's
// state every 5 ms while its heartbeat is late, and gives one line per stall. Linux only: elsewhere it does nothing
import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';

const WATCH = `
const { workerData: { shared, thread }, parentPort } = require('node:worker_threads');
const { readFileSync } = require('node:fs');
const beat = new BigInt64Array(shared);
const read = (file) => { try { return readFileSync('/proc/self/task/' + thread + '/' + file, 'utf8').trim(); } catch { return ''; } };
const stat = () => read('stat').split(') ').at(-1).split(' ');   // [0] the state, [9] the page faults that had to read the disk
let seen = {}, looks = 0, late = 0, faults = Number(stat()[9]);
setInterval(() => {
  const now = Number(process.hrtime.bigint() - Atomics.load(beat, 0)) / 1e6 - 10;
  if (now > 60) {
    const state = stat()[0], where = state === 'R' ? 'running' : ({ D: 'disk or memory', S: 'asleep' }[state] ?? state) + ' in ' + (read('wchan') || '?');
    seen[where] = (seen[where] ?? 0) + 1; looks++; late = now; return;
  }
  const f = Number(stat()[9]);
  if (late > 300) parentPort.postMessage({ late, faults: f - faults, seen: Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w, n]) => w + ' ' + Math.round(100 * n / looks) + ' %').join(', ') });
  seen = {}; looks = 0; late = 0; faults = f;
}, 5);`;

/** starts the watch; `say` gets one line per stall above 300 ms, after it ended */
export function watchStalls(say: (line: string) => void): void {
  if (!existsSync(`/proc/self/task/${process.pid}/wchan`)) return;
  const shared = new SharedArrayBuffer(8), beat = new BigInt64Array(shared);
  const tick = () => { Atomics.store(beat, 0, process.hrtime.bigint()); };
  tick(); setInterval(tick, 10).unref();
  const worker = new Worker(WATCH, { eval: true, workerData: { shared, thread: process.pid } });
  worker.on('message', (m: { late: number; faults: number; seen: string }) => say(`STALL-WHY about ${Math.round(m.late)} ms: ${m.seen} · pages read from disk ${m.faults}`));
  worker.on('error', (e) => say(`STALL-WHY no watch: ${e.message}`));
  worker.unref();
}
