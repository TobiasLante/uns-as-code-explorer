import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The update question must repeat on the shared constant, not on a second copy of the 6-hour value.
test('renderer asks for updates every UPDATE_EVERY_MS', () => {
  const src = readFileSync(new URL('../src/renderer/renderer.ts', import.meta.url), 'utf8');
  assert.match(src, /setInterval\(askUpdate, UPDATE_EVERY_MS\)/);
  assert.match(src, /import \{ UPDATE_EVERY_MS \} from '\.\.\/main\/update\.ts'/);
  assert.doesNotMatch(src, /6 \* 3600 \* 1000/);
});
