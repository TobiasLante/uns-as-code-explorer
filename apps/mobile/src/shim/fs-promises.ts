// node:fs/promises for the tablet build (0.3.0): the desktop's Compare writes its large exports with it — the tablet has no Compare
// (compare-run.ts is swapped out too), so these are never called there; called anyway, they say so instead of writing nowhere
const none = (what: string) => async (): Promise<never> => { throw new Error(`${what}: not on the tablet (no Compare)`); };
export const copyFile = none('copyFile');
export const writeFile = none('writeFile');
export const mkdir = none('mkdir');
export const rm = none('rm');
export const readFile = none('readFile');
export const mkdtemp = none('mkdtemp');
export const open = none('open');
