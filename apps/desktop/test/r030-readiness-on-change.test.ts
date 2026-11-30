// QA review v0.3.0-rc5 (Windows, returning run, 09-questions.png): the MCP / Claude tab said "✗ no model loaded · ✗ no broker connected"
// while the app was connected with the model loaded — the readiness checks were read at the start and every 15 s, never on a change.
//   R1 the stage reads the checks again when the connection or the model changes (connection(key) → checkReady on a new key)
//   R2 each status refresh hands the stage that key: connected, model commit and site
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = (f: string) => readFileSync(join(import.meta.dirname, '..', 'src', 'renderer', f), 'utf8');

test('R1 the stage reads the readiness checks again on a new connection or model key', () => {
  assert.match(src('stage.ts'), /connection\(key: string\) \{ if \(key !== readyKey\) \{ readyKey = key; void checkReady\(\); \} \}/);
});
test('R2 every status refresh hands the stage the connection and model key', () => {
  const r = src('renderer.ts');
  const body = r.slice(r.indexOf('async function refresh(): Promise<void> {'), r.indexOf('async function refresh(): Promise<void> {') + 400);
  assert.match(body, /stage\.connection\(`\$\{st\.connected \? 'on' : 'off'\}\|\$\{st\.model\?\.commit \?\? ''\}\|\$\{st\.model\?\.site \?\? ''\}`\)/);
});
