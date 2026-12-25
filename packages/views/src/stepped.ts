/** A long pass written as a generator that yields between pieces of work. drain runs it in one go (a test, a script); drainAsync lets the
 *  event loop through whenever SLICE_MS went by since the last breath, so the app's main process keeps answering its window while the
 *  same pass runs (measured: following an order over ~250 k records in one go blocked the main process for over a second). */
const SLICE_MS = 15;

/** Runs the generator to its end without ever pausing and returns its result. Synchronous callers (tests, scripts) have no event loop
 *  to protect, so they take the whole pass in one go. */
export function drain<T>(g: Generator<void, T>): T {
  for (let r = g.next(); ; r = g.next()) if (r.done === true) return r.value;
}

/** Runs the generator to its end like drain, but hands control back to the event loop once SLICE_MS have passed since the last
 *  breath, so a long pass in the main process does not freeze the window. Resolves with the generator's result. */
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
