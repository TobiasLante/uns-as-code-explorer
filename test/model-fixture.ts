// The internal model fixture (fixtures/model/*.bundle, a private git bundle of the model repo) is not published.
// A test that needs it imports test/before/after from here instead of node:test: with the bundle they ARE node:test's;
// without it every test of the file is reported skipped with the reason below, and its before/after hooks never run.
// A file where only some tests need it keeps node:test and passes { skip: modelFixtureSkip } to those tests.
import * as nodeTest from 'node:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const modelBundle = join(import.meta.dirname, '..', 'fixtures', 'model', 'osf-schemas.bundle');
export const hasModelFixture = existsSync(modelBundle);
export const MODEL_FIXTURE_REASON = 'needs the internal model fixture fixtures/model/osf-schemas.bundle (not published)';
/** false with the bundle, else the skip reason — for node:test's { skip } option */
export const modelFixtureSkip: false | string = hasModelFixture ? false : MODEL_FIXTURE_REASON;

const skipped = (name: string, a?: unknown, b?: unknown) => {
  const opts = typeof a === 'object' && a !== null ? a : {};
  const fn = typeof a === 'function' ? a : b;
  return nodeTest.test(name, { ...opts, skip: MODEL_FIXTURE_REASON }, fn as () => void);
};
export const test = (hasModelFixture ? nodeTest.test : Object.assign(skipped, { skip: skipped, todo: skipped, only: skipped })) as typeof nodeTest.test;
export const before = (hasModelFixture ? nodeTest.before : () => {}) as typeof nodeTest.before;
export const after = (hasModelFixture ? nodeTest.after : () => {}) as typeof nodeTest.after;
