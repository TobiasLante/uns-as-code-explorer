/** A long pass written as a generator that yields between pieces of work. drain runs it in one go (a test, a script); drainAsync lets the
 *  event loop through whenever SLICE_MS went by since the last breath, so the app's main process keeps answering its window while the
 *  same pass runs (K1 night 2: a follow of an order over ~250 k records held the main process for over a second in one go). */
const SLICE_MS = 15;

export function drain<T>(g: Generator<void, T>): T {
  for (let r = g.next(); ; r = g.next()) if (r.done === true) return r.value;
}

export async function drainAsync<T>(g: Generator<void, T>): Promise<T> {
  let since = performance.now();
  for (let r = g.next(); ; r = g.next()) {
    if (r.done === true) return r.value;
    if (performance.now() - since >= SLICE_MS) {
      await new Promise<void>((ok) => setImmediate(ok));
      since = performance.now();
    }
  }
}
