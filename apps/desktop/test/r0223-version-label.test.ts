// 0.2.23-rc1 (owner 24.11.2026: "im gui rc version auch anzeigen") — written before the code; never edit it to make it pass.
//   V1 a build on v0.2.23-rc1 shows 0.2.23-rc1   V2 a tag of another version, a final tag or none: the version alone
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error a build script without types
import { labelOf } from '../version-label.mjs';
test('V1 the candidate of the tag', () => { assert.equal(labelOf('0.2.23', 'v0.2.23-rc1'), '0.2.23-rc1'); assert.equal(labelOf('0.2.23', 'v0.2.23-rc12'), '0.2.23-rc12'); });
test('V2 otherwise the version', () => { for (const t of ['v0.2.22-rc11', 'v0.2.23', '', undefined, 'v0.2.23-rc1x']) assert.equal(labelOf('0.2.23', t), '0.2.23'); });
