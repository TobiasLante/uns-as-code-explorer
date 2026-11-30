// Owner 26.11.2026 on the public 0.2.23-rc3 zip ("wie schon 1.000 mal besprochen fehlt die e-mail"): a computer activated before (rc1) got
// the repeat dialog "Start a 2-hour demo session" with the e-mail field hidden. Owner 23.11. already: the activation shows its e-mail field.
//   E1 the repeat activation keeps the e-mail field and its consent (the dialog part #act-first is never hidden)
//   E2 a repeat activation sends the e-mail with consent like the first one
// Written BEFORE the code; never edit it to make it pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(import.meta.dirname, '..', 'src', 'renderer', 'renderer.ts'), 'utf8');

test('E1 the repeat activation never hides the e-mail field', () => {
  assert.doesNotMatch(src, /act-first'\)\.classList\.add\('hidden'\)/);
  const html = readFileSync(join(import.meta.dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  assert.match(html, /id="act-first"[\s\S]*id="act-email"[\s\S]*id="act-consent"/);
});
