// F2 oracle (0.2.14): the SHA-256 the cache folder names are made with (packages/model-git/src/sha256.ts — pure JS, as node:crypto is
// not there on the tablet) gives what node:crypto gives: the FIPS 180 examples, every length around the padding boundaries, long and
// non-ASCII text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../src/sha256.ts';

const want = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

test('sha256Hex: the FIPS 180 examples', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});

test('sha256Hex equals node:crypto for every length 0–200, long text and text that is not ASCII', () => {
  for (let n = 0; n <= 200; n++) { const s = 'x'.repeat(n); assert.equal(sha256Hex(s), want(s), `length ${n}`); }
  for (const s of ['https://github.com/TobiasLante/osf-schemas.git', 'äöü € 😀 \u0000 \ud800', 'a'.repeat(100_000)]) assert.equal(sha256Hex(s), want(s), s.slice(0, 40));
});
