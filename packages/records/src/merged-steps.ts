// Putting a very long list in order without holding the app: one sort of a quarter of a million entries freezes the window for up to a
// second. The record index orders its records this way, the session its topics.

// a stepped pass looks at the clock after this many entries, and lets the event loop through once this much time has passed
const STEP_ENTRIES = 2000;
const SLICE_MS = 15;

/** `added` sorted and merged with `base` (sorted already; its entries in `removed` are left out), as a pass that yields between pieces of
 *  work. `added` comes in no order, so its sort is what takes long: pieces of it are sorted, then merged two by two until one list is left */
export function* mergedSteps<T>(cmp: (a: T, b: T) => number, base: readonly T[], removed: ReadonlySet<T>, added: readonly T[]): Generator<void, T[]> {
  let runs: T[] = [];   // sorted pieces of `size` entries, one after the other
  for (let start = 0; start < added.length; start += STEP_ENTRIES) {
    const piece = added.slice(start, start + STEP_ENTRIES).sort(cmp);
    for (const entry of piece) runs.push(entry);
    yield;
  }
  for (let size = STEP_ENTRIES; size < runs.length; size *= 2) {
    const merged: T[] = [];
    for (let start = 0; start < runs.length; start += 2 * size) {
      const middle = Math.min(start + size, runs.length), end = Math.min(start + 2 * size, runs.length);
      let left = start, right = middle;
      while (left < middle || right < end) {
        const takeLeft = right >= end || (left < middle && cmp(runs[left]!, runs[right]!) <= 0);
        merged.push(takeLeft ? runs[left++]! : runs[right++]!);
        if (merged.length % STEP_ENTRIES === 0) yield;
      }
    }
    runs = merged;
  }
  if (base.length === 0) return runs;
  const out: T[] = [];
  let taken = 0, seen = 0;   // entries of `runs` already in `out`, entries of `base` looked at
  for (const entry of base) {
    if (++seen % STEP_ENTRIES === 0) yield;
    if (removed.has(entry)) continue;
    while (taken < runs.length && cmp(runs[taken]!, entry) < 0) {
      out.push(runs[taken++]!);
      if (taken % STEP_ENTRIES === 0) yield;
    }
    out.push(entry);
  }
  while (taken < runs.length) {
    out.push(runs[taken++]!);
    if (taken % STEP_ENTRIES === 0) yield;
  }
  return out;
}

/** runs the pass to its end with the event loop let through between slices of work, and gives its result. undefined when `overtaken` says so
 *  after a pause: a reader could not wait and made the order itself, so it is up to date and the list this pass reads may have changed */
export async function inSlices<T>(steps: Generator<void, T>, overtaken: () => boolean): Promise<T | undefined> {
  let at = performance.now();
  for (let s = steps.next(); ; s = steps.next()) {
    if (s.done === true) return s.value;
    if (performance.now() - at < SLICE_MS) continue;
    await new Promise<void>((ok) => setImmediate(ok));
    if (overtaken()) return undefined;
    at = performance.now();
  }
}
