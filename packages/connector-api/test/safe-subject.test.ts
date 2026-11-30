// SEC-1 oracle (audit 0.2.14 #1, critical): isSafeSubject decides which subject or filter may go into a request to the broker — nats.js
// puts a consumer's filter and a direct get's subject into the request subject, so CR/LF there were protocol lines of their own.
// The rules, one by one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../src/index.ts';

const safe = (s: string) => (api as unknown as { isSafeSubject(s: string): boolean }).isSafeSubject(s);

test('safe: literal subjects, * as a token anywhere, > as the last token, any other character of a name', () => {
  for (const s of ['a', 'business.factory.werk1.CustomerOrder.erp-customer-orders.created.CO-9', 'business.*.werk1.*.erp-co.*.CO%201%2E2%2A',
    '*', '>', 'a.*', 'a.>', '*.>', 'a.*.b.>', 'ä.ö-ü_ß', '$JS.API.INFO', 'x-1:2#3+4']) assert.equal(safe(s), true, JSON.stringify(s));
});

test('unsafe: whitespace, control characters, an empty token, a wildcard inside a token or > before the last token', () => {
  for (const s of ['', 'a b', 'a\tb', 'a\r\nPUB x 1\r\nY', 'a\nb', 'a\rb', 'a\u0000b', 'a\u0001b', 'a\u001fb', 'a\u007fb', 'a b', 'a b',
    'a ', ' a', '.a', 'a.', 'a..b', '.', 'a*', '*a', 'a.b*.c', 'a>', '>a', 'a.>.b', '>.a', 'a.>b']) assert.equal(safe(s), false, JSON.stringify(s));
});
